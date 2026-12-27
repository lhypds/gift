
Configuration
=============

Everything is in one file, `config.json` in the folder gift is
installed in. `gift config` opens it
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
