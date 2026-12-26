// POST /notify: what is accepted, what is refused, and what the list holds.
//
//     node --test utils/notify.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

const notify = require('./notify.js');

function sendText(res, status, body) {
    res.status(status).set('content-type', 'text/plain; charset=utf-8').send(body);
}

/** A server with only /notify on it, on a free port, torn down by the caller. */
function serve(store) {
    const app = express();
    app.use('/notify', notify.mount({ express, store, log: () => {}, sendText }));
    return new Promise((resolve) => {
        const server = app.listen(0, '127.0.0.1', () => {
            const url = `http://127.0.0.1:${server.address().port}/notify`;
            resolve({ url, close: () => new Promise((done) => server.close(done)) });
        });
    });
}

function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
}

test('title is required, message and app are optional', () => {
    assert.deepStrictEqual(
        notify.validate({ title: ' Done ' }),
        { title: 'Done', message: null, app: null },
    );
    assert.deepStrictEqual(
        notify.validate({ title: 'Done', message: 'a\nb', app: 'backup' }),
        { title: 'Done', message: 'a\nb', app: 'backup' },
    );
    assert.throws(() => notify.validate({ message: 'x' }), /'title' is required/);
    assert.throws(() => notify.validate({ title: '  ' }), /'title' is required/);
    assert.throws(() => notify.validate({ title: 1 }), /'title' must be a string/);
    assert.throws(() => notify.validate({ title: 'x'.repeat(201) }), /longer than 200/);
    assert.throws(() => notify.validate({ title: 'x', message: {} }), /'message' must be a string/);
    assert.throws(() => notify.validate([]), /expected a JSON object/);
});

test('the list is newest first and survives a restart', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gift-notify-')), 'notifications.json');
    const store = notify.createStore(file);
    store.add({ title: 'first' });
    store.add({ title: 'second', message: 'more', app: 'lo' });

    const again = notify.createStore(file).list();
    assert.deepStrictEqual(again.map((item) => item.title), ['second', 'first']);
    assert.strictEqual(again[0].message, 'more');
    assert.strictEqual(again[0].app, 'lo');
    assert.ok(again[0].id && again[0].timestamp);
});

test('one can be taken off the list by its id', () => {
    const store = notify.createStore();
    store.add({ title: 'keep' });
    const gone = store.add({ title: 'gone' });
    assert.strictEqual(store.remove(gone.id), true);
    assert.strictEqual(store.remove(gone.id), false);
    assert.deepStrictEqual(store.list().map((item) => item.title), ['keep']);
});

test('old notifications drop off, and the list is capped', () => {
    const store = notify.createStore();
    const now = Date.now();
    store.add({ title: 'old' }, { now: new Date(now - notify.RETENTION_MS - 1000) });
    store.add({ title: 'new' }, { now: new Date(now) });
    assert.deepStrictEqual(store.list(now).map((item) => item.title), ['new']);

    for (let i = 0; i < notify.MAX_NOTIFICATIONS + 5; i++) store.add({ title: `n${i}` });
    assert.strictEqual(store.list().length, notify.MAX_NOTIFICATIONS);
});

test('POST /notify keeps a notification and refuses a bad one', async () => {
    const store = notify.createStore();
    const server = await serve(store);
    try {
        const ok = await post(server.url, JSON.stringify({ title: 'Deployed', app: 'lo' }));
        assert.strictEqual(ok.status, 204);
        assert.strictEqual(store.list()[0].title, 'Deployed');

        const missing = await post(server.url, JSON.stringify({ message: 'no title' }));
        assert.strictEqual(missing.status, 400);
        assert.match(await missing.text(), /'title' is required/);

        const broken = await post(server.url, '{not json');
        assert.strictEqual(broken.status, 400);

        const get = await fetch(server.url);
        assert.strictEqual(get.status, 405);
        assert.strictEqual(store.list().length, 1);
    } finally {
        await server.close();
    }
});
