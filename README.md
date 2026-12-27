
gift
====

`gift` is a hooks server and a set of Git and GitHub tools.

A hook is two halves: a **trigger** that says what has to happen, and a
**command** to run when it does. The trigger can be a GitHub webhook delivery,
the clipboard changing, a website coming back different, or a file being
written. The command is read by bash, so it can be a script's path on its own,
an interpreter and a file, or several commands joined with `&&`.


Docs
----

- [Getting started](docs/getting-started.md) — install, update and uninstall
- [Hooks server](docs/hooks-server.md) — start and stop it, hooks, logs, the
  dashboard, notifications, the iPhone app, tracking and the monitor
- [Triggers](docs/triggers.md) — github, clipboard, website and file
- [hooks.json](docs/hooks-json.md) — the file the hooks are kept in
- [Functions](docs/functions.md) — `gift run`, your own scripts, and the
  built-in Git and GitHub tools
- [Configuration](docs/configuration.md) — `config.json`
