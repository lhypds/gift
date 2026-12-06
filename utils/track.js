// Tracking events — POST /track.
//
// An app says what happened in it: which app, what was done, and whatever
// detail it wants kept. Nothing is matched, nothing runs; the line is written
// down and the request is answered. One file per day under logs/track, one
// JSON object per line, so a day's worth of events is a file and a month's is
// a glob — and whatever reads them later decides what to count.
//
//     logs/track/2026-12-06.jsonl
//     {"at":"2026-12-06T03:21:08.114Z","app":"lo","action":"open","info":null,"from":"::1"}
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const TRACK_LOG_DIR = path.join(ROOT, 'logs', 'track');

// Long enough for any sensible label, short enough that a label is what it is.
const MAX_LABEL = 128;
// The whole request body. A tracking event is a few fields, not a payload.
const BODY_LIMIT = '16kb';
// How far back the summary reads: a file per day, so this is also a file count.
const SUMMARY_DAYS = 30;

/**
 * What one event has to look like. Throws an Error whose message is the 400
 * body: `app` and `action` are the two columns everything else is read by, so
 * an event without either has nowhere to be filed. `info` is whatever JSON the
 * app sent, or null when it sent nothing.
 */
function validate(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('expected a JSON object');
    }
    const app = label(body.app, 'app');
    const action = label(body.action, 'action');
    const info = body.info === undefined || body.info === '' ? null : body.info;
    return { app, action, info };
}

function label(value, name) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`'${name}' is required and must be a non-empty string`);
    }
    const text = value.trim();
    if (text.length > MAX_LABEL) throw new Error(`'${name}' is longer than ${MAX_LABEL} characters`);
    return text;
}

/** The day a file is named after: the server's local date, as people read a calendar. */
function dayOf(date) {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

/**
 * A log that appends events to `dir`, one file per day. The folder is made on
 * the first event and files are created with the same restrictive mode as the
 * other logs: what apps report about their users is nobody else's to read.
 */
function createTrackLog(dir = TRACK_LOG_DIR) {
    let ready = false;

    function fileFor(date) {
        return path.join(dir, `${dayOf(date)}.jsonl`);
    }

    /**
     * Write one event. Returns the line as written, which is also what a
     * caller wanting to echo it back has. Throws when the disk refuses — the
     * route turns that into a 500, since an event the client believes was kept
     * and was not is the one outcome worth refusing to pretend about.
     */
    function record(event, meta = {}) {
        const now = meta.now || new Date();
        const line = {
            at: now.toISOString(),
            app: event.app,
            action: event.action,
            info: event.info === undefined ? null : event.info,
            from: meta.from || null,
        };
        if (!ready) {
            fs.mkdirSync(dir, { recursive: true });
            ready = true;
        }
        fs.appendFileSync(fileFor(now), `${JSON.stringify(line)}\n`, { mode: 0o600 });
        return line;
    }

    return { dir, record, fileFor };
}

/** The last `days` day names ending at `now`, newest first. */
function lastDays(now, days) {
    const names = [];
    for (let back = 0; back < days; back += 1) {
        names.push(dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)));
    }
    return names;
}

/**
 * How much each app has reported over the last `days` days — the counting the
 * files were left for. Counts only: which app, which action, how many and
 * when last. `info` and `from` stay in the files, so what the dashboard shows
 * is how busy an app is and nothing about who made it so.
 *
 * A day with no file is a day nothing was reported, and a line that is not
 * JSON is skipped rather than failing the whole summary.
 */
async function summarize(dir = TRACK_LOG_DIR, { days = SUMMARY_DAYS, now = new Date() } = {}) {
    const names = lastDays(now, days);
    const week = new Set(names.slice(0, 7));
    const today = names[0];
    const apps = new Map();

    for (const day of names) {
        let text;
        try {
            text = await fs.promises.readFile(path.join(dir, `${day}.jsonl`), 'utf8');
        } catch (err) {
            if (err.code === 'ENOENT') continue;
            throw err;
        }
        for (const raw of text.split('\n')) {
            if (!raw) continue;
            let line;
            try {
                line = JSON.parse(raw);
            } catch {
                continue;
            }
            if (!line || typeof line.app !== 'string' || typeof line.action !== 'string') continue;
            let entry = apps.get(line.app);
            if (!entry) {
                entry = { app: line.app, today: 0, week: 0, total: 0, last: null, actions: new Map() };
                apps.set(line.app, entry);
            }
            entry.total += 1;
            if (day === today) entry.today += 1;
            if (week.has(day)) entry.week += 1;
            if (typeof line.at === 'string' && (!entry.last || line.at > entry.last)) entry.last = line.at;
            entry.actions.set(line.action, (entry.actions.get(line.action) || 0) + 1);
        }
    }

    const list = [...apps.values()]
        .map((entry) => ({
            ...entry,
            actions: [...entry.actions]
                .map(([action, count]) => ({ action, count }))
                .sort((a, b) => b.count - a.count || a.action.localeCompare(b.action)),
        }))
        .sort((a, b) => b.total - a.total || a.app.localeCompare(b.app));

    return {
        days,
        today,
        total: list.reduce((sum, entry) => sum + entry.total, 0),
        apps: list,
    };
}

/**
 * The route, as express middleware mounted on /track. Browsers send beacons
 * from the apps' own origins, not the dashboard's, so the answer carries a
 * permissive CORS header and OPTIONS is answered for the preflight a JSON body
 * provokes. Nothing on this path reads anything back, so there is nothing an
 * origin could take.
 */
function mount({ express, trackLog, log, sendText }) {
    const router = express.Router();

    router.use((req, res, next) => {
        res.setHeader('access-control-allow-origin', '*');
        res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
        res.setHeader('access-control-allow-headers', 'content-type');
        res.setHeader('cache-control', 'no-store');
        next();
    });

    router.options('/', (req, res) => {
        res.status(204).end();
    });

    // navigator.sendBeacon sends a string as text/plain; fetch sends JSON as
    // application/json. Both are JSON once read, so both are accepted.
    router.post(
        '/',
        express.json({ limit: BODY_LIMIT, type: ['application/json', 'text/plain', 'application/*+json'] }),
        (req, res) => {
            let event;
            try {
                event = validate(req.body);
            } catch (err) {
                log('warn', `track rejected: ${err.message}`, { from: req.socket.remoteAddress });
                sendText(res, 400, err.message);
                return;
            }
            try {
                trackLog.record(event, { from: req.socket.remoteAddress });
            } catch (err) {
                log('error', `track write failed: ${err.message}`, { file: trackLog.fileFor(new Date()) });
                sendText(res, 500, 'could not record the event');
                return;
            }
            res.status(204).end();
        },
    );

    router.all('/', (req, res) => {
        res.set('allow', 'POST, OPTIONS');
        sendText(res, 405, 'Method not allowed');
    });

    // What express.json throws: a body that is not JSON, or one over the limit.
    // eslint-disable-next-line no-unused-vars
    router.use((err, req, res, next) => {
        const status = err.status || err.statusCode || 400;
        log('warn', `track rejected: ${err.message}`, { status, from: req.socket.remoteAddress });
        sendText(res, status, status === 413 ? `body is over ${BODY_LIMIT}` : 'body is not valid JSON');
    });

    return router;
}

module.exports = {
    TRACK_LOG_DIR,
    MAX_LABEL,
    BODY_LIMIT,
    SUMMARY_DAYS,
    validate,
    dayOf,
    createTrackLog,
    summarize,
    mount,
};
