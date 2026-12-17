nosleep
=======


Keep the computer awake in the background, until stopped or for a while.


Files
-----

| File                 | Description                                                                |
|----------------------|----------------------------------------------------------------------------|
| `main.js`            | Core logic script — run through `gift nosleep`, or directly with node      |
| `config.schema.json` | The settings this function has (none yet)                                  |


Usage
-----

```bash
gift nosleep [start [DURATION] | stop | status]
```

Without a command it shows whether it is running and opens a menu: start
(until stopped, 30m, 1h, 2h, 4h, 8h or a duration you type), stop, or status.

The hold runs as a detached process of the system's own, so it outlasts the
terminal it was started from, and `stop` and `status` work from any terminal:

| System  | What holds it awake                                                        |
|---------|----------------------------------------------------------------------------|
| macOS   | `caffeinate -dimsu` — no display, idle, disk or system sleep               |
| Windows | a hidden PowerShell calling `SetThreadExecutionState` (system and display) |
| Linux   | `systemd-inhibit --what=idle:sleep`                                        |

Its PID is kept in `~/.gift/nosleep.pid`. Stopping kills it, and the system lets
go of the hold as soon as it is gone; a timed hold simply ends by itself.


Parameters
----------

| Parameter          | Description                                                     |
|--------------------|-----------------------------------------------------------------|
| `start`            | Stay awake until stopped                                        |
| `start DURATION`   | Stay awake for a while: `90` (seconds), `90s`, `45m`, `2h`, `1h30m` |
| `stop`             | Let the computer sleep normally again                           |
| `status`           | Say whether it is running, and for how much longer              |
| `-h`, `--help`     | Show the help message and exit                                  |


Examples
--------

```bash
# Pick from the menu
gift nosleep

# Stay awake until told otherwise, then stop
gift nosleep start
gift nosleep stop

# Stay awake through a two-hour build
gift nosleep start 2h
```


Requirements
------------

- macOS: `caffeinate` (part of the system)
- Windows: Windows PowerShell (part of the system)
- Linux: `systemd-inhibit` (part of systemd)

Closing a laptop lid still sleeps it on most systems: these holds keep an idle
machine awake, they do not override the lid.
