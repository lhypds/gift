// The hooks server as the CLI drives it.
//
// The server is not one of the functions/ folders — it is a service that happens
// to be driven from this CLI — so `serve`, `restart` and `stop` are named here
// rather than discovered. All three run a script from the project root, and
// configure themselves from gift's own settings rather than a function's. Each
// script comes as a pair, start.sh and start.bat: Windows runs the .bat, which
// needs no bash, and everywhere else runs the .sh.
//
// They hand the process to PM2 rather than running the server in the foreground;
// `node serve.js` is still the way to run it attached, with --dry-run
// and the other server flags.
//
// `serve` and `restart` run the same script: both pull, install and rebuild the
// dashboard before handing the process to PM2, so both need the network and take
// a while. `gift create` and `gift delete` bounce the server with start.sh
// directly, which skips the pull — they only changed hooks.json.
//
// Two commands reach for these: the dispatcher, which runs them when they are
// typed, and `gift update`, which restarts a running server on the code it just
// pulled. Naming them once keeps both using the same start path.
'use strict';

const path = require('node:path');

const { ROOT } = require('../functions.js');

const SERVER_DIR = ROOT;

/** The root script of that name for this platform: `start` is start.sh, or start.bat on Windows. */
function script(name, platform = process.platform) {
    return path.join(SERVER_DIR, `${name}${platform === 'win32' ? '.bat' : '.sh'}`);
}

const SERVE = {
    name: 'serve',
    description: 'Pull, rebuild the dashboard, and (re)start the hooks server under PM2.',
    dir: SERVER_DIR,
    entry: script('restart'),
};

const RESTART = {
    name: 'restart',
    description: 'Pull, rebuild the dashboard, and restart the hooks server under PM2.',
    dir: SERVER_DIR,
    entry: script('restart'),
};

const STOP = {
    name: 'stop',
    description: 'Stop the hooks server running under PM2.',
    dir: SERVER_DIR,
    entry: script('stop'),
};

// Named entries that run a script instead of being answered by the CLI itself.
const SERVICE = { serve: SERVE, restart: RESTART, stop: STOP };

module.exports = { SERVE, RESTART, STOP, SERVICE, SERVER_DIR, script };
