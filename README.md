
gift
====

`gift` is a hooks server and a set of Git and GitHub tools.

A hook is two halves: a **trigger** that says what has to happen, and a
**command** to run when it does. The trigger can be a GitHub webhook delivery,
the clipboard changing, a website coming back different, or a file being
written. The command is read by bash, so it can be a script's path on its own,
an interpreter and a file, or several commands joined with `&&`.


Getting started
---------------

Install  
```
curl -fsSL https://raw.githubusercontent.com/lhypds/gift/master/get.sh | bash
```

That takes the latest release, unpacks it into `~/.gift`, and runs the setup and
install steps from there — so it asks for the public webhook URL and puts the
`gift` command on your PATH. Set `GIFT_INSTALL_DIR` to install somewhere else,
or `GIFT_INSTALL_VERSION=v0.0.1` to pin a release rather than take the newest.

From a checkout instead  
```
./setup.sh
./install.sh
```
Setup requires Node.js 18.12 or newer and pnpm; the project pins pnpm 10.

On Windows, from cmd or PowerShell in the checkout  
```
setup.bat
install.bat
```
That installs `%USERPROFILE%\.local\bin\gift.cmd`; install.bat says how to put
that folder on PATH if it is not there yet. The `.sh` functions need `bash`,
which Git for Windows provides. `uninstall.bat` removes the command again.

Update  
Run the same one-liner again. `config.json`, `hooks.json` and the logs are
carried across, so the webhook secret and the hooks survive the upgrade. Hooks
written before triggers existed are read as GitHub triggers and need no editing.

`gift update` is the checkout equivalent — it is a `git pull --ff-only` in the
folder gift is installed from, so it has nothing to pull in a release install.

Uninstall  
`~/.gift/uninstall.sh` removes the `gift` command; delete `~/.gift` to remove
the rest. From a checkout it is `./uninstall.sh`.  


Hooks server
------------

Start  
`gift serve` starts the hooks server. It pulls the latest code and rebuilds the
dashboard first.

Restart  
`gift restart` restarts the hooks server. Like `gift serve`, it pulls the latest
code and rebuilds the dashboard first.

Stop  
`gift stop`  

Status  
`gift status` says whether the server is running, and what it is watching.  

Hooks  
`gift list` shows the configured hooks.  
`gift create` adds one.  
`gift delete` removes one, along with its folder under `logs/hooks` — the errors
it recorded, the requests it made and the last response it saved go with it.
For a GitHub hook it also offers to delete the repository's webhook with `gh`,
unless another hook still receives its deliveries.  
`gift triggers` lists the trigger types.  
Hook names are labels and may be reused; delete same-named hooks by their list
position, and a folder two of them share is kept until the last one is deleted.
When a hook's command starts with a file that is not executable, `gift create`
warns and offers to add execute permission before saving the hook.

One process watches everything. Whichever trigger notices something, the same
things follow: one run at a time per hook with a burst coalesced into a single
follow-up, a command and arguments that come from `hooks.json` and never from
what was observed, and the output captured into `hooks.log` and the dashboard.

The server restarts automatically after `gift create` or `gift delete`.

Log  
`gift log` prints the last 10 lines of the server log — `gift log 20` more —
and then keeps watching, printing each line as the server writes it. Ctrl-C
stops. `gift log --no-follow` prints the lines and exits.  

`hooks.log` is the activity log `gift log` reads, and `server.log` is one line
per HTTP request. Alongside them the error lines are kept on their own, so "did
anything go wrong" is answered by a file's length rather than by reading a
megabyte of ordinary activity — filed by what the error is about:

    logs/hooks/<hook name>/error.log   what went wrong for one hook, beside the
                                       responses it saved
    logs/hooks/error.log               what went wrong for the server itself

A hook that has never failed has no file at all, which is what makes one showing
up worth noticing. Everything in either is also in `hooks.log`, in sequence with
whatever led up to it.

Beside a hook's errors, one more file records what it has been doing:

    logs/hooks/<hook name>/hook.log    one line per request the hook made

Each line is the time it asked, whether the script ran — `fired`, `quiet` or
`failed`, in a column of its own — and why:

    2026-08-30T14:47:06.704Z  quiet   the page has not changed  url=… status=200 ms=138
    2026-08-30T14:48:06.912Z  fired   the page came back different  url=… status=200 ms=142
    2026-08-30T14:49:07.031Z  failed  poll failed: connect ECONNREFUSED  url=…

This is the file for the hook that fires twice a month. `error.log` stays empty
while it is working and `hooks.log` says nothing between the firings, so "is it
still asking, and is the answer simply the same as yesterday's" had nowhere to be
read. Its lines are deliberately not copied into `hooks.log`: a poll that changed
nothing is exactly what the activity log leaves out.

A hook's folder is removed by `gift delete`, after the restart that stops the
hook writing to it — so what is left in `logs/hooks` is the hooks that are still
configured, and `logs/hooks/error.log`, which belongs to the server.

The split is not tidiness. A per-hook folder is chosen by hook name, and hook
names come out of `hooks.json` — so the failure most in need of recording, a
`hooks.json` the server refuses, has no name to file under. That is why the
server-level file exists and is opened before the config is read: a server that
will not start is no longer a server that says nothing.

If `gift status` reports *not answering, though PM2 says the process is online*,
that is a server dying at startup and being restarted; `logs/hooks/error.log`
says why. `gift status` also lists any error log that has something in it.  

Dashboard  
`http://127.0.0.1:3999` lists what has happened in the last 24 hours, whichever
trigger noticed it, and what each hook printed.

To keep it to yourself, set `password` in `config.json` (`gift config`) and restart
the server:

    "password": "something only you know"

The dashboard then asks for the password before it shows anything, and a lock
button appears at its top right; pressing it once you are in locks this browser
again. Leave `password` empty and the dashboard is open to everyone who can
reach it. The lock covers the dashboard and everything under `/api`; `/health`,
`POST /track`, `POST /notify` and the GitHub webhook endpoint stay open to
their callers.

Notifications  
`POST /notify` puts a notification at the top of the dashboard's Notifications
list. The body is JSON with a `title`, and optionally a longer `message` and
the `app` that is sending it:

    curl -X POST http://127.0.0.1:3999/notify \
         -H 'content-type: application/json' \
         -d '{"title": "Backup finished", "message": "42 files", "app": "backup"}'

The answer is `204` with nothing in it, `400` saying what is wrong with the
body, or `413` for one over 16 KB. A notification that has just arrived is
shown in yellow, like a new event. The last 200 are kept, for 7 days, in
`notifications.json`, so a restart does not empty the list; `GET /api/status`
returns them as `notifications`.

Each one has a × at its top right that takes it off the list —
`DELETE /api/notifications/<id>`. While the list is empty the dashboard shows
a `curl` command for this server instead, with a button that copies it.

iPhone app  
`ios/` is the dashboard as an iPhone app: the same two lists, the monitor and
hooks.json, the lock — and each notification on the phone's lock screen as it
is sent. That last part goes through Apple's push service, which wants a key
made once at developer.apple.com and named in `config.json`:

    "apns_key_file": "~/.gift/AuthKey_ABC123DEFG.p8",
    "apns_key_id":   "ABC123DEFG",
    "apns_team_id":  "1A2B3C4D5E"

The app registers its device token with `POST /api/devices`; the tokens are
kept in `devices.json`, and `GET /api/status` says whether the server pushes
at all as `push`. Without the key nothing is sent and nothing else changes.
`ios/README.md` has the steps, and how to build the app.

Tracking  
`POST /track` is where an app reports what happened in it. The body is JSON
with the app's name, what was done, and whatever detail is worth keeping —
`info` may be left out:

    curl -X POST http://127.0.0.1:3999/track \
         -H 'content-type: application/json' \
         -d '{"app": "lo", "action": "open", "info": {"page": "/"}}'

A browser can send the same with `navigator.sendBeacon('/track', body)`; the
endpoint answers any origin and reads a `text/plain` body as JSON, which is how
a beacon arrives. The answer is `204` with nothing in it, `400` saying which
field is missing, or `413` for a body over 16 KB.

Nothing matches it and nothing runs. Each event is one line in one file per
day, named for the server's local date:

    logs/track/2026-12-06.jsonl
    {"at":"2026-12-06T03:21:08.114Z","app":"lo","action":"open","info":{"page":"/"},"from":"::1"}

`at` is the moment it arrived, in UTC like every other timestamp here; `from` is
the address it came from. Behind a reverse proxy on the same machine that is
the visitor's address as the proxy reports it (`X-Real-IP`, or the last entry
of `X-Forwarded-For`), not the proxy's own `127.0.0.1`. The files are plain JSON Lines, so a day is a file
and a month is a glob — whatever counts them later decides what to count.

Monitor  
The dashboard's Monitor button is the first thing that counts them. On the left
are the apps, busiest first, each with how many events it reported in the last
30 days and when the last one arrived; `GET /api/track` returns the same as
JSON.

Selecting an app shows it on the right: its events today, in the last 7 days
and in the last 30, and a button for each action with its count. Pressing
`open` shows which pages were opened and how often, `translate` which
languages — every field of `info` counted by its value, with `host` and `path`
read together as `page`, and the newest events underneath as they were sent.
That is
`GET /api/track/events?app=lo&action=open`.

Each of those events shows the IP address it came from, and the last button,
`ip source`, adds them up for the whole app: every address with how many
events it sent, when the last one arrived, and how many of each action —
`GET /api/track/sources?app=lo`.

To count visitors and not yourself, name your own address in the
`track_ignore` setting (`gift config`, or `GIFT_TRACK_IGNORE`) — several are
separated by commas. Events from those addresses are still recorded; the
Monitor leaves them out, and counts them again as soon as the address is taken
back out of the setting — `config.json` is read each time, no restart needed.
(`GIFT_TRACK_IGNORE` in the environment is read once, when the server starts.)

The Monitor can add to that setting itself: pointing at an address shows a ×
beside it, and pressing it ignores that address from then on —
`POST /api/track/ignore` with `{"ip": "203.0.113.7"}`, which also writes the
setting. Taking an address back out is done in the setting.


Triggers
--------

`gift create` asks which of these the hook should be first; every question after
that follows from the answer. `gift help <trigger>` gives the full `hooks.json`
fields and the variables the script is handed.

**github** — an API endpoint that accepts webhook deliveries from GitHub.  
Asks for the repository (`owner/repo`, or `*` for any) and the branches to watch
(comma separated, `*` for any, `main, master` by default). Every delivery has its
signature checked against the shared secret before anything else happens; a push
to a branch outside the list is answered with `No match` and runs nothing.

For a specific repository it also asks whether to create the GitHub webhook with
`gh`, before anything is written. Set `webhook_url` in `config.json` to the
complete public delivery URL, including `/hooks/github`; otherwise it asks for
the URL too. Once the hook is saved, gift asks GitHub to confirm the webhook is
really there, so a hook that GitHub never calls is reported rather than assumed
to work. Answering yes needs `gh` installed and signed in (`gh auth login`, with
an account that may write the repository's webhooks) and the secret set; if
either is missing `gift create` says which and stops without writing anything.
Answer `n` to add the local hook alone and create the webhook under the
repository's Settings > Webhooks with the same secret.

**clipboard** — run a command when what is on the clipboard changes.  
Asks whether every change fires, or only one matching some text (`contains`,
`exact` or `regex`), and how often to read. What was copied reaches the script as
`GIFT_CLIPBOARD`, and whole in the file `GIFT_CLIPBOARD_FILE`; a regex's capture
groups arrive as `GIFT_MATCH_1`, `GIFT_MATCH_2`. Needs `pbpaste`, `wl-paste`,
`xclip` or `xsel` — a machine with none says so at startup.

**website** — poll a URL and run a command when the page changes or matches.  
Asks for the URL, whether to fire on `change` (the page came back different),
`match` (it says something in particular) or `always`, and how often to poll. The
name it offers is the site — `hook-hub.example.com` for
`https://hub.example.com/api/v1/status`, and type over it for anything else. A
poll that fails is logged and fires nothing: a hook cannot tell "the site is
down" from "this machine's network is down". It also asks whether the request
uses credentials. Answering yes to "Use credentials?" adds a `hooks.json`
template for localStorage, sessionStorage, cookies and headers; fill it manually
and restart gift. A credential that expires — an access token pasted out of a
browser usually lives ten minutes — takes a `credentials.refresh` block saying
which statuses mean "expired", what request asks for a new one, and where in the
answer the new values are; gift then renews it, retries the poll, and writes the
rotated token back to `hooks.json`, so the hook keeps working without anyone
pasting another. See `triggers/website/README.txt`. Every website hook keeps its
latest response body under `logs/hooks/<hook name>/` by default; set
`saveLastResponse` to false to opt out.

**file** — run a command when a file or folder changes.  
Asks for the path, a pattern (`*.yml`, `**/*.js`), whether to watch subfolders,
and which of `add`, `change`, `delete` count. One run per settled batch, not one
per file — a checkout that rewrote four hundred files is one thing that happened,
and the whole list is handed over in `GIFT_FILES_FILE`.

What was already there when the server started is never a change: not the
clipboard's contents, not the files on disk, and a website's first poll has
nothing to compare against. Restarting the server does not re-fire every hook.

Adding a fifth trigger is dropping a folder into `triggers/` with an `index.js`
that exports the contract documented at the top of
[triggers/index.js](triggers/index.js). It gains a `gift create` menu entry, a
section in `config.json` and a place in `gift list` with nothing else edited.


hooks.json
----------

```json
{
  "log": "hooks.log",
  "hooks": [
    {
      "name": "restart-on-push",
      "trigger": {
        "type": "github",
        "repo": "me/app",
        "events": ["push"],
        "branches": ["main"]
      },
      "run": "/opt/myapp/restart.sh",
      "args": [],
      "cwd": "/opt/myapp",
      "detach": false,
      "enabled": true
    },
    {
      "name": "reload-config",
      "trigger": {
        "type": "file",
        "path": "/opt/myapp/conf",
        "pattern": "*.yml",
        "events": ["add", "change"]
      },
      "run": "git -C /opt/myapp pull && bash /opt/myapp/reload.sh",
      "cwd": "/opt/myapp"
    }
  ]
}
```

`run` is a command line, handed to bash as written and run in `cwd` — what would
happen if it were typed at a prompt there. A script's path on its own still
works, and so do `bash deploy.sh`, `node tools/notify.js`, `npm run deploy` and
`cd elsewhere && ./deploy.sh`. A path with a space in it needs quoting, exactly
as it would at a prompt — `"/opt/my app/deploy.sh"` — and `gift list` says so
when it finds one that has not been. `args` are handed to the command as
positional parameters rather than pasted into its text, so an argument with a
space in it stays one argument.

`cwd` is an absolute directory and is not guessed, because a relative path would
depend on where the server happened to be started from. It defaults to the folder
of the script the command runs — the first absolute path in `run` that is not the
program itself, or the program's own folder when that is the only path there. A
command that names no absolute path, like `npm run deploy`, has to say where it
runs. `enabled` is on unless it says `false`. Everything inside `trigger` belongs
to the trigger type; see `gift help <type>`.

Nothing a trigger observed is ever pasted into the command: what was copied, what
changed and what was delivered reach it as `GIFT_*` environment variables and as
files it is handed the path to. A clipboard holding `; rm -rf /` is a string like
any other, since bash does not re-read what a variable expanded to as syntax.

`hooks.json` is git-ignored and written with `0600` permissions because website
hooks may contain plaintext cookies, storage values and request headers. The
dashboard redacts each `credentials` object; edit the file itself to change one.

A hook written before triggers existed — with `repo`, `events` and `branches` at
the top level and no `trigger` — is read as a GitHub trigger, so an older
`hooks.json` keeps working as it is. See
[hooks.example.json](hooks.example.json) for one of each type.


Functions
---------

List functions with `gift help`.  
Run `gift run` and choose a function — `>` marks the one the keys are on,
up/down or j/k move it, and enter runs it — or invoke one directly with
`gift <function-name>`.

`gift run repo` skips the menu: the first word after `run` is the answer to it,
a name or enough of one. Anything after that word, and any flag, is passed on to
the function itself — `gift run repo --once`.  

`gift run` also picks up the scripts in a `.gift/` folder in the current
directory and lists them first, named after the file: `.gift/build.sh` (or
`.gift/build.bat` on Windows, or `.gift/build.js` anywhere) is `gift run build`,
or just `gift build`. On Windows a `.sh` is picked up too and run with `bash`,
though a `.bat`, `.cmd` or `.js` of the same name comes first. Scripts in `~/.gift` work the same way from any folder
and are listed after the project's. A project script shadows a `~/.gift` script
of the same name, and either shadows a function of the same name; a
built-in such as `list` or `run` still wins over a script of that name with
plain `gift`, so reach that script with `gift run list`.

The `.gift/` folders up to two levels below the current directory are searched
too — `app/.gift/build.sh` and `work/app/.gift/build.sh` — so the scripts of
every project are on offer from the folder that holds them. They are listed
after the current folder's own, and each runs in its own project folder (the
one holding its `.gift/`). Hidden folders and `node_modules` are not searched.

Every script is listed with its path in brackets after the name; gift's own
functions are listed by name alone. Two projects may each have a `build`: both
are listed, and `gift build` brings up a menu of the two.

When the name or prefix you type matches more than one entry — `gift b` with
both `.gift/build.sh` and `.gift/bump.sh` — a menu of just those comes up to
choose from. Built-in commands (`delete`, `serve`, `list` …) are never
abbreviated: they run only when typed in full, so `gift de` does not run
`gift delete`.

```
> build (.gift/build.sh)
  build (app/.gift/build.sh)
  deploy (work/app/.gift/deploy.sh)
  notes (~/.gift/notes.sh)
  repo-master
  ...
```


A function is a folder under `functions/` holding an entry script, so the ones
below are what is there rather than a fixed list — drop a folder in and it is on
the menu. Each has its own README with the full parameters and examples, and its
settings live under `functions.<name>` in `config.json`.

repo-master — `gift repo-master [DIR]`  
Watches every git repository under one folder in a live table: the branch each
one is on, whether the working tree has changes, and how many lines that is.
Nested checkouts and submodules are found too. A row with something uncommitted in
it wears an orange bar, and one that has committed and not pushed wears a dark grey
one; enter opens the menu of what may be done to the ones picked — open
in an editor or an agent, read the diff, commit the lot and push it, fetch, pull,
push, switch or make a branch, merge, rebase, branch a worktree, stash, restore
a stash or discard, delete a folder outright — and `/` finds a repository in a folder too
full to read. A `.gitignore` in the watched folder keeps the folders that are
nobody's work — an archive, a scratch folder — out of the table altogether. The
folder is asked for on the first run and remembered as
`repo_root`. See [functions/repo-master/README.txt](functions/repo-master/README.txt).

clean-old-branches — `gift clean-old-branches [--remote=NAME] [-y] [-n]`  
Deletes every local branch in the repository you are in that the remote does not
have: the ones deleted on GitHub once their pull request was merged, and the ones
never pushed. The remote is asked directly, so nothing needs fetching first. A
branch tracking one of another name that is still there is kept, and so is one
checked out here or in another worktree. It lists them and asks before deleting
anything; `-y` deletes without asking, `-n` only lists, and `--remote` names a
remote other than `origin`. Each deleted branch is printed with its last commit,
so `git branch <name> <commit>` brings one back. See [functions/clean-old-branches/README.txt](functions/clean-old-branches/README.txt).

clone-repos — `gift clone-repos [--out=DIR] [organization]`  
Clones every repository an organization has into one folder: the public ones,
the private ones the token can see, the forks and the archived ones, each in a
folder of its own. Without the name it asks for one, and takes the URL of the
organization's page as an answer. A repository already there is left alone, so
running it again clones what is new — `--pull` updates those instead. `--ssh`
clones over SSH rather than with the token, `--no-archived` and `--no-forks`
narrow what is taken, `--depth` clones shallow, `-j` says how many at a time,
and `-n` lists what would be cloned without cloning it. A name that is nobody's
organization is tried as a user account. See [functions/clone-repos/README.txt](functions/clone-repos/README.txt).

fetch-repo-files — `gift fetch-repo-files [--file] [--branch=NAME] <url>`  
Copies a folder, or a single file, out of a GitHub repository into the current
directory — nothing is cloned, and no `.git` is left behind. The URL is the one
the browser shows: the repository, a `/tree/` folder, a `/blob/` file, a raw
link, or the path written straight after the repository name. `--file` (`-f`)
says the URL names one file rather than a folder, `--branch` (`-b`) reads a
branch, tag or commit other than the default one, `--out` puts it somewhere
other than here, and `--force` writes over what is already there. A private
repository wants a token — configured, in the environment, or a signed-in `gh`.
See [functions/fetch-repo-files/README.txt](functions/fetch-repo-files/README.txt).

nosleep — `gift nosleep [start [DURATION] | stop | status]`  
Keeps the computer awake in the background — until stopped, or for a while
(`90`, `45m`, `2h`, `1h30m`). Without a command it shows the status and a menu.
The hold is a detached process of the system's own — `caffeinate` on macOS, a
hidden PowerShell calling `SetThreadExecutionState` on Windows, `systemd-inhibit`
on Linux — so it outlasts the terminal, and `stop` and `status` work from any
other. See [functions/nosleep/README.txt](functions/nosleep/README.txt).

pull-repos — `gift pull-repos [--dir=PATH]`  
Finds every git repository under one directory and runs
`git pull --recurse-submodules --autostash` in each. The directory is the current one
unless `--dir` or the configured `repo_root` names another, and `-n` shows the
commands without running them. See [functions/pull-repos/README.txt](functions/pull-repos/README.txt).

weekly-prs — `gift weekly-prs [--repos=owner/repo1,owner/repo2] [--author=login]`  
Lists GitHub pull requests for a chosen week, grouped by date. Weeks run Monday
to Sunday; `--weeks=N` counts back from this one and skips the prompt, and `-v`
adds each PR's number, state and URL. Configure `repos` and `author` once and
the common case needs no flags. See [functions/weekly-prs/README.txt](functions/weekly-prs/README.txt).


Configuration
-------------

Everything is in one file, `config.json` in this folder. `gift config` opens it
in `$EDITOR`; `gift config --path` prints where it is.

Three kinds of section, and which one a setting belongs in follows from who
reads it: the server's address and PM2 name are gift's own, the webhook secret is
the GitHub trigger's, a repository root is a function's.

```json
{
    "pm2_name": "gift",
    "port": 3999,
    "triggers": {
        "github": { "github_webhook_secret": "…", "webhook_url": "…" },
        "website": { "interval": 60000 }
    },
    "functions": {
        "repo-master": { "repo_root": "/Users/me/projects" },
        "weekly-prs": { "repos": "owner/repo1,owner/repo2", "author": "octocat" }
    }
}
```

The file is created on first use with the settings worth looking at, at their
defaults, so opening it shows what there is to set rather than a blank page. A
few are left out of it — the command behind each of repo-master's menu entries,
say, where the default suits nearly everybody; they still work when written in
by hand, and each function's README lists them. It is git-ignored and written
0600, because it holds the webhook secret.

Each setting is declared in a `config.schema.json` next to the code that reads
it — the project root for gift, the trigger's or function's own folder otherwise
— which is where its default, its description and the environment variable it is
handed to scripts as all come from.

A `config.json` written before triggers existed has `github_webhook_secret`,
`webhook_url` and `serve_path` at the top level. They are read from there as
though they had always been under `triggers.github`, and move there the next time
anything saves the file. Nothing has to be edited by hand.

A value already in the environment always wins, so `GIFT_REPOS=... gift
weekly-prs` still overrides what is configured for one run.  
