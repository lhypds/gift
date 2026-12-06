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
// What the details of one action carry: the most frequent values of a field,
// the newest events, and how much of a long value is kept as a value.
const MAX_VALUES = 20;
const MAX_EVENTS = 50;
const MAX_VALUE = 200;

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
 * Every event in the files of the days named, handed to `visit` with the day
 * its file is named after. A day with no file is a day nothing was reported,
 * and a line that is not JSON — or has no app or action to file it under — is
 * skipped rather than failing the whole read.
 */
async function eachLine(dir, names, visit) {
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
            visit(line, day);
        }
    }
}

/**
 * How much each app has reported over the last `days` days — the counting the
 * files were left for. Counts only: which app, which action, how many and
 * when last. What the events said is `details`' to tell, one action at a time.
 */
async function summarize(dir = TRACK_LOG_DIR, { days = SUMMARY_DAYS, now = new Date() } = {}) {
    const names = lastDays(now, days);
    const week = new Set(names.slice(0, 7));
    const today = names[0];
    const apps = new Map();

    await eachLine(dir, names, (line, day) => {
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
    });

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
 * What one app said about one action over the last `days` days — what a count
 * in the summary is made of. `info` is whatever the app sent, so nothing here
 * knows its shape: every field holding a plain value is counted by that value,
 * most frequent first, and the newest events are listed as they were sent.
 *
 * The apps' own helpers put `host` and `path` in every event; the two are read
 * together as `page`, which is the question an "open" is usually asked — which
 * page was opened. `from` stays in the files: the dashboard shows what was
 * done, not the address it was done from.
 */
async function details(dir = TRACK_LOG_DIR, { app, action, days = SUMMARY_DAYS, now = new Date() } = {}) {
    const names = lastDays(now, days);
    const fields = new Map();
    const events = [];
    let total = 0;

    function count(field, value, at) {
        let values = fields.get(field);
        if (!values) {
            values = new Map();
            fields.set(field, values);
        }
        const key = String(value).slice(0, MAX_VALUE);
        const entry = values.get(key) || { value: key, count: 0, last: null };
        entry.count += 1;
        if (at && (!entry.last || at > entry.last)) entry.last = at;
        values.set(key, entry);
    }

    await eachLine(dir, names, (line) => {
        if (line.app !== app || line.action !== action) return;
        total += 1;
        const at = typeof line.at === 'string' ? line.at : null;
        const info = line.info && typeof line.info === 'object' && !Array.isArray(line.info) ? line.info : null;
        events.push({ at, info: line.info === undefined ? null : line.info });
        if (!info) return;

        const page = pageOf(info);
        if (page) count('page', page, at);
        for (const [field, value] of Object.entries(info)) {
            if (page && (field === 'host' || field === 'path')) continue;
            if (!['string', 'number', 'boolean'].includes(typeof value) || value === '') continue;
            count(field, value, at);
        }
    });

    events.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));

    return {
        app,
        action,
        days,
        total,
        // `page` first, then the fields in the order the events introduced them.
        fields: [...fields]
            .map(([field, values]) => ({
                field,
                distinct: values.size,
                values: [...values.values()]
                    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
                    .slice(0, MAX_VALUES),
            }))
            .sort((a, b) => (b.field === 'page') - (a.field === 'page')),
        events: events.slice(0, MAX_EVENTS),
    };
}

/** `host` and `path` as one address, or null when the event has neither. */
function pageOf(info) {
    const host = typeof info.host === 'string' ? info.host : '';
    const pathname = typeof info.path === 'string' ? info.path : '';
    return host || pathname ? `${host}${pathname}` : null;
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
    details,
    mount,
};
