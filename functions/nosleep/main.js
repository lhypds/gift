#!/usr/bin/env node
// nosleep — keep the computer awake in the background, until stopped or for a while.
//
// The work is left to a small process of the system's own that holds the
// machine awake for as long as it lives, started detached so it outlasts this
// one and the terminal:
//
//   macOS     caffeinate -dimsu [-t SECONDS]
//   Windows   a hidden PowerShell that calls SetThreadExecutionState and sleeps
//   Linux     systemd-inhibit --what=idle:sleep sleep SECONDS|infinity
//
// Its PID is kept in ~/.gift/nosleep.pid, so `stop` and `status` can find it
// from any terminal. Stopping is killing it: the system lets go of the hold as
// soon as the process holding it is gone.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn, spawnSync } = require('node:child_process');

const NAME = 'nosleep';
const STATE_DIR = path.join(os.homedir(), '.gift');
const PIDFILE = path.join(STATE_DIR, 'nosleep.pid');

const PLATFORM = process.platform;
const MACHINE = PLATFORM === 'darwin' ? 'Mac' : 'computer';

function usage() {
    console.log(`Usage: gift ${NAME} [start [DURATION] | stop | status]

Keep the ${MACHINE} awake in the background: no idle sleep, no display sleep.
Without a command it shows the status and a menu to choose from.

Commands:
  start             Stay awake until stopped
  start DURATION    Stay awake for a while: 90, 90s, 45m, 2h or 1h30m
  stop              Let the ${MACHINE} sleep normally again
  status            Say whether it is running, and for how much longer

Options:
  -h, --help        Show this help

Works on macOS (caffeinate), Windows (SetThreadExecutionState through
PowerShell) and Linux (systemd-inhibit).`);
}

// ---------------------------------------------------------------- durations

/** Seconds in a duration: `90`, `90s`, `45m`, `2h`, `1h30m`. Null when it is not one. */
function toSeconds(text) {
    const value = String(text || '').trim().toLowerCase();
    if (/^\d+$/.test(value)) return Number(value) || null;
    if (!/^(\d+[hms])+$/.test(value)) return null;

    const unit = { h: 3600, m: 60, s: 1 };
    let total = 0;
    for (const [, count, suffix] of value.matchAll(/(\d+)([hms])/g)) total += Number(count) * unit[suffix];
    return total || null;
}

/** `2h 5m`, `45m`, `30s` — for saying how long is left. */
function formatSeconds(total) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const parts = [];
    if (h) parts.push(`${h}h`);
    if (m) parts.push(`${m}m`);
    if (s && !h) parts.push(`${s}s`);
    return parts.join(' ') || '0s';
}

// ------------------------------------------------------------- the pidfile

/**
 * What the pidfile says: `{ pid, until }`, `until` being when a timed hold ends
 * (ms since the epoch) or null. A bare PID, as the old nosleep.sh wrote it, is
 * read too.
 */
function readState() {
    let text;
    try {
        text = fs.readFileSync(PIDFILE, 'utf8').trim();
    } catch {
        return null;
    }
    if (/^\d+$/.test(text)) return { pid: Number(text), until: null };
    try {
        const parsed = JSON.parse(text);
        if (Number.isInteger(parsed.pid)) return { pid: parsed.pid, until: parsed.until || null };
    } catch {
        /* not ours to read */
    }
    return null;
}

function writeState(state) {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(PIDFILE, `${JSON.stringify(state)}\n`);
}

function clearState() {
    try {
        fs.unlinkSync(PIDFILE);
    } catch {
        /* already gone */
    }
}

/**
 * The name of the program running as `pid`, or null when nothing is. Asked of
 * the system rather than trusted from the pidfile: a PID left behind by a
 * reboot may belong to anything by now.
 */
function programOf(pid) {
    if (PLATFORM === 'win32') {
        const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
            encoding: 'utf8',
            windowsHide: true,
        });
        const match = /^"([^"]+)","(\d+)"/m.exec(result.stdout || '');
        return match && Number(match[2]) === pid ? match[1] : null;
    }
    const result = spawnSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' });
    const name = (result.stdout || '').trim();
    return result.status === 0 && name ? name : null;
}

/** The programs the hold may be running as, on this system. */
const HOLDERS = {
    darwin: /caffeinate/i,
    win32: /^(powershell|pwsh)(\.exe)?$/i,
    linux: /systemd-inhib/i, // `comm` cuts names at 15 characters
};

/** The running hold, or null — clearing a pidfile that no longer names one. */
function running() {
    const state = readState();
    if (!state) {
        if (fs.existsSync(PIDFILE)) clearState();
        return null;
    }
    const program = programOf(state.pid);
    const holder = HOLDERS[PLATFORM];
    if (program && (!holder || holder.test(path.basename(program)))) return state;
    clearState();
    return null;
}

// ------------------------------------------------------------ holding awake

/**
 * The command that holds this system awake for `seconds`, or until killed when
 * `seconds` is null.
 */
function holdCommand(seconds) {
    if (PLATFORM === 'darwin') {
        // -d display, -i idle, -m disk, -s system (on AC power), -u user active
        return ['caffeinate', seconds ? ['-dimsu', '-t', String(seconds)] : ['-dimsu']];
    }

    if (PLATFORM === 'win32') {
        // ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED, held by this
        // thread until the process ends.
        const wait = seconds ? `Start-Sleep -Seconds ${seconds}` : 'while ($true) { Start-Sleep -Seconds 3600 }';
        const script = [
            "$sig = '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint esFlags);'",
            '$k = Add-Type -MemberDefinition $sig -Name Power -Namespace GiftNoSleep -PassThru',
            '[void]$k::SetThreadExecutionState([uint32]2147483651)',
            wait,
        ].join('\n');
        const encoded = Buffer.from(script, 'utf16le').toString('base64');
        return [
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        ];
    }

    if (PLATFORM === 'linux') {
        return [
            'systemd-inhibit',
            ['--what=idle:sleep', '--who=gift', '--why=gift nosleep', '--mode=block', 'sleep', seconds ? String(seconds) : 'infinity'],
        ];
    }

    return null;
}

/** Start the detached hold; resolves with its PID, or rejects when it could not be started. */
function startHold(seconds) {
    const command = holdCommand(seconds);
    if (!command) return Promise.reject(new Error(`${PLATFORM} is not supported (macOS, Windows and Linux are)`));

    const [file, args] = command;
    return new Promise((resolve, reject) => {
        const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true });
        child.once('error', (err) => {
            reject(err.code === 'ENOENT' ? new Error(`${file} was not found — it is what keeps the ${MACHINE} awake`) : err);
        });
        child.once('spawn', () => {
            child.unref();
            // One that quits straight away (no rights, no session bus) is not holding anything.
            const early = (code) => reject(new Error(`${file} quit at once (exit ${code === null ? 'by signal' : code})`));
            child.once('exit', early);
            setTimeout(() => {
                child.off('exit', early);
                resolve(child.pid);
            }, 400);
        });
    });
}

function stopHold(pid) {
    try {
        process.kill(pid); // TerminateProcess on Windows, SIGTERM elsewhere
        return true;
    } catch (err) {
        return err.code === 'ESRCH';
    }
}

// ----------------------------------------------------------------- commands

async function doStart(duration) {
    const held = running();
    if (held) {
        console.log(`Already running (PID ${held.pid}). Run 'gift ${NAME} stop' first to restart.`);
        return 1;
    }

    let seconds = null;
    if (duration) {
        seconds = toSeconds(duration);
        if (!seconds) {
            console.error(`Invalid duration: ${duration} (use e.g. 90, 30m, 2h, 1h30m)`);
            return 2;
        }
    }

    let pid;
    try {
        pid = await startHold(seconds);
    } catch (err) {
        console.error(`Could not keep the ${MACHINE} awake: ${err.message}`);
        return 1;
    }
    writeState({ pid, until: seconds ? Date.now() + seconds * 1000 : null });

    if (seconds) console.log(`Keeping the ${MACHINE} awake for ${formatSeconds(seconds)} in the background (PID ${pid}).`);
    else console.log(`Keeping the ${MACHINE} awake in the background (PID ${pid}). Run 'gift ${NAME} stop' to stop.`);
    return 0;
}

function doStop() {
    const held = running();
    if (!held) {
        console.log('Not running.');
        return 0;
    }
    if (!stopHold(held.pid)) {
        console.error(`Could not stop PID ${held.pid}.`);
        return 1;
    }
    clearState();
    console.log(`Stopped (PID ${held.pid}). The ${MACHINE} can sleep normally now.`);
    return 0;
}

function doStatus() {
    const held = running();
    if (!held) {
        console.log('Not running.');
        return 0;
    }
    const left = held.until ? Math.max(0, Math.round((held.until - Date.now()) / 1000)) : null;
    console.log(left === null ? `Running (PID ${held.pid}), until stopped.` : `Running (PID ${held.pid}), ${formatSeconds(left)} left.`);
    return 0;
}

// --------------------------------------------------------------------- menu

/**
 * An arrow-key menu: up/down or j/k move, a digit jumps, enter picks, q or Esc
 * backs out. Resolves with the index picked, or -1.
 */
function menu(title, options) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return Promise.resolve(-1);

    return new Promise((resolve) => {
        const out = process.stdout;
        let selected = 0;
        const draw = (first) => {
            if (!first) out.write(`\x1b[${options.length}A`);
            options.forEach((option, i) => {
                out.write(i === selected ? `\x1b[2K  \x1b[7m> ${option}\x1b[0m\n` : `\x1b[2K    ${option}\n`);
            });
        };

        out.write(`${title}  (↑/↓ to move, Enter to select, q to quit)\n\x1b[?25l`);
        draw(true);

        readline.emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();

        const finish = (choice) => {
            process.stdin.off('keypress', onKey);
            process.stdin.setRawMode(false);
            process.stdin.pause();
            out.write('\x1b[?25h');
            resolve(choice);
        };
        const onKey = (str, key = {}) => {
            if (key.ctrl && key.name === 'c') return finish(-1);
            if (key.name === 'up' || key.name === 'k') selected = (selected - 1 + options.length) % options.length;
            else if (key.name === 'down' || key.name === 'j') selected = (selected + 1) % options.length;
            else if (key.name === 'return' || key.name === 'enter') return finish(selected);
            else if (key.name === 'q' || key.name === 'escape') return finish(-1);
            else if (/^[1-9]$/.test(str || '') && Number(str) <= options.length) selected = Number(str) - 1;
            else return;
            draw(false);
        };
        process.stdin.on('keypress', onKey);
    });
}

function askLine(question) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question(question, (answer) => {
            rl.close();
            resolve(answer.trim());
        });
        rl.on('SIGINT', () => {
            rl.close();
            resolve('');
        });
    });
}

async function interactive() {
    doStatus();
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.log(`Run 'gift ${NAME} start [DURATION]', 'stop' or 'status'.`);
        return 0;
    }

    const action = await menu('Choose:', ['start', 'stop', 'status', 'quit']);
    if (action === 1) return doStop();
    if (action === 2) return doStatus();
    if (action !== 0) return 0;

    const durations = ['Until stopped', '30m', '1h', '2h', '4h', '8h', 'Custom...'];
    const pick = await menu('Duration:', durations);
    if (pick === -1) return 0;
    if (pick === 0) return doStart(null);
    if (pick === durations.length - 1) {
        const answer = await askLine('Duration (e.g. 90, 45m, 3h): ');
        return answer ? doStart(answer) : 0;
    }
    return doStart(durations[pick]);
}

// --------------------------------------------------------------------- main

async function main(argv) {
    const [action, ...rest] = argv;
    if (action === '-h' || action === '--help' || action === 'help') {
        usage();
        return 0;
    }
    switch (action) {
        case undefined:
            return interactive();
        case 'start':
            return doStart(rest[0]);
        case 'stop':
            return doStop();
        case 'status':
            return doStatus();
        default:
            console.error(`Unknown command: ${action}\n`);
            usage();
            return 2;
    }
}

if (require.main === module) {
    main(process.argv.slice(2)).then(
        (code) => process.exit(code),
        (err) => {
            console.error(err.message || err);
            process.exit(1);
        },
    );
}

module.exports = { toSeconds, formatSeconds, holdCommand };
