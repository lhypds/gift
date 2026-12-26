// Push — a notification, sent on to the phones that asked for it.
//
// POST /notify puts a notification on the dashboard's list. The iPhone app
// (ios/) shows the same list, but a phone in a pocket is not looking at it: so
// the app hands the server its device token (POST /api/devices), and every
// notification kept from then on is also sent to Apple's push service, which
// puts it on the phone's lock screen.
//
// Apple wants to know who is sending. That is a key made once at
// developer.apple.com (Certificates, Identifiers & Profiles › Keys › Apple Push
// Notifications service), and three settings in config.json say where it is:
//
//     "apns_key_file": "~/.gift/AuthKey_ABC123DEFG.p8",
//     "apns_key_id":   "ABC123DEFG",
//     "apns_team_id":  "1A2B3C4D5E"
//
// Without them nothing is sent and nothing else changes: the tokens are still
// kept, so pushing starts with the restart that follows setting them.
//
// The tokens live in devices.json, beside notifications.json.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http2 = require('node:http2');
const os = require('node:os');
const path = require('node:path');

/** The app's bundle identifier, which is what Apple calls the topic. */
const DEFAULT_TOPIC = 'com.gcc3.gift';

const HOSTS = {
    production: 'https://api.push.apple.com',
    sandbox: 'https://api.sandbox.push.apple.com',
};

// Apple refuses a token older than an hour, and one refreshed more often than
// every twenty minutes: signed again once it is fifty minutes old.
const JWT_LIFETIME_MS = 50 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10000;
// A phone is one token; a few are a household. Past this the oldest goes.
const MAX_DEVICES = 50;
const MAX_NAME = 64;
// What a notification's text is cut to on its way to a phone: Apple takes 4 KB
// in all, and the lock screen shows a few lines of it.
const MAX_BODY = 1000;

const TOKEN = /^[0-9a-f]{64,200}$/;

function base64url(value) {
    return Buffer.from(value).toString('base64url');
}

function expandHome(value) {
    if (value === '~') return os.homedir();
    if (value.startsWith('~/')) return path.join(os.homedir(), value.slice(2));
    return value;
}

/** A device token as Apple writes it: hex, lower case. Throws the 400 body. */
function validToken(value) {
    const token = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!TOKEN.test(token)) throw new Error("'token' must be a device token: 64 or more hex digits");
    return token;
}

function otherEnvironment(environment) {
    return environment === 'sandbox' ? 'production' : 'sandbox';
}

function load(file) {
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(parsed) ? parsed.filter((device) => device && TOKEN.test(device.token)) : [];
    } catch {
        return [];
    }
}

/**
 * The phones that asked to be told. Without a file it is kept in memory only.
 *
 * @param {string} [file]  where it is mirrored (devices.json)
 * @param {{log?: Function}} [deps]
 */
function createDevices(file, { log = () => {} } = {}) {
    const devices = file ? load(file) : [];
    let unwritable = false;

    const persist = () => {
        if (!file || unwritable) return;
        const temp = `${file}.tmp`;
        try {
            fs.writeFileSync(temp, JSON.stringify(devices), { mode: 0o600 });
            fs.renameSync(temp, file);
        } catch (err) {
            unwritable = true;
            log('warn', `cannot write ${file}: ${err.message}`, {
                hint: 'the phones will have to register again after a restart',
            });
        }
    };

    return {
        /**
         * Keep a token, or bring what is known about it up to date. A phone
         * says which of Apple's two services its token is for only as a first
         * guess — see send(), which corrects it.
         */
        add({ token, environment, name }, { now = new Date() } = {}) {
            const valid = validToken(token);
            const known = devices.find((device) => device.token === valid);
            const label = typeof name === 'string' ? name.trim().slice(0, MAX_NAME) : '';
            if (known) {
                if (label) known.name = label;
                known.seenAt = now.toISOString();
                persist();
                return { ...known };
            }
            const device = {
                token: valid,
                environment: environment === 'sandbox' ? 'sandbox' : 'production',
                name: label || null,
                addedAt: now.toISOString(),
                seenAt: now.toISOString(),
            };
            devices.push(device);
            if (devices.length > MAX_DEVICES) devices.splice(0, devices.length - MAX_DEVICES);
            persist();
            return { ...device };
        },
        /** Forget a token. Says whether it was there. */
        remove(token) {
            const index = devices.findIndex((device) => device.token === String(token).toLowerCase());
            if (index === -1) return false;
            devices.splice(index, 1);
            persist();
            return true;
        },
        /** A token turned out to be for the other of Apple's services. */
        setEnvironment(token, environment) {
            const device = devices.find((entry) => entry.token === token);
            if (!device || device.environment === environment) return;
            device.environment = environment;
            persist();
        },
        list() {
            return devices.map((device) => ({ ...device }));
        },
    };
}

/**
 * The token Apple reads who is sending from: the team and the key's id, signed
 * with the key. ES256, with the signature as the two numbers side by side —
 * not the DER wrapping node gives by default.
 */
function signJwt({ key, keyId, teamId, now = Date.now() }) {
    const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId }));
    const claims = base64url(JSON.stringify({ iss: teamId, iat: Math.floor(now / 1000) }));
    const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
    return `${header}.${claims}.${base64url(signature)}`;
}

function cut(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * What a phone is sent for one notification: its title, who sent it under
 * that, and its message. The id rides along so the app knows which one of its
 * list was pressed.
 */
function payload(notification) {
    const alert = { title: cut(notification.title, 200) };
    if (notification.app) alert.subtitle = cut(notification.app, 100);
    if (notification.message) alert.body = cut(notification.message, MAX_BODY);
    const aps = { alert, sound: 'default' };
    // One app's notifications stand together on the lock screen.
    if (notification.app) aps['thread-id'] = cut(notification.app, 64);
    return { aps, id: notification.id };
}

/** One request on an open connection. Resolves to Apple's status and reason. */
function post(session, headers, body) {
    return new Promise((resolve, reject) => {
        const request = session.request(headers);
        let status = 0;
        let text = '';
        request.setEncoding('utf8');
        request.setTimeout(REQUEST_TIMEOUT_MS, () => request.close(http2.constants.NGHTTP2_CANCEL));
        request.on('response', (answer) => {
            status = Number(answer[':status']);
        });
        request.on('data', (chunk) => {
            text += chunk;
        });
        request.on('error', reject);
        request.on('close', () => {
            if (!status) {
                reject(new Error('no answer'));
                return;
            }
            let reason = null;
            try {
                reason = JSON.parse(text).reason || null;
            } catch {
                /* a 200 has no body */
            }
            resolve({ status, reason });
        });
        request.end(body);
    });
}

/**
 * The sender.
 *
 * @param {object} deps
 * @param {object} deps.devices    a createDevices() store
 * @param {Function} deps.settings () => {keyFile, keyId, teamId, topic} — asked each time,
 *                                 so the key can be put in place without a restart
 * @param {Function} [deps.log]
 * @param {object} [deps.hosts]    where each environment is; tests point these at themselves
 */
function createPusher({ devices, settings, log = () => {}, hosts = HOSTS }) {
    let jwt = null;
    let complained = '';

    /** The settings, when all three are there; otherwise null. */
    const configured = () => {
        const current = settings() || {};
        if (!current.keyFile || !current.keyId || !current.teamId) return null;
        return { ...current, keyFile: path.resolve(expandHome(String(current.keyFile))), topic: current.topic || DEFAULT_TOPIC };
    };

    const token = (current, now) => {
        const made = `${current.keyFile}|${current.keyId}|${current.teamId}`;
        if (jwt && jwt.made === made && now - jwt.at < JWT_LIFETIME_MS) return jwt.value;
        const key = fs.readFileSync(current.keyFile, 'utf8');
        jwt = { made, at: now, value: signJwt({ key, keyId: current.keyId, teamId: current.teamId, now }) };
        return jwt.value;
    };

    /** Everything for one of Apple's two services, down one connection. */
    const sendTo = async (environment, targets, headers, body) => {
        const session = http2.connect(hosts[environment]);
        // Without a listener a connection that cannot be made is an uncaught
        // error; with one, each request on it fails by itself.
        session.on('error', () => {});
        try {
            return await Promise.all(targets.map((device) => post(
                session,
                { ...headers, ':path': `/3/device/${device.token}` },
                body,
            ).then(
                (answer) => ({ device, ...answer }),
                (err) => ({ device, status: 0, reason: err.message }),
            )));
        } finally {
            session.close();
        }
    };

    return {
        /** Whether a notification would be sent anywhere at all. */
        configured() {
            return Boolean(configured());
        },

        /**
         * Send one notification to every phone. Never throws and never
         * rejects: a notification that reached the dashboard has done what
         * POST /notify promised, whatever Apple says afterwards.
         *
         * @returns {Promise<{sent: number, failed: number}>}
         */
        async send(notification, { now = Date.now() } = {}) {
            const result = { sent: 0, failed: 0 };
            const targets = devices.list();
            const current = configured();
            if (!current || targets.length === 0) return result;

            let authorization;
            try {
                authorization = `bearer ${token(current, now)}`;
                complained = '';
            } catch (err) {
                // Said once per reason, not once per notification.
                if (complained !== err.message) {
                    complained = err.message;
                    log('error', `push: cannot sign with ${current.keyFile}: ${err.message}`);
                }
                return { sent: 0, failed: targets.length };
            }

            const headers = {
                ':method': 'POST',
                authorization,
                'apns-topic': current.topic,
                'apns-push-type': 'alert',
                'apns-priority': '10',
                // Kept by Apple for a day if the phone is off, not for ever.
                'apns-expiration': String(Math.floor(now / 1000) + 86400),
                'content-type': 'application/json',
            };
            // The id also names it on the phone, so the app can take it off
            // the lock screen when it is taken off the list.
            if (notification.id && String(notification.id).length <= 64) headers['apns-collapse-id'] = String(notification.id);
            const body = JSON.stringify(payload(notification));

            const attempt = async (list) => {
                const answers = [];
                for (const environment of Object.keys(hosts)) {
                    const mine = list.filter((device) => device.environment === environment);
                    if (mine.length) answers.push(...await sendTo(environment, mine, headers, body));
                }
                return answers;
            };

            let answers;
            try {
                answers = await attempt(targets);
                // A token is for one of the two services, and which depends on
                // how the app was signed — not something the app can say for
                // certain. One refused as bad is tried at the other, once.
                const refused = answers.filter((answer) => answer.status === 400 && answer.reason === 'BadDeviceToken');
                if (refused.length) {
                    const again = await attempt(refused.map(({ device }) => ({
                        ...device,
                        environment: otherEnvironment(device.environment),
                    })));
                    answers = answers.filter((answer) => !refused.includes(answer)).concat(again);
                    for (const answer of again) {
                        if (answer.status === 200) devices.setEnvironment(answer.device.token, answer.device.environment);
                        // Bad at both: not a token at all any more.
                        else if (answer.reason === 'BadDeviceToken') answer.gone = true;
                    }
                }
            } catch (err) {
                log('error', `push failed: ${err.message}`);
                return { sent: 0, failed: targets.length };
            }

            for (const answer of answers) {
                if (answer.status === 200) {
                    result.sent += 1;
                    continue;
                }
                result.failed += 1;
                // The app was deleted, or the token replaced by a newer one.
                if (answer.status === 410 || answer.gone) devices.remove(answer.device.token);
                log('warn', `push refused: ${answer.reason || answer.status}`, {
                    status: answer.status || undefined,
                    device: answer.device.name || `${answer.device.token.slice(0, 8)}…`,
                    forgotten: answer.status === 410 || answer.gone ? 'yes' : undefined,
                });
            }
            if (result.sent) log('info', `pushed to ${result.sent} device(s): ${notification.title}`);
            return result;
        },
    };
}

module.exports = {
    DEFAULT_TOPIC,
    HOSTS,
    MAX_DEVICES,
    validToken,
    createDevices,
    createPusher,
    signJwt,
    payload,
};
