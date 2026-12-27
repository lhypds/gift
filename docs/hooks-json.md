
hooks.json
==========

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
[hooks.example.json](../hooks.example.json) for one of each type.
