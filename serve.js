#!/usr/bin/env node
// gift serve — the hooks server.
//
// One process watching four kinds of thing. A hook says what has to happen
// (its `trigger`) and what to run when it does (a command), and this is what
// sits between them: it reads hooks.json, hands each hook to the trigger that
// owns its type, and gives all of them the same way to run a command, the same
// log and the same dashboard.
//
//     github      an HTTP endpoint receiving GitHub webhook deliveries
//     clipboard   the clipboard, read on a timer
//     website     a URL, polled
//     file        a file or folder, watched
//
// The triggers live in triggers/, one folder each, and nothing here knows what
// any of them do — adding a fifth is dropping a folder in beside them.
//
// Configuration: hooks.json (see hooks.example.json).
// Activity log:  hooks.log (--log=FILE, or --no-log for console only).
// Request log:   server.log (one line for every HTTP request).
// Tracking:      logs/track/<date>.jsonl (what apps report to POST /track).
// Notifications: notifications.json (what is sent to POST /notify).
// Devices:       devices.json (the phones a notification is pushed on to).
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

const {
    log, openLog, openRequestLog, openErrorLog, openHookLogs,
    appendRequestLog, appendErrorLog,
    logFile, requestLogFile, errorLogFile, formatFields, stamp,
} = require('./utils/log.js');
const hookRecord = require('./utils/hook.js');
const command = require('./utils/command.js');
const track = require('./utils/track.js');
const notify = require('./utils/notify.js');
const push = require('./utils/push.js');
const triggers = require('./triggers/index.js');
const { createRuntime } = require('./triggers/runtime.js');
const github = require('./triggers/github/index.js');

const HERE = __dirname;
const WEB_DIST = path.join(HERE, 'web', 'dist');
const DEFAULT_CONFIG = path.join(HERE, 'hooks.json');
const EXAMPLE_CONFIG = path.join(HERE, 'hooks.example.json');
const DEFAULT_LOG = path.join(HERE, 'hooks.log');
const DEFAULT_REQUEST_LOG = path.join(HERE, 'server.log');
// One folder per hook, holding that hook's saved responses and its error log.
const DEFAULT_HOOK_LOG_DIR = path.join(HERE, 'logs', 'hooks');
// The errors that belong to no hook, beside those folders — and deliberately
// not configurable: the whole point of it is to have somewhere to write when
// the config is the thing that is broken.
const DEFAULT_ERROR_LOG = path.join(DEFAULT_HOOK_LOG_DIR, 'error.log');
const DEFAULT_EVENTS_FILE = path.join(HERE, 'events.json');
const DEFAULT_NOTIFICATIONS_FILE = path.join(HERE, 'notifications.json');
const DEFAULT_DEVICES_FILE = path.join(HERE, 'devices.json');

const DEFAULTS = {
    host: '127.0.0.1',
    port: 3999,
    path: github.DEFAULT_PATH,
};

// The dashboard's cookie, for a browser that gave the password while it is
// locked. Its path is the API's: nothing else is behind the lock.
const SESSION_COOKIE = 'gift_auth';
const SESSION_PATH = '/api/';
const SESSION_DAYS = 30;
// Wrong passwords allowed per minute, from everyone together.
const MAX_FAILURES = 10;

// ------------------------------------------------------------------- args ---

function usage() {
    console.log(`usage: gift serve [options]

Watch for the triggers configured in hooks.json and run their commands.

options:
  --config=FILE    Hook configuration file (default: hooks.json)
  --host=HOST      Interface to bind (default: ${DEFAULTS.host})
  --port=PORT      Port to listen on (default: ${DEFAULTS.port})
  --path=PATH      GitHub webhook endpoint path (default: ${DEFAULTS.path})
  --log=FILE       Log file to append to (default: hooks.log)
  --no-log         Log to the console only, writing no file
  --only=TYPE      Start only this trigger type — repeatable, for debugging
  --dry-run        Notice events and match hooks, but never run a command
  -h, --help       Show this help

trigger types: ${triggers.names().join(', ')}

The dashboard is locked when config.json has a "password": it asks for it.

environment (from config.json, or the real environment, which wins):
  GITHUB_WEBHOOK_SECRET   Secret configured on the GitHub webhook
  GIFT_SERVE_HOST         Default for --host
  PORT                    Default for --port (GIFT_SERVE_PORT overrides it)
  GIFT_SERVE_PATH         Default for --path
  GIFT_SERVE_LOG          Default for --log ('off' for no file)

Dashboard:    GET http://HOST:PORT/
Health check: GET http://HOST:PORT/health
Notify:       POST http://HOST:PORT/notify  {"title": …, "message": …, "app": …}
Tracking:     POST http://HOST:PORT/track  {"app": …, "action": …, "info": …}
              GET  http://HOST:PORT/api/track  (counts by app, last 30 days)
              GET  http://HOST:PORT/api/track/events?app=…&action=…  (what one count is made of)
              GET  http://HOST:PORT/api/track/sources?app=…  (events by IP address)`);
}

function parseArgs(argv) {
    const options = { dryRun: false, help: false, only: [] };
    for (const arg of argv) {
        if (arg === '-h' || arg === '--help') options.help = true;
        else if (arg === '--dry-run' || arg === '-n') options.dryRun = true;
        else if (arg.startsWith('--config=')) options.config = arg.slice(9);
        else if (arg.startsWith('--host=')) options.host = arg.slice(7);
        else if (arg.startsWith('--port=')) options.port = Number(arg.slice(7));
        else if (arg.startsWith('--path=')) options.path = arg.slice(7);
        else if (arg.startsWith('--log=')) options.log = arg.slice(6);
        else if (arg.startsWith('--only=')) options.only.push(arg.slice(7));
        else if (arg === '--no-log') options.log = 'off';
        else throw new Error(`unknown option '${arg}' (try: gift serve --help)`);
    }
    if (options.port !== undefined && !Number.isInteger(options.port)) {
        throw new Error('--port must be an integer');
    }
    for (const only of options.only) {
        if (!triggers.get(only)) {
            throw new Error(`--only=${only} is not a trigger type (try: ${triggers.names().join(', ')})`);
        }
    }
    return options;
}

// ----------------------------------------------------------------- config ---

/**
 * hooks.json, with every hook read into the shape the rest of the server uses.
 * A hook that cannot be read stops the server: a deploy that half-loads its
 * configuration and runs anyway is worse than one that refuses to start.
 */
function loadConfig(file) {
    if (!fs.existsSync(file)) return { hooks: [], missing: true };

    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        throw new Error(`${file}: ${err.message}`);
    }
    if (!parsed || typeof parsed !== 'object') throw new Error(`${file}: expected a JSON object`);

    const hooks = (parsed.hooks || []).map((hook, index) => {
        try {
            return hookRecord.normalize(hook, index);
        } catch (err) {
            throw new Error(`${file}: ${err.message}`);
        }
    });

    return { ...parsed, hooks };
}

/** The hooks of one type, in the order they are written. */
function hooksOfType(hooks, type) {
    return hooks.filter((hook) => hook.trigger.type === type);
}

// ------------------------------------------------------------------ server ---

/** A one-line access log entry for every request, however it ends. */
function accessLogMiddleware(req, res, next) {
    const startedAt = Date.now();
    const pathName = req.path;
    const from = track.clientAddress(req);
    let logged = false;
    const recordRequest = (status) => {
        if (logged) return;
        logged = true;
        const level = status === 'aborted' || status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
        const extra = formatFields({
            method: req.method,
            path: pathName,
            status,
            from,
            bytes: req.headers['content-length'],
            event: req.headers['x-github-event'],
            delivery: req.headers['x-github-delivery'],
            agent: req.headers['user-agent'],
            ms: Date.now() - startedAt,
        });
        appendRequestLog(`${stamp()}  ${level.padEnd(5)}  request  ${extra}\n`);
    };
    res.on('finish', () => recordRequest(res.statusCode));
    res.on('close', () => {
        if (!res.writableFinished) recordRequest('aborted');
    });
    next();
}

// Same-origin only: the React bundle and its GET /api/status calls are all
// this server's own scripts, nothing from anywhere else.
const CSP = `default-src 'self'; base-uri 'none'; frame-ancestors 'none'`;

function securityHeaders(req, res, next) {
    res.setHeader('content-security-policy', CSP);
    res.setHeader('x-content-type-options', 'nosniff');
    next();
}

/**
 * The track_ignore setting, read where it is kept each time it is asked for.
 *
 * The list is config.json's, as it is now, together with whatever the real
 * environment named when the server started. The two have to be told apart
 * here because loading the settings copies config.json's value into
 * GIFT_TRACK_IGNORE: a value there equal to the file's is the file's own, and
 * holding on to it would keep ignoring an address after it was taken out.
 */
function trackIgnoreSetting() {
    const settingsFile = require('./utils/config.js');
    const stored = () => {
        const row = settingsFile.settings(settingsFile.GIFT).find((setting) => setting.key === 'track_ignore');
        return row && typeof row.stored === 'string' ? row.stored : '';
    };
    const fromEnv = process.env.GIFT_TRACK_IGNORE || '';
    const environment = track.ignoreList(fromEnv === stored() ? '' : fromEnv);

    return {
        current() {
            return new Set([...environment, ...track.ignoreList(stored())]);
        },
        /** Add one address to the file's list. Returns it as kept. */
        add(ip) {
            const list = track.ignoreList(stored());
            const address = track.addIgnored(list, ip);
            const saved = settingsFile.set(settingsFile.GIFT, 'track_ignore', [...list].join(','));
            if (!saved.ok) throw Object.assign(new Error(saved.error), { unsaved: true });
            return address;
        },
    };
}

/**
 * The dashboard's password: config.json's `password`, and only that. It has no
 * environment variable on purpose — the environment is what every hook command
 * inherits, and this is not theirs to know.
 */
function dashboardPassword() {
    try {
        const settingsFile = require('./utils/config.js');
        const row = settingsFile.settings(settingsFile.GIFT).find((setting) => setting.key === 'password');
        return row && typeof row.stored === 'string' ? row.stored : '';
    } catch {
        return '';
    }
}

/**
 * Where the key for Apple's push service is, read each time a notification is
 * sent, so it can be put in place without a restart. config.json only, like
 * the password: a hook's command has no business with the key.
 */
function pushSettings() {
    try {
        const settingsFile = require('./utils/config.js');
        const rows = settingsFile.settings(settingsFile.GIFT);
        const valueOf = (key) => {
            const row = rows.find((setting) => setting.key === key);
            return row && row.value !== undefined && row.value !== null ? String(row.value).trim() : '';
        };
        return {
            keyFile: valueOf('apns_key_file'),
            keyId: valueOf('apns_key_id'),
            teamId: valueOf('apns_team_id'),
            topic: valueOf('apns_topic'),
        };
    } catch {
        return {};
    }
}

/**
 * Whether a request was made by this server's own page. A browser says so
 * itself in Sec-Fetch-Site, which a page cannot set and a proxy in front — a
 * reverse proxy, or Vite's in development, where Origin and Host name
 * different ports — passes through untouched. A browser too old to send it is
 * judged by Origin against Host, and a request with neither is not a browser's.
 */
function sameOrigin(req) {
    const site = req.headers['sec-fetch-site'];
    if (site) return site === 'same-origin';
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
        return new URL(origin).host === req.headers.host;
    } catch {
        return false;
    }
}

function digest(value) {
    return crypto.createHash('sha256').update(String(value)).digest();
}

/** http or https, as the visitor's browser saw it: a proxy in front says which. */
function protoOf(req) {
    const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    return forwarded || (req.socket.encrypted ? 'https' : 'http');
}

function sendText(res, status, body) {
    res.status(status).set('content-type', 'text/plain; charset=utf-8').send(body);
}

/** Keep credential material out of the dashboard's otherwise-readable config. */
function redactHooksJson(text) {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed.hooks)) {
        for (const hook of parsed.hooks) {
            if (!hook || !hook.trigger || hook.trigger.credentials === undefined) continue;
            hook.trigger.credentials = '[redacted — edit hooks.json on disk]';
        }
    }
    return `${JSON.stringify(parsed, null, 2)}\n`;
}

// --------------------------------------------------------------- dashboard ---
//
// The read-only data behind GET /api/status. web/dist (built by `pnpm run
// build`) is the React app that renders it; this hands over plain data, not
// HTML, so nothing here needs escaping — React does that on its own.

function dashboardData(config, runtime) {
    const hooks = (Array.isArray(config.hooks) ? config.hooks : []).map((hook, index) => {
        const type = hookRecord.typeOf(hook);
        const module_ = triggers.get(type);
        return {
            name: hook.name || `hook-${index + 1}`,
            trigger: type,
            title: module_ ? module_.title : type,
            summary: hookRecord.line(hook),
            run: hook.run || 'Not configured',
            enabled: hook.enabled !== false,
        };
    });

    const events = runtime.events.map((event) => {
        const receivedAt = new Date(event.receivedAt);
        const validTime = !Number.isNaN(receivedAt.getTime());

        return {
            id: event.id || 'No id',
            trigger: event.trigger || 'unknown',
            event: event.kind || event.trigger || 'Unknown',
            // A label, and a link when the trigger could resolve one — a
            // repository on GitHub, the URL a website hook polls. A clipboard
            // or a file has nothing to link to, and gets the label alone.
            source: event.link || { label: event.title || '—', href: null, title: null },
            timestamp: validTime ? receivedAt.toISOString() : null,
            outcome: event.outcome || 'Receiving',
            tone: event.tone || 'neutral',
            detail: event.detail || null,
            runs: Array.isArray(event.runs)
                ? event.runs.map((run) => ({
                    hook: run.hook,
                    startedAt: run.startedAt || null,
                    ms: typeof run.ms === 'number' ? run.ms : null,
                    exit: typeof run.exit === 'number' ? run.exit : null,
                    signal: run.signal || null,
                    error: run.error || null,
                    output: run.output || '',
                }))
                : [],
        };
    });

    return { hooks, events };
}

/**
 * Build the express app and mount whatever HTTP routes the triggers want.
 *
 * Order matters and is the whole reason this is one function: the dashboard and
 * the API answer first, then each trigger's own routes, then a 404 for
 * everything left. A trigger mounted after the catch-all would never be reached.
 *
 * @returns {{app: object, mounted: Map<string, object>}}
 */
function createApp(config, options, runtime) {
    const app = express();
    app.disable('x-powered-by');
    app.use(securityHeaders);
    app.use(accessLogMiddleware);

    app.get('/health', (req, res) => {
        sendText(res, 200, 'ok');
    });

    // The dashboard's lock: on whenever a password is set. Locked, everything
    // under /api is only given to a browser that has entered it. What is not
    // the dashboard's stays open — /health, POST /track, POST /notify and the triggers' own
    // endpoints are for callers that have no password to give, and GitHub's
    // deliveries are checked by their signature.
    const password = String(options.password || '');
    const locked = Boolean(password);
    // What the session cookie holds: derived from the password, so it survives
    // a restart and stops working when the password changes.
    const sessionValue = crypto.createHmac('sha256', digest(password)).update('gift dashboard session').digest('hex');
    const sessionDigest = digest(sessionValue);
    let failures = [];

    function hasSession(req) {
        const match = /(?:^|;\s*)gift_auth=([a-f0-9]+)/.exec(String(req.headers.cookie || ''));
        return locked && Boolean(match) && crypto.timingSafeEqual(digest(match[1]), sessionDigest);
    }

    // JSON bodies from this server's own page only: a form on another site
    // cannot send one without asking first.
    const body = [express.json({ limit: '1kb' }), (req, res, next) => {
        res.set('cache-control', 'no-store');
        if (!sameOrigin(req)) res.status(403).json({ error: 'cross-origin requests are not accepted' });
        else if (req.is('application/json') && req.body && typeof req.body === 'object') next();
        else res.status(400).json({ error: 'expected a JSON body' });
    }];

    // The password, for a session: the cookie that opens a locked dashboard.
    app.post('/api/login', body, (req, res) => {
        const now = Date.now();
        failures = failures.filter((at) => now - at < 60000);
        if (failures.length >= MAX_FAILURES) {
            res.status(429).json({ error: 'too many attempts — try again in a minute' });
            return;
        }
        if (!locked || !crypto.timingSafeEqual(digest(String(req.body.password || '')), digest(password))) {
            failures.push(now);
            log('warn', 'dashboard: wrong password', { from: track.clientAddress(req) });
            res.status(401).json({ error: 'wrong password' });
            return;
        }
        const secure = protoOf(req) === 'https' ? '; Secure' : '';
        res.setHeader('set-cookie', `${SESSION_COOKIE}=${sessionValue}; Path=${SESSION_PATH}; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; SameSite=Strict${secure}`);
        res.json({ locked });
    });

    // The lock button: forget this browser's session, so the password is asked for again.
    app.post('/api/logout', body, (req, res) => {
        res.setHeader('set-cookie', `${SESSION_COOKIE}=; Path=${SESSION_PATH}; Max-Age=0; HttpOnly; SameSite=Strict`);
        res.json({ locked });
    });

    // Everything else under /api, mounted below this, is behind the lock.
    app.use('/api', (req, res, next) => {
        if (!locked || hasSession(req)) {
            next();
            return;
        }
        res.set('cache-control', 'no-store');
        res.status(401).json({ locked: true });
    });

    // What POST /notify has been sent, newest first. Handed in by main so it
    // is mirrored to disk; a caller that passes none gets one kept in memory.
    const notifications = options.notifications || notify.createStore();
    // The phones a notification is pushed on to, and what sends it. Handed in
    // by main; without them the tokens are kept in memory and nothing is sent.
    const devices = options.devices || push.createDevices();
    const pusher = options.pusher || push.createPusher({ devices, settings: () => ({}), log });

    app.get('/api/status', (req, res) => {
        res.set('cache-control', 'no-store');
        runtime.prune();
        res.json({
            ...dashboardData(config, runtime),
            notifications: notifications.list(),
            locked,
            // Whether a notification is also sent to the phones: the app says
            // so when it is not, since nothing would arrive.
            push: pusher.configured(),
        });
    });

    // The iPhone app, asking to be told: its device token, kept so that what
    // POST /notify is sent reaches the phone too. Under /api, so on a locked
    // server only an app that has given the password can ask.
    app.post('/api/devices', body, (req, res) => {
        let device;
        try {
            device = devices.add({
                token: req.body.token,
                environment: req.body.environment,
                name: req.body.name,
            });
        } catch (err) {
            res.status(400).json({ error: err.message });
            return;
        }
        log('info', 'push: a device is registered', {
            device: device.name || `${device.token.slice(0, 8)}…`,
            from: track.clientAddress(req),
        });
        res.json({ push: pusher.configured() });
    });

    // The app locking itself or leaving this server: no more pushes to it.
    app.delete('/api/devices/:token', (req, res) => {
        res.set('cache-control', 'no-store');
        if (!sameOrigin(req)) {
            sendText(res, 403, 'cross-origin requests are not accepted');
            return;
        }
        devices.remove(req.params.token);
        res.status(204).end();
    });

    // The × on a notification: take it off the list. It changes something, so
    // like the other requests that do, it asks where it came from.
    app.delete('/api/notifications/:id', (req, res) => {
        res.set('cache-control', 'no-store');
        if (!sameOrigin(req)) {
            sendText(res, 403, 'cross-origin requests are not accepted');
            return;
        }
        if (!notifications.remove(req.params.id)) {
            sendText(res, 404, 'no such notification');
            return;
        }
        res.status(204).end();
    });

    // Read fresh so the panel reflects edits made without restarting. Website
    // credentials are deliberately redacted: this endpoint is for inspecting
    // hook structure, not moving cookies and access tokens into a browser.
    app.get('/api/hooks.json', (req, res) => {
        res.set('cache-control', 'no-store');
        fs.readFile(options.configFile, 'utf8', (err, data) => {
            if (err) {
                sendText(res, 404, `${path.basename(options.configFile)} not found`);
                return;
            }
            try {
                res.set('content-type', 'application/json; charset=utf-8').send(redactHooksJson(data));
            } catch {
                sendText(res, 500, `${path.basename(options.configFile)} is not valid JSON`);
            }
        });
    });

    // The addresses the monitor leaves out. Asked for on every request rather
    // than held: the setting is the one place the list lives, so an address
    // taken out of config.json is counted again without a restart.
    const ignoring = options.trackIgnore || { current: () => new Set(), add: (ip) => track.addIgnored(new Set(), ip) };

    // What apps report about themselves, kept one file per day under
    // logs/track. Not a trigger: nothing matches it and nothing runs, so it is
    // mounted whether or not hooks.json has anything in it.
    app.use('/track', track.mount({
        express,
        trackLog: track.createTrackLog(options.trackLogDir),
        log,
        sendText,
    }));

    // Something that wants to be seen on the dashboard. Open for the same
    // reason /track is — a script has no password to give — and the list it
    // adds to is read back only through /api/status, behind the lock.
    app.use('/notify', notify.mount({
        express,
        store: notifications,
        log,
        sendText,
        // Kept, it is also sent on to the phones. Not waited for: the caller
        // has its answer, and send() says what went wrong in the log itself.
        onAdd: (notification) => {
            pusher.send(notification);
        },
    }));

    // The counting of those files, for the dashboard's monitor. It sits under
    // /api and not /track on purpose: /track answers any origin, and this is
    // the one part of tracking that reads something back.
    app.get('/api/track', (req, res) => {
        res.set('cache-control', 'no-store');
        track.summarize(options.trackLogDir, { ignore: ignoring.current() }).then(
            (summary) => res.json(summary),
            (err) => {
                log('error', `track summary failed: ${err.message}`, { dir: options.trackLogDir });
                sendText(res, 500, 'could not read the tracking logs');
            },
        );
    });

    // What one of those counts is made of: the events of one app and action,
    // counted by what they said — which page an "open" opened.
    app.get('/api/track/events', (req, res) => {
        res.set('cache-control', 'no-store');
        const { app: name, action } = req.query;
        if (typeof name !== 'string' || !name || typeof action !== 'string' || !action) {
            sendText(res, 400, "'app' and 'action' are required");
            return;
        }
        track.details(options.trackLogDir, { app: name, action, ignore: ignoring.current() }).then(
            (details) => res.json(details),
            (err) => {
                log('error', `track details failed: ${err.message}`, { dir: options.trackLogDir });
                sendText(res, 500, 'could not read the tracking logs');
            },
        );
    });

    // Where one app's events came from: each address and how many it sent.
    app.get('/api/track/sources', (req, res) => {
        res.set('cache-control', 'no-store');
        const { app: name } = req.query;
        if (typeof name !== 'string' || !name) {
            sendText(res, 400, "'app' is required");
            return;
        }
        track.sources(options.trackLogDir, { app: name, ignore: ignoring.current() }).then(
            (sources) => res.json(sources),
            (err) => {
                log('error', `track sources failed: ${err.message}`, { dir: options.trackLogDir });
                sendText(res, 500, 'could not read the tracking logs');
            },
        );
    });

    // One more address for the monitor to leave out, from the × beside it. It
    // is written to the track_ignore setting,
    // which every count reads afresh; the events stay in their files, and
    // taking the address back out of the setting brings them back.
    //
    // The one request here that changes anything, so it is the one that asks
    // where it came from: a page on another site can make a browser send a
    // POST, but not without the browser saying so.
    app.post('/api/track/ignore', express.json({ limit: '1kb' }), (req, res) => {
        res.set('cache-control', 'no-store');
        if (!sameOrigin(req)) {
            sendText(res, 403, 'cross-origin requests are not accepted');
            return;
        }
        let address;
        try {
            address = ignoring.add(req.body && req.body.ip);
        } catch (err) {
            if (err.unsaved) {
                log('error', `track ignore not saved: ${err.message}`, { ip: req.body && req.body.ip });
                sendText(res, 500, 'the setting could not be saved');
            } else {
                sendText(res, 400, err.message);
            }
            return;
        }
        log('info', 'track ignores an address', { ip: address, from: track.clientAddress(req) });
        res.json({ ip: address, ignored: [...ignoring.current()] });
    });

    // The built React app. index.html stays uncached — it names the current
    // hashed asset files, and those change on every build.
    app.use(express.static(WEB_DIST, {
        setHeaders(res, filePath) {
            if (path.basename(filePath) === 'index.html') res.setHeader('cache-control', 'no-store');
        },
    }));

    // Whatever a trigger wants to answer. Only the ones with hooks are mounted:
    // an endpoint listening for a trigger nobody configured is a surface with
    // no purpose.
    const mounted = new Map();
    for (const trigger of triggers.list()) {
        if (typeof trigger.mount !== 'function') continue;
        if (options.only.length && !options.only.includes(trigger.name)) continue;

        const hooks = hooksOfType(config.hooks, trigger.name);
        if (hooks.length === 0) continue;

        const result = trigger.mount({ hooks, runtime, options, express });
        if (result && result.middleware) app.use(result.middleware);
        mounted.set(trigger.name, result || {});
    }

    // Whatever falls through everything above: not a trigger's, not a static
    // file, not the API. A plain 404.
    app.use((req, res) => {
        log('warn', 'request to an unknown path', {
            status: 404,
            method: req.method,
            path: req.path,
            from: req.socket.remoteAddress,
            agent: req.headers['user-agent'],
        });
        sendText(res, 404, 'Not found');
    });

    return { app, mounted };
}

/**
 * Start every trigger that has hooks. A trigger that throws on the way up takes
 * itself out and leaves the others running: a clipboard tool that is not
 * installed is no reason for the webhook endpoint to stop answering.
 *
 * @returns {Array<{name: string, stop(): void}>}
 */
function startTriggers(config, options, runtime, mounted) {
    const started = [];

    for (const trigger of triggers.list()) {
        if (options.only.length && !options.only.includes(trigger.name)) continue;

        const hooks = hooksOfType(config.hooks, trigger.name).filter((hook) => hook.enabled);
        const configured = hooksOfType(config.hooks, trigger.name).length;
        if (configured > hooks.length) {
            log('info', `${configured - hooks.length} ${trigger.name} hook(s) are turned off`, {
                trigger: trigger.name,
            });
        }
        if (hooks.length === 0) continue;

        try {
            const handle = trigger.start({
                hooks,
                runtime,
                options,
                ...(mounted.get(trigger.name) || {}),
            });
            started.push({ name: trigger.name, stop: handle && handle.stop ? () => handle.stop() : () => {} });
        } catch (err) {
            log('error', `the ${trigger.name} trigger could not start: ${err.message}`, {
                hooks: hooks.map((hook) => hook.name).join('|'),
            });
        }
    }

    return started;
}

// -------------------------------------------------------------------- main ---

/**
 * A refusal to start. Said plainly on the terminal, where somebody typing
 * `gift serve` is watching, and written to error.log, where somebody wondering
 * why PM2 keeps restarting a server that logs nothing will look.
 */
function refuseToStart(message) {
    console.error(`gift serve: ${message}`);
    appendErrorLog(`${stamp()}  error  ${message}\n`);
}

function main(argv) {
    let options;
    try {
        options = parseArgs(argv);
    } catch (err) {
        console.error(`gift serve: ${err.message}`);
        return 2;
    }

    if (options.help) {
        usage();
        return 0;
    }

    // `gift serve` already loaded the settings; do it here too so that
    // `node serve.js` and a systemd unit behave the same way.
    try {
        require('./utils/config.js').loadFor();
    } catch {
        /* running outside the repo — rely on the real environment */
    }

    // Before the config is read, because a config that cannot be read is the
    // failure most in need of somewhere to be written down. hooks.log cannot
    // take it: which file that is comes out of the config that just failed.
    openErrorLog(DEFAULT_ERROR_LOG);
    openHookLogs(DEFAULT_HOOK_LOG_DIR);

    const configFile = path.resolve(options.config || process.env.GIFT_SERVE_CONFIG || DEFAULT_CONFIG);
    let config;
    try {
        config = loadConfig(configFile);
    } catch (err) {
        refuseToStart(err.message);
        return 1;
    }

    const settings = {
        host: options.host || process.env.GIFT_SERVE_HOST || config.host || DEFAULTS.host,
        port: Number(
            options.port || process.env.GIFT_SERVE_PORT || process.env.PORT || config.port || DEFAULTS.port,
        ),
        path: options.path || process.env.GIFT_SERVE_PATH || config.path || DEFAULTS.path,
        // Blank falls through to the next source: an empty GIFT_SERVE_LOG means
        // "unset", not "no log".
        log: options.log || process.env.GIFT_SERVE_LOG || config.log || DEFAULT_LOG,
        dryRun: options.dryRun,
        only: options.only,
        configFile,
        eventsFile: DEFAULT_EVENTS_FILE,
        notificationsFile: DEFAULT_NOTIFICATIONS_FILE,
        devicesFile: DEFAULT_DEVICES_FILE,
        responseLogDir: DEFAULT_HOOK_LOG_DIR,
        trackLogDir: track.TRACK_LOG_DIR,
        trackIgnore: trackIgnoreSetting(),
        password: dashboardPassword(),
    };
    if (!settings.path.startsWith('/')) settings.path = `/${settings.path}`;

    // Turning the file off takes saying so — 'off' (--no-log passes it). Any
    // other value is a file, resolved against this folder when it is relative.
    const off = ['off', 'none', 'no', 'false'];
    openLog(off.includes(String(settings.log).trim().toLowerCase())
        ? null
        : path.resolve(HERE, settings.log));
    openRequestLog(DEFAULT_REQUEST_LOG);

    if (config.missing) {
        log('warn', `no ${path.basename(configFile)} found — nothing is being watched`, {
            hint: `cp ${path.relative(process.cwd(), EXAMPLE_CONFIG)} ${path.relative(process.cwd(), configFile)}`,
        });
    }

    if (!fs.existsSync(WEB_DIST)) {
        log('warn', `${path.relative(HERE, WEB_DIST)} not found — the dashboard will 404 until it is built`, {
            hint: 'pnpm run build',
        });
    }

    // Said once at startup rather than at 3am in the log: a command whose
    // program is not there, or is there and not executable, will fail every
    // time it fires and nothing else will mention it until it does.
    for (const hook of config.hooks) {
        for (const note of command.notes(hook.run, hook.cwd)) {
            log('warn', `hook command: ${note}`, { hook: hook.name, run: hook.run });
        }
    }

    const runtime = createRuntime(settings);
    settings.notifications = notify.createStore(settings.notificationsFile, { log });
    settings.devices = push.createDevices(settings.devicesFile, { log });
    settings.pusher = push.createPusher({ devices: settings.devices, settings: pushSettings, log });
    const { app, mounted } = createApp(config, settings, runtime);
    let started = [];

    const server = app.listen(settings.port, settings.host, () => {
        log('info', `gift hooks listening on http://${settings.host}:${settings.port}`);
        log('info', `health check: http://${settings.host}:${settings.port}/health`);
        log('info', `config ${configFile}`);
        log('info', logFile.path ? `log ${logFile.path}` : 'log console only (--no-log)');
        log('info', `request log ${requestLogFile.path}`);
        if (errorLogFile.path) {
            log('info', `error log ${errorLogFile.path}, and ${path.join(DEFAULT_HOOK_LOG_DIR, '<hook>', 'error.log')}`);
        }
        log('info', `events ${settings.eventsFile}`);
        log('info', `notifications POST /notify → ${settings.notificationsFile}`);
        log('info', settings.pusher.configured()
            ? `push to ${settings.devices.list().length} device(s) in ${settings.devicesFile}`
            : 'push is off — apns_key_file, apns_key_id and apns_team_id are not all set (see ios/README.md)');
        log('info', `tracking POST /track → ${path.join(settings.trackLogDir, '<date>.jsonl')}`);
        if (settings.password) log('info', 'the dashboard is locked: it asks for the password');
        if (settings.dryRun) log('warn', 'dry run — hook commands will not be executed');
        if (settings.only.length) log('warn', `only the ${settings.only.join(', ')} trigger(s) will start`);

        if (config.hooks.length === 0) {
            log('info', 'no hooks configured — `gift create` adds one');
        }
        for (const hook of config.hooks) {
            log('info', `hook ${hook.name}`, {
                trigger: hook.trigger.type,
                watches: hookRecord.line(hook),
                run: hook.run,
                enabled: hook.enabled ? undefined : 'no',
            });
        }

        // Started once the port is actually open, so a second gift losing the
        // EADDRINUSE race does not spend a moment watching the same clipboard.
        started = startTriggers(config, settings, runtime, mounted);
        if (started.length === 0 && config.hooks.length > 0) {
            log('warn', 'no trigger is watching anything — every configured hook is off, or its trigger failed to start');
        }
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            log('error', `port ${settings.port} is already in use`);
        } else {
            log('error', `server error: ${err.message}`);
        }
        process.exitCode = 1;
    });

    const shutdown = (signal) => {
        log('info', `${signal} received, shutting down`);
        for (const trigger of started) {
            try {
                trigger.stop();
            } catch (err) {
                log('warn', `the ${trigger.name} trigger did not stop cleanly: ${err.message}`);
            }
        }
        server.close(() => process.exit(0));
        // Don't wait forever on keep-alive connections.
        setTimeout(() => process.exit(0), 3000).unref();
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    return 0;
}

if (require.main === module) {
    const code = main(process.argv.slice(2));
    if (code !== 0) process.exitCode = code;
}

module.exports = {
    createApp,
    startTriggers,
    loadConfig,
    hooksOfType,
    dashboardData,
    redactHooksJson,
    openLog,
    openRequestLog,
    main,
    // The GitHub trigger's internals were once this file's, and `gift status`
    // and the tests still reach for them by these names.
    verifySignature: github.receiver.verifySignature,
    signatureCandidates: github.receiver.signatureCandidates,
    explainSignatureFailure: github.receiver.explainSignatureFailure,
    fingerprint: github.receiver.fingerprint,
    collectSecrets: github.receiver.collectSecrets,
    matches: github.receiver.matches,
};
