// POST /track: what is accepted, what is refused, and where it lands.
//
//     node --test utils/track.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

const track = require('./track.js');

function tempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'gift-track-'));
}

function sendText(res, status, body) {
    res.status(status).set('content-type', 'text/plain; charset=utf-8').send(body);
}

/** A server with only /track on it, on a free port, torn down by the caller. */
function serve(dir) {
    const app = express();
    const trackLog = track.createTrackLog(dir);
    const warnings = [];
    app.use('/track', track.mount({
        express,
        trackLog,
        log: (level, message) => warnings.push(`${level} ${message}`),
        sendText,
    }));
    return new Promise((resolve) => {
        const server = app.listen(0, '127.0.0.1', () => {
            const url = `http://127.0.0.1:${server.address().port}/track`;
            resolve({ url, warnings, close: () => new Promise((done) => server.close(done)) });
        });
    });
}

function filesIn(dir) {
    return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

// ------------------------------------------------------------- validate ---

test('app and action are required, info is optional', () => {
    assert.deepStrictEqual(
        track.validate({ app: 'lo', action: 'open' }),
        { app: 'lo', action: 'open', info: null },
    );
    assert.deepStrictEqual(
        track.validate({ app: ' lo ', action: 'open', info: { page: '/x' } }),
        { app: 'lo', action: 'open', info: { page: '/x' } },
    );
    assert.deepStrictEqual(track.validate({ app: 'lo', action: 'open', info: '' }).info, null);

    assert.throws(() => track.validate({ action: 'open' }), /'app' is required/);
    assert.throws(() => track.validate({ app: 'lo', action: '  ' }), /'action' is required/);
    assert.throws(() => track.validate({ app: 1, action: 'open' }), /'app' is required/);
    assert.throws(() => track.validate({ app: 'x'.repeat(129), action: 'open' }), /longer than 128/);
    assert.throws(() => track.validate([]), /expected a JSON object/);
    assert.throws(() => track.validate(null), /expected a JSON object/);
});

// --------------------------------------------------------------- record ---

test('events go to one file per local day', () => {
    const dir = tempDir();
    const trackLog = track.createTrackLog(dir);

    const first = new Date(2026, 11, 6, 9, 0, 0);
    const second = new Date(2026, 11, 6, 23, 59, 59);
    const nextDay = new Date(2026, 11, 7, 0, 0, 1);
    trackLog.record({ app: 'lo', action: 'open' }, { now: first, from: '::1' });
    trackLog.record({ app: 'lo', action: 'close', info: { ms: 12 } }, { now: second });
    trackLog.record({ app: 'rab', action: 'open' }, { now: nextDay });

    assert.deepStrictEqual(filesIn(dir), ['2026-12-06.jsonl', '2026-12-07.jsonl']);

    const lines = fs.readFileSync(path.join(dir, '2026-12-06.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.strictEqual(lines.length, 2);
    assert.deepStrictEqual(lines[0], {
        at: first.toISOString(), app: 'lo', action: 'open', info: null, from: '::1',
    });
    assert.deepStrictEqual(lines[1], {
        at: second.toISOString(), app: 'lo', action: 'close', info: { ms: 12 }, from: null,
    });

    if (process.platform !== 'win32') {
        assert.strictEqual(fs.statSync(path.join(dir, '2026-12-06.jsonl')).mode & 0o777, 0o600);
    }
});

test('the folder is not made until something is recorded', () => {
    const dir = path.join(tempDir(), 'track');
    track.createTrackLog(dir);
    assert.strictEqual(fs.existsSync(dir), false);
});

// ---------------------------------------------------------------- route ---

test('POST /track records and answers 204', async () => {
    const dir = tempDir();
    const { url, close } = await serve(dir);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ app: 'lo', action: 'open', info: { page: '/' } }),
        });
        assert.strictEqual(res.status, 204);
        assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');

        const [file] = filesIn(dir);
        assert.match(file, /^\d{4}-\d{2}-\d{2}\.jsonl$/);
        const [line] = fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n').map(JSON.parse);
        assert.strictEqual(line.app, 'lo');
        assert.strictEqual(line.action, 'open');
        assert.deepStrictEqual(line.info, { page: '/' });
        assert.strictEqual(line.from, '127.0.0.1');
    } finally {
        await close();
    }
});

test('a text/plain body, as sendBeacon sends it, is read as JSON', async () => {
    const dir = tempDir();
    const { url, close } = await serve(dir);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ app: 'lo', action: 'leave' }),
        });
        assert.strictEqual(res.status, 204);
        assert.strictEqual(filesIn(dir).length, 1);
    } finally {
        await close();
    }
});

test('bad input is a 400 that says why, and nothing is written', async () => {
    const dir = tempDir();
    const { url, warnings, close } = await serve(dir);
    try {
        const missing = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ app: 'lo' }),
        });
        assert.strictEqual(missing.status, 400);
        assert.match(await missing.text(), /'action' is required/);

        const broken = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{not json',
        });
        assert.strictEqual(broken.status, 400);
        assert.match(await broken.text(), /not valid JSON/);

        const huge = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ app: 'lo', action: 'open', info: 'x'.repeat(20 * 1024) }),
        });
        assert.strictEqual(huge.status, 413);

        assert.deepStrictEqual(filesIn(dir), []);
        assert.strictEqual(warnings.length, 3);
    } finally {
        await close();
    }
});

test('GET /track is 405 and OPTIONS is the preflight', async () => {
    const dir = tempDir();
    const { url, close } = await serve(dir);
    try {
        const get = await fetch(url);
        assert.strictEqual(get.status, 405);
        assert.strictEqual(get.headers.get('allow'), 'POST, OPTIONS');

        const preflight = await fetch(url, { method: 'OPTIONS' });
        assert.strictEqual(preflight.status, 204);
        assert.strictEqual(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    } finally {
        await close();
    }
});

// ------------------------------------------------------------ summarize ---

test('the summary counts by app and action over the days asked for', async () => {
    const dir = tempDir();
    const trackLog = track.createTrackLog(dir);
    const now = new Date(2026, 11, 6, 12, 0, 0);
    const daysAgo = (n) => new Date(2026, 11, 6 - n, 12, 0, 0);

    trackLog.record({ app: 'lo', action: 'open' }, { now });
    trackLog.record({ app: 'lo', action: 'open' }, { now: daysAgo(1) });
    trackLog.record({ app: 'lo', action: 'save', info: { secret: 'x' } }, { now: daysAgo(10), from: '::1' });
    trackLog.record({ app: 'tm', action: 'open' }, { now: daysAgo(3) });
    trackLog.record({ app: 'tm', action: 'open' }, { now: daysAgo(40) });
    fs.appendFileSync(trackLog.fileFor(now), '{not json\n\n{"app":1,"action":"open"}\n');

    const summary = await track.summarize(dir, { days: 30, now });
    assert.strictEqual(summary.days, 30);
    assert.strictEqual(summary.today, '2026-12-06');
    assert.strictEqual(summary.total, 4);
    assert.deepStrictEqual(summary.apps, [
        {
            app: 'lo',
            today: 1,
            week: 2,
            total: 3,
            last: now.toISOString(),
            actions: [{ action: 'open', count: 2 }, { action: 'save', count: 1 }],
        },
        {
            app: 'tm',
            today: 0,
            week: 1,
            total: 1,
            last: daysAgo(3).toISOString(),
            actions: [{ action: 'open', count: 1 }],
        },
    ]);
});

test('no folder yet is an empty summary, not an error', async () => {
    const summary = await track.summarize(path.join(tempDir(), 'missing'));
    assert.strictEqual(summary.total, 0);
    assert.deepStrictEqual(summary.apps, []);
});

// -------------------------------------------------------------- details ---

test('the details of an action count each field by value, with host and path as the page', async () => {
    const dir = tempDir();
    const trackLog = track.createTrackLog(dir);
    const now = new Date(2026, 11, 6, 12, 0, 0);
    const earlier = new Date(2026, 11, 5, 12, 0, 0);

    trackLog.record({ app: 'gcc3', action: 'open', info: { host: 'gcc3.com', path: '/rab', landing: true } }, { now, from: '::1' });
    trackLog.record({ app: 'gcc3', action: 'open', info: { host: 'gcc3.com', path: '/rab', landing: true } }, { now: earlier });
    trackLog.record({ app: 'gcc3', action: 'open', info: { host: 'gcc3.com', path: '/', landing: false, nested: { a: 1 } } }, { now: earlier });
    trackLog.record({ app: 'gcc3', action: 'open' }, { now: earlier });
    trackLog.record({ app: 'gcc3', action: 'click', info: { path: '/rab' } }, { now });
    trackLog.record({ app: 'rab', action: 'open', info: { path: '/' } }, { now });

    const details = await track.details(dir, { app: 'gcc3', action: 'open', now });
    assert.strictEqual(details.total, 4);
    assert.deepStrictEqual(details.fields, [
        {
            field: 'page',
            distinct: 2,
            values: [
                { value: 'gcc3.com/rab', count: 2, last: now.toISOString() },
                { value: 'gcc3.com/', count: 1, last: earlier.toISOString() },
            ],
        },
        {
            field: 'landing',
            distinct: 2,
            values: [
                { value: 'true', count: 2, last: now.toISOString() },
                { value: 'false', count: 1, last: earlier.toISOString() },
            ],
        },
    ]);
    assert.strictEqual(details.events.length, 4);
    assert.deepStrictEqual(details.events[0], {
        at: now.toISOString(),
        info: { host: 'gcc3.com', path: '/rab', landing: true },
        from: '::1',
    });
});

test('the sources of an app add its events up by address', async () => {
    const dir = tempDir();
    const trackLog = track.createTrackLog(dir);
    const now = new Date(2026, 11, 6, 12, 0, 0);
    const earlier = new Date(2026, 11, 5, 12, 0, 0);
    trackLog.record({ app: 'lo', action: 'open' }, { now: earlier, from: '203.0.113.7' });
    trackLog.record({ app: 'lo', action: 'open' }, { now, from: '::ffff:203.0.113.7' });
    trackLog.record({ app: 'lo', action: 'save' }, { now: earlier, from: '203.0.113.7' });
    trackLog.record({ app: 'lo', action: 'open' }, { now: earlier, from: '198.51.100.4' });
    trackLog.record({ app: 'lo', action: 'open' }, { now: earlier, from: '192.0.2.1' });
    trackLog.record({ app: 'tm', action: 'open' }, { now, from: '198.51.100.4' });

    const sources = await track.sources(dir, { app: 'lo', now, ignore: ['192.0.2.1'] });
    assert.strictEqual(sources.total, 4);
    assert.deepStrictEqual(sources.sources, [
        {
            from: '203.0.113.7',
            count: 3,
            last: now.toISOString(),
            actions: [{ action: 'open', count: 2 }, { action: 'save', count: 1 }],
        },
        {
            from: '198.51.100.4',
            count: 1,
            last: earlier.toISOString(),
            actions: [{ action: 'open', count: 1 }],
        },
    ]);
});

test('the details of an action nobody reported are empty, not an error', async () => {
    const details = await track.details(path.join(tempDir(), 'missing'), { app: 'lo', action: 'open' });
    assert.strictEqual(details.total, 0);
    assert.deepStrictEqual(details.fields, []);
    assert.deepStrictEqual(details.events, []);
});

// ------------------------------------------------------------ addresses ---

test('behind a local proxy the address is the one the proxy reports', () => {
    const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
    assert.strictEqual(track.clientAddress(req('127.0.0.1', { 'x-real-ip': '203.0.113.7' })), '203.0.113.7');
    assert.strictEqual(
        track.clientAddress(req('::ffff:127.0.0.1', { 'x-forwarded-for': '10.0.0.1, 203.0.113.7' })),
        '203.0.113.7',
    );
    assert.strictEqual(track.clientAddress(req('::1')), '::1');
    // Not from this machine: the headers are only what the sender typed.
    assert.strictEqual(track.clientAddress(req('::ffff:198.51.100.4', { 'x-real-ip': '203.0.113.7' })), '198.51.100.4');
});

test('events from an ignored address are left out of the summary and the details', async () => {
    const dir = tempDir();
    const trackLog = track.createTrackLog(dir);
    const now = new Date(2026, 11, 6, 12, 0, 0);
    trackLog.record({ app: 'lo', action: 'open', info: { path: '/' } }, { now, from: '203.0.113.7' });
    trackLog.record({ app: 'lo', action: 'open', info: { path: '/me' } }, { now, from: '198.51.100.4' });
    trackLog.record({ app: 'tm', action: 'open' }, { now, from: '198.51.100.4' });

    const ignore = track.ignoreList(' 198.51.100.4, 192.0.2.1 ');
    const summary = await track.summarize(dir, { now, ignore });
    assert.strictEqual(summary.total, 1);
    assert.deepStrictEqual(summary.apps.map((entry) => entry.app), ['lo']);

    const details = await track.details(dir, { app: 'lo', action: 'open', now, ignore });
    assert.strictEqual(details.total, 1);
    assert.deepStrictEqual(details.events.map((event) => event.info.path), ['/']);
});

test('an address added to the ignore list has to be an IP address', () => {
    const ignore = track.ignoreList('198.51.100.4');
    assert.strictEqual(track.addIgnored(ignore, ' ::ffff:203.0.113.7 '), '203.0.113.7');
    assert.strictEqual(track.addIgnored(ignore, '2001:db8::1f'), '2001:db8::1f');
    assert.deepStrictEqual([...ignore], ['198.51.100.4', '203.0.113.7', '2001:db8::1f']);
    assert.throws(() => track.addIgnored(ignore, 'not an address'), /must be an IP address/);
    assert.throws(() => track.addIgnored(ignore, undefined), /must be an IP address/);
});
