
Hooks server
============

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
