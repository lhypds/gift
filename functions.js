// Function discovery. Every folder in functions/ that holds an entry script is a
// `gift` function, and the folder name is the function name.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = __dirname;
const FUNCTIONS_DIR = path.join(ROOT, 'functions');

/**
 * Entry script names accepted inside a function folder, most specific first.
 * Folder names are hyphenated; a script may spell its own name with underscores
 * (`weekly-prs/weekly_prs.sh`), so both spellings are accepted.
 *
 * A shell function comes as a pair — `pull-repos.sh` and `pull-repos.bat` — and
 * the platform's own shell is tried first: Windows runs the .bat, which needs
 * no bash, and everywhere else runs the .sh. A .sh with no .bat beside it still
 * runs on Windows, through the bash on PATH.
 */
function entryExtensions(platform = process.platform) {
    return platform === 'win32' ? ['.bat', '.cmd', '.sh', '.js'] : ['.sh', '.js'];
}

function entryCandidates(name, platform = process.platform) {
    const underscored = name.replace(/-/g, '_');
    const hyphenated = name.replace(/_/g, '-');
    const names = [];
    for (const base of ['main', name, underscored, hyphenated]) {
        for (const ext of entryExtensions(platform)) names.push(`${base}${ext}`);
    }
    return [...new Set(names)];
}

function findEntry(dir, name, platform = process.platform) {
    for (const candidate of entryCandidates(name, platform)) {
        const entry = path.join(dir, candidate);
        if (fs.existsSync(entry) && fs.statSync(entry).isFile()) return entry;
    }

    // Fall back to a lone shell script in the folder, the platform's own first.
    const files = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => e.name);
    for (const ext of entryExtensions(platform)) {
        if (ext === '.js') continue;
        const shells = files.filter((file) => file.endsWith(ext));
        if (shells.length === 1) return path.join(dir, shells[0]);
    }

    return null;
}

/**
 * One-line summary for `gift help`, taken from the folder's README: the first
 * line of prose after the title and its underline.
 */
function readDescription(dir) {
    for (const file of ['README.txt', 'README.md']) {
        const readme = path.join(dir, file);
        if (!fs.existsSync(readme)) continue;

        let lines;
        try {
            lines = fs.readFileSync(readme, 'utf8').split(/\r?\n/);
        } catch {
            continue;
        }

        const filled = lines.map((l) => l.trim()).filter(Boolean);
        for (let i = 1; i < filled.length; i++) {
            const line = filled[i];
            if (/^[=~^*#-]{3,}$/.test(line)) continue; // title underline
            if (line.startsWith('#')) continue; // markdown heading
            return line;
        }
    }
    return '';
}

/**
 * Functions that come before the rest, in this order, wherever the list is
 * printed: `gift help`, the `gift run` menu, `gift config`. Everything else
 * follows alphabetically. A name in here that no longer names a folder is
 * simply not found, and costs nothing.
 */
const FIRST = ['repo-master'];

/** All function folders in functions/, the featured ones first and the rest by name. */
function list() {
    let entries;
    try {
        entries = fs.readdirSync(FUNCTIONS_DIR, { withFileTypes: true });
    } catch {
        return []; // no functions/ folder at all
    }

    const found = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;

        const dir = path.join(FUNCTIONS_DIR, entry.name);
        const script = findEntry(dir, entry.name);
        if (!script) continue;

        found.push({
            name: entry.name,
            dir,
            entry: script,
            description: readDescription(dir),
        });
    }
    // Unlisted names sort after every listed one, and against each other by name.
    const rank = (name) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
    return found.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/** The folder in a project that holds its own scripts for `gift run`. */
const LOCAL_DIR = '.gift';

/**
 * Script extensions `gift run` picks up from a project's .gift folder, the
 * platform's own shell first: with both build.bat and build.sh there, Windows
 * runs the one and everywhere else the other. A .sh alone still runs on
 * Windows, through the bash on PATH (Git Bash, WSL).
 */
const LOCAL_EXTENSIONS = process.platform === 'win32' ? ['.bat', '.cmd', '.js', '.sh'] : ['.sh', '.js'];

/**
 * The scripts in one .gift folder, one per name, by name. `show` turns a
 * script's path into the one printed after its name in the menu, and `cwd` is
 * the folder the script runs in when that is not the user's own.
 */
function scripts(dir, show, cwd) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return []; // no .gift folder here
    }

    const byName = new Map();
    for (const entry of entries) {
        if (!entry.isFile() || entry.name.startsWith('.')) continue;

        const ext = path.extname(entry.name);
        const rank = LOCAL_EXTENSIONS.indexOf(ext);
        if (rank === -1) continue;

        const name = path.basename(entry.name, ext);
        const held = byName.get(name);
        if (held && held.rank <= rank) continue;

        const file = path.join(dir, entry.name);
        const fn = { name, dir, entry: file, description: '', path: show(file) };
        if (cwd) fn.cwd = cwd;
        byName.set(name, { rank, fn });
    }
    return [...byName.values()].map((held) => held.fn).sort((a, b) => a.name.localeCompare(b.name));
}

/** The scripts in `<base>/.gift`, one per name, by name. */
function local(base = process.cwd()) {
    return scripts(path.join(base, LOCAL_DIR), (file) => path.relative(base, file));
}

/** How far below the current folder `gift run` looks for more .gift folders. */
const NESTED_DEPTH = 2;

/** Folders never worth looking inside for a project's .gift. */
const SKIPPED_DIRS = new Set(['node_modules']);

/**
 * The scripts in the .gift folders up to two levels below `<base>` —
 * `<base>/app/.gift` and `<base>/work/app/.gift` — the nearer folders first and
 * each level by path. Standing above a set of projects, their scripts are all
 * on offer. Each one runs in its own project folder, the one holding its .gift,
 * as it would when run from there. Hidden folders and node_modules are not
 * looked into.
 */
function nested(base = process.cwd()) {
    const found = [];
    let level = [base];
    for (let depth = 1; depth <= NESTED_DEPTH; depth++) {
        const next = [];
        for (const parent of level) {
            let entries;
            try {
                entries = fs.readdirSync(parent, { withFileTypes: true });
            } catch {
                continue; // unreadable, or gone since it was listed
            }
            for (const entry of entries) {
                if (!entry.isDirectory() || entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name)) continue;
                next.push(path.join(parent, entry.name));
            }
        }
        next.sort((a, b) => a.localeCompare(b));

        for (const project of next) {
            const dir = path.join(project, LOCAL_DIR);
            const here = scripts(dir, (file) => path.relative(base, file), project);
            // gift's own install folder holds setup.sh and the like, not scripts of the user's.
            if (here.length > 0 && !sameDir(dir, ROOT)) found.push(...here);
        }
        level = next;
    }
    return found;
}

/** Two paths that name the same folder, symlinks resolved. */
function sameDir(a, b) {
    try {
        return fs.realpathSync(a) === fs.realpathSync(b);
    } catch {
        return path.resolve(a) === path.resolve(b);
    }
}

/**
 * The scripts in `~/.gift`, available from every folder. Nothing when the
 * current folder is home itself (they are already the local ones), and nothing
 * when ~/.gift is where gift is installed: that folder holds gift's own
 * setup.sh, start.sh and the like, not scripts of the user's.
 */
function home(cwd = process.cwd()) {
    const base = os.homedir();
    if (sameDir(base, cwd)) return [];
    if (sameDir(path.join(base, LOCAL_DIR), ROOT)) return [];
    return scripts(path.join(base, LOCAL_DIR), (file) => path.join('~', path.relative(base, file)));
}

/**
 * What `gift run` offers: the current folder's .gift scripts first, then those
 * in the .gift folders up to two levels below it, then those in ~/.gift, then
 * the function folders. An earlier one shadows a later one of the same name —
 * except that the scripts found below the current folder do not shadow each
 * other: two projects may each have a `build`, and both are offered, told
 * apart by their paths.
 */
function runnable(cwd = process.cwd()) {
    const found = [];
    const taken = new Set();
    const entries = new Set();
    const add = (fn) => {
        found.push(fn);
        entries.add(fn.entry);
    };

    for (const fn of local(cwd)) {
        add(fn);
        taken.add(fn.name);
    }

    const below = nested(cwd).filter((fn) => !taken.has(fn.name));
    for (const fn of below) add(fn);
    for (const fn of below) taken.add(fn.name);

    for (const fn of [...home(cwd), ...list()]) {
        // Standing above home, ~/.gift has already been found on the way down.
        if (taken.has(fn.name) || entries.has(fn.entry)) continue;
        taken.add(fn.name);
        add(fn);
    }
    return found;
}

module.exports = { ROOT, list, local, nested, home, runnable, entryCandidates, findEntry };
