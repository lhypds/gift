weekly-prs
==========


List GitHub Pull Requests by a chosen week, grouped by date.


Files
-----

| File                 | Description                                                                     |
|----------------------|---------------------------------------------------------------------------------|
| `weekly-prs.sh`      | Core logic script — run through `gift weekly-prs`, or from the terminal        |
| `weekly-prs.bat`     | The same for Windows, where `gift weekly-prs` runs it instead — no bash or jq  |
| `config.schema.json` | The settings this function has, and their defaults — see `functions.weekly-prs` in config.json |


Usage
-----

```bash
gift weekly-prs [--repos=owner/repo1,owner/repo2] [--author=login] [--weeks=N] [-v]
```

(`gift weekly` is enough of the name, and the script also runs on its own:
`./weekly-prs.sh`.)

Unless `--weeks` is given, the script asks:

```
How many weeks ago? (default: 1, 0 = current week, 1 = last week, 2 = week before last, ...):
```

Weeks run Monday to Sunday.


Parameters
----------

| Parameter                       | Description                                                | Default        |
|---------------------------------|------------------------------------------------------------|----------------|
| `--repos=owner/repo1,owner/repo2` | Comma-separated repositories to query                    | `$GIFT_REPOS`  |
| `--author=login`                | GitHub login whose pull requests are listed                | `$GIFT_AUTHOR` |
| `--weeks=N`                     | How many weeks back (0 = current week); skips the prompt   | asks           |
| `-v`                            | Verbose mode — shows PR number, state, and URL for each PR | off            |
| `-h`, `--help`                  | Show the help message and exit                             |                |

`GIFT_REPOS` and `GIFT_AUTHOR` are how the `repos` and `author` settings reach
this script. Set them once under `functions.weekly-prs` in config.json —
`gift config` opens it — and the common case needs no
flags at all. A value already in the environment wins over the configuration,
and a flag wins over both.


Examples
--------

```bash
# Last week, repositories from config.json
gift weekly-prs

# Current week, custom repositories
gift weekly-prs --repos=myorg/myrepo --weeks=0

# Two weeks ago, someone else's PRs, verbose output
gift weekly-prs --repos=myorg/myrepo --author=octocat --weeks=2 -v
```


Requirements
------------

- [GitHub CLI (`gh`)](https://cli.github.com/) — must be installed and authenticated
- [`jq`](https://stedolan.github.io/jq/) — used for JSON parsing and output formatting
  (not on Windows: `weekly-prs.bat` uses `gh`'s own `--jq`, and PowerShell for the dates)
