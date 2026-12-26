// Push: which phones are kept, what Apple is sent, and what its answers do.
//
//     node --test utils/push.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http2 = require('node:http2');
const os = require('node:os');
const path = require('node:path');

const push = require('./push.js');

const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);

function temp(name) {
    return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gift-push-')), name);
}

/** A key like Apple's, and the file a server would be pointed at. */
function makeKey() {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const file = temp('AuthKey_TEST.p8');
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    return { file, publicKey };
}

/**
 * Something that answers as Apple's service does, over plain HTTP/2. `answer`
 * is given the device token and says the status and reason.
 */
function apple(answer) {
    const requests = [];
    const server = http2.createServer();
    server.on('stream', (stream, headers) => {
        let body = '';
        stream.setEncoding('utf8');
        stream.on('data', (chunk) => {
            body += chunk;
        });
        stream.on('end', () => {
            const token = headers[':path'].split('/').pop();
            requests.push({ token, headers, body: JSON.parse(body) });
            const { status, reason } = answer(token);
            stream.respond({ ':status': status });
            stream.end(reason ? JSON.stringify({ reason }) : '');
        });
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            resolve({
                url: `http://127.0.0.1:${server.address().port}`,
                requests,
                close: () => new Promise((done) => server.close(done)),
            });
        });
    });
}

test('a device token is hex, and kept once', () => {
    assert.strictEqual(push.validToken(` ${'AB'.repeat(32)} `), 'ab'.repeat(32));
    assert.throws(() => push.validToken('nope'), /must be a device token/);
    assert.throws(() => push.validToken(undefined), /must be a device token/);

    const file = temp('devices.json');
    const devices = push.createDevices(file);
    devices.add({ token: TOKEN_A, environment: 'sandbox', name: 'phone' });
    devices.add({ token: TOKEN_A, name: 'renamed' });
    devices.add({ token: TOKEN_B });
    assert.throws(() => devices.add({ token: 'x' }), /must be a device token/);

    const again = push.createDevices(file).list();
    assert.deepStrictEqual(again.map((d) => [d.token, d.environment, d.name]), [
        [TOKEN_A, 'sandbox', 'renamed'],
        [TOKEN_B, 'production', null],
    ]);
    assert.strictEqual(devices.remove(TOKEN_B), true);
    assert.strictEqual(devices.remove(TOKEN_B), false);
});

test('the payload carries the title, the app and the message', () => {
    assert.deepStrictEqual(push.payload({ id: '1', title: 'Done', message: '42 files', app: 'backup' }), {
        aps: { alert: { title: 'Done', subtitle: 'backup', body: '42 files' }, sound: 'default', 'thread-id': 'backup' },
        id: '1',
    });
    assert.deepStrictEqual(push.payload({ id: '2', title: 'Only', message: null, app: null }), {
        aps: { alert: { title: 'Only' }, sound: 'default' },
        id: '2',
    });
    assert.ok(push.payload({ id: '3', title: 't', message: 'x'.repeat(5000) }).aps.alert.body.length <= 1000);
});

test('nothing is sent until the key is configured', async () => {
    const devices = push.createDevices();
    devices.add({ token: TOKEN_A });
    const pusher = push.createPusher({ devices, settings: () => ({ keyId: 'K', teamId: 'T' }) });
    assert.strictEqual(pusher.configured(), false);
    assert.deepStrictEqual(await pusher.send({ id: '1', title: 'x' }), { sent: 0, failed: 0 });
});

test('a notification is signed and sent to every device', async () => {
    const key = makeKey();
    const server = await apple(() => ({ status: 200 }));
    try {
        const devices = push.createDevices();
        devices.add({ token: TOKEN_A });
        devices.add({ token: TOKEN_B, environment: 'sandbox' });
        const pusher = push.createPusher({
            devices,
            settings: () => ({ keyFile: key.file, keyId: 'KEY1234567', teamId: 'TEAM123456' }),
            hosts: { production: server.url, sandbox: server.url },
        });
        assert.strictEqual(pusher.configured(), true);

        const result = await pusher.send({ id: 'n-1', title: 'Deployed', message: 'ok', app: 'lo' });
        assert.deepStrictEqual(result, { sent: 2, failed: 0 });
        assert.deepStrictEqual(server.requests.map((r) => r.token).sort(), [TOKEN_A, TOKEN_B]);

        const { headers, body } = server.requests[0];
        assert.strictEqual(headers['apns-topic'], push.DEFAULT_TOPIC);
        assert.strictEqual(headers['apns-push-type'], 'alert');
        assert.strictEqual(headers['apns-collapse-id'], 'n-1');
        assert.strictEqual(body.aps.alert.title, 'Deployed');
        assert.strictEqual(body.id, 'n-1');

        // The bearer token is one Apple could check with the key's public half.
        const [head, claims, signature] = headers.authorization.replace(/^bearer /, '').split('.');
        assert.deepStrictEqual(JSON.parse(Buffer.from(head, 'base64url')), { alg: 'ES256', kid: 'KEY1234567' });
        assert.strictEqual(JSON.parse(Buffer.from(claims, 'base64url')).iss, 'TEAM123456');
        assert.ok(crypto.verify(
            'sha256',
            Buffer.from(`${head}.${claims}`),
            { key: key.publicKey, dsaEncoding: 'ieee-p1363' },
            Buffer.from(signature, 'base64url'),
        ));
    } finally {
        await server.close();
    }
});

test('a token for the other service is found there, and a dead one forgotten', async () => {
    const key = makeKey();
    // Production does not know A; sandbox does. B's app was deleted.
    const production = await apple((token) => (token === TOKEN_A
        ? { status: 400, reason: 'BadDeviceToken' }
        : { status: 410, reason: 'Unregistered' }));
    const sandbox = await apple(() => ({ status: 200 }));
    try {
        const devices = push.createDevices();
        devices.add({ token: TOKEN_A });
        devices.add({ token: TOKEN_B });
        const pusher = push.createPusher({
            devices,
            settings: () => ({ keyFile: key.file, keyId: 'K', teamId: 'T', topic: 'com.example.app' }),
            hosts: { production: production.url, sandbox: sandbox.url },
        });

        assert.deepStrictEqual(await pusher.send({ id: '1', title: 'x' }), { sent: 1, failed: 1 });
        assert.deepStrictEqual(devices.list().map((d) => [d.token, d.environment]), [[TOKEN_A, 'sandbox']]);
        assert.strictEqual(sandbox.requests[0].headers['apns-topic'], 'com.example.app');

        // The next one goes straight to where the token was found.
        assert.deepStrictEqual(await pusher.send({ id: '2', title: 'y' }), { sent: 1, failed: 0 });
        assert.strictEqual(production.requests.length, 2);
        assert.strictEqual(sandbox.requests.length, 2);
    } finally {
        await production.close();
        await sandbox.close();
    }
});

test('a key that cannot be read, or a service that cannot be reached, fails quietly', async () => {
    const devices = push.createDevices();
    devices.add({ token: TOKEN_A });
    const missing = push.createPusher({
        devices,
        settings: () => ({ keyFile: '/nonexistent/AuthKey.p8', keyId: 'K', teamId: 'T' }),
    });
    assert.deepStrictEqual(await missing.send({ id: '1', title: 'x' }), { sent: 0, failed: 1 });

    const key = makeKey();
    const unreachable = push.createPusher({
        devices,
        settings: () => ({ keyFile: key.file, keyId: 'K', teamId: 'T' }),
        hosts: { production: 'http://127.0.0.1:1', sandbox: 'http://127.0.0.1:1' },
    });
    assert.deepStrictEqual(await unreachable.send({ id: '1', title: 'x' }), { sent: 0, failed: 1 });
    assert.strictEqual(devices.list().length, 1);
});
