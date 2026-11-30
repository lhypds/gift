// What a hook's command inherits from the server that runs it.
//
//     node --test triggers/runtime.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { hookBaseEnv } = require('./runtime.js');

test("a hook does not inherit the server's own PM2 name and port", () => {
    const env = hookBaseEnv({ PATH: '/usr/bin', HOME: '/root', PM2_NAME: 'gift.example.com', PORT: '3999' });

    // A deploy script reading these would stop gift, or bind gift's port.
    assert.deepStrictEqual(env, { PATH: '/usr/bin', HOME: '/root' });
});

test('the server keeps its own environment', () => {
    const source = { PM2_NAME: 'gift', PORT: '3999' };
    hookBaseEnv(source);

    assert.deepStrictEqual(source, { PM2_NAME: 'gift', PORT: '3999' });
});
