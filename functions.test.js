'use strict';

// A shell function comes as a pair, .sh and .bat, and each platform runs its
// own. These pin which of the two is picked, and that every shell script gift
// runs itself does have its twin.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const functions = require('./functions.js');
const service = require('./utils/service.js');
const hooks = require('./utils/hooks.js');

const dir = (name) => path.join(functions.ROOT, 'functions', name);

test('Windows runs a function\'s .bat and everywhere else its .sh', () => {
    for (const name of ['pull-repos', 'weekly-prs']) {
        assert.strictEqual(functions.findEntry(dir(name), name, 'win32'), path.join(dir(name), `${name}.bat`));
        assert.strictEqual(functions.findEntry(dir(name), name, 'darwin'), path.join(dir(name), `${name}.sh`));
        assert.strictEqual(functions.findEntry(dir(name), name, 'linux'), path.join(dir(name), `${name}.sh`));
    }
});

test('a .bat is never a candidate off Windows', () => {
    assert.ok(functions.entryCandidates('pull-repos', 'linux').every((file) => !/\.(bat|cmd)$/.test(file)));
    assert.deepStrictEqual(functions.entryCandidates('pull-repos', 'win32').slice(0, 4), [
        'main.bat',
        'main.cmd',
        'main.sh',
        'main.js',
    ]);
});

test('every shell script of a function has both a .sh and a .bat', () => {
    for (const entry of fs.readdirSync(path.join(functions.ROOT, 'functions'), { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const files = fs.readdirSync(dir(entry.name));
        for (const file of files) {
            const ext = path.extname(file);
            if (ext !== '.sh' && ext !== '.bat') continue;
            const twin = `${path.basename(file, ext)}${ext === '.sh' ? '.bat' : '.sh'}`;
            assert.ok(files.includes(twin), `functions/${entry.name}/${file} has no ${twin} beside it`);
        }
    }
});

test('the server scripts exist for both platforms', () => {
    for (const name of ['start', 'stop', 'restart']) {
        for (const platform of ['win32', 'linux']) {
            const file = service.script(name, platform);
            assert.strictEqual(path.extname(file), platform === 'win32' ? '.bat' : '.sh');
            assert.ok(fs.existsSync(file), `${path.basename(file)} is missing`);
        }
    }
});

test('restarting the server runs start.bat through cmd on Windows and start.sh through bash elsewhere', () => {
    const calls = [];
    const run = (file, args) => {
        calls.push([file, args]);
        return { status: 0 };
    };

    assert.deepStrictEqual(hooks.restartServer(run, 'linux'), { ok: true });
    assert.deepStrictEqual(calls.pop(), ['bash', [service.script('start', 'linux')]]);

    assert.deepStrictEqual(hooks.restartServer(run, 'win32'), { ok: true });
    const [file, args] = calls.pop();
    assert.notStrictEqual(file, 'bash');
    assert.deepStrictEqual(args, ['/d', '/c', service.script('start', 'win32')]);

    const failed = hooks.restartServer(() => ({ status: 3 }), 'win32');
    assert.deepStrictEqual(failed, { ok: false, message: 'start.bat exited 3' });
});
