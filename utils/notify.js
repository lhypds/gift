// Notifications — POST /notify.
//
// Something wants to be seen: a script that finished, a deploy that failed, a
// reminder. It sends a title, and the dashboard shows it at the top of its
// notification list. Nothing is matched and nothing runs — like /track, the
// request is written down and answered — but where a tracking event is counted
// later, a notification is read as it is.
//
//     curl -X POST http://127.0.0.1:3999/notify \
//          -H 'content-type: application/json' \
//          -d '{"title": "Backup finished", "message": "42 files", "app": "backup"}'
//
// The recent ones live in memory, newest first, and are mirrored to
// notifications.json so a restart does not empty the list.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const { clientAddress } = require('./track.js');

// A title is a line; a message may be a few paragraphs, not a document.
const MAX_TITLE = 200;
const MAX_MESSAGE = 4000;
const MAX_APP = 128;
const BODY_LIMIT = '16kb';
// How long one stays on the list, and how many the list holds at most.
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_NOTIFICATIONS = 200;

function text(value, name, max, required) {
    if (value === undefined || value === null || value === '') {
        if (required) throw new Error(`'${name}' is required and must be a non-empty string`);
        return null;
    }
    if (typeof value !== 'string') throw new Error(`'${name}' must be a string`);
    const trimmed = value.trim();
    if (trimmed === '') {
        if (required) throw new Error(`'${name}' is required and must be a non-empty string`);
        return null;
    }
    if (trimmed.length > max) throw new Error(`'${name}' is longer than ${max} characters`);
    return trimmed;
}

/**
 * What one notification has to look like. Throws an Error whose message is the
 * 400 body. `title` is the only field it cannot do without; `message` is the
 * longer text under it and `app` is who is saying it.
 */
function validate(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('expected a JSON object');
    }
    return {
        title: text(body.title, 'title', MAX_TITLE, true),
        message: text(body.message, 'message', MAX_MESSAGE, false),
        app: text(body.app, 'app', MAX_APP, false),
    };
}

function load(file) {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/**
 * The list itself. Without a file it is kept in memory only.
 *
 * @param {string} [file]  where it is mirrored (notifications.json)
 * @param {{log?: Function}} [deps]
 */
function createStore(file, { log = () => {} } = {}) {
    const items = file ? load(file) : [];
    let unwritable = false;

    const persist = () => {
        if (!file || unwritable) return;
        const temp = `${file}.tmp`;
        try {
            // Through a temporary file, so a crash mid-write cannot truncate it.
            fs.writeFileSync(temp, JSON.stringify(items), { mode: 0o600 });
            fs.renameSync(temp, file);
        } catch (err) {
            unwritable = true;
            log('warn', `cannot write ${file}: ${err.message}`, {
                hint: 'notifications will not survive a restart until this is fixed',
            });
        }
    };

    // Newest first, so what is too old — or one too many — is always at the end.
    const prune = (now = Date.now()) => {
        const cutoff = now - RETENTION_MS;
        let end = Math.min(items.length, MAX_NOTIFICATIONS);
        while (end > 0 && new Date(items[end - 1].at).getTime() < cutoff) end--;
        const removed = items.length - end;
        if (removed > 0) items.length = end;
        return removed;
    };

    if (prune() > 0) persist();

    return {
        /** Put one at the top of the list. Returns it as kept. */
        add(notification, { now = new Date(), from = null } = {}) {
            const item = {
                id: crypto.randomUUID(),
                at: now.toISOString(),
                title: notification.title,
                message: notification.message || null,
                app: notification.app || null,
                from,
            };
            items.unshift(item);
            prune(now.getTime());
            persist();
            return item;
        },
        /** Take one off the list, by its id. Says whether it was there. */
        remove(id) {
            const index = items.findIndex((item) => item.id === id);
            if (index === -1) return false;
            items.splice(index, 1);
            persist();
            return true;
        },
        /** The list as the dashboard shows it: newest first, nothing stale. */
        list(now = Date.now()) {
            if (prune(now) > 0) persist();
            return items.map(({ id, at, title, message, app }) => ({
                id, timestamp: at, title, message: message || null, app: app || null,
            }));
        },
    };
}

/**
 * The router for POST /notify: any origin, a JSON body, 204 when it is kept.
 * `onAdd`, where given, is handed each notification as it was kept — which is
 * how one is also pushed to the phones (utils/push.js).
 */
function mount({ express, store, log, sendText, onAdd }) {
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

    router.post(
        '/',
        express.json({ limit: BODY_LIMIT, type: ['application/json', 'text/plain', 'application/*+json'] }),
        (req, res) => {
            let notification;
            try {
                notification = validate(req.body);
            } catch (err) {
                log('warn', `notify rejected: ${err.message}`, { from: clientAddress(req) });
                sendText(res, 400, err.message);
                return;
            }
            const from = clientAddress(req);
            const kept = store.add(notification, { from });
            log('info', `notification: ${notification.title}`, { app: notification.app || undefined, from });
            res.status(204).end();
            if (onAdd) {
                try {
                    onAdd(kept);
                } catch (err) {
                    log('warn', `notification kept, but not passed on: ${err.message}`);
                }
            }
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
        log('warn', `notify rejected: ${err.message}`, { status, from: clientAddress(req) });
        sendText(res, status, status === 413 ? `body is over ${BODY_LIMIT}` : 'body is not valid JSON');
    });

    return router;
}

module.exports = {
    MAX_TITLE,
    MAX_MESSAGE,
    BODY_LIMIT,
    RETENTION_MS,
    MAX_NOTIFICATIONS,
    validate,
    createStore,
    mount,
};
