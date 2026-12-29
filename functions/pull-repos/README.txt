pull-repos
==========


Recursively find all git repositories under the current directory and run `git pull` in each one.


Files
-----

| File                 | Description                                                                |
|----------------------|-----------------------------------------------------------------------------|
| `pull-repos.sh`      | Core logic script — run through `gift pull`, or directly from the terminal |
| `pull-repos.bat`     | The same for Windows, where `gift pull` runs it instead — no bash needed    |
| `config.schema.json` | The settings this function has, and their defaults — see `functions.pull-repos` in config.json |


Usage
-----

```bash
gift pull-repos [--dir=PATH] [options]
```

(`gift pull` is enough of the name.)

The function searches one directory recursively for `.git` folders and runs
`git pull --recurse-submodules --autostash` in each repository root. That
directory is **your current directory**, unless `--dir` or the configured
`repo_root` names another one — so either `cd` to the folder holding your repos,
or set it once under `functions.pull-repos` in config.json and run the function
from anywhere.


Parameters
----------

| Parameter         | Description                                                            | Default           |
|-------------------|------------------------------------------------------------------------|-------------------|
| `--dir=PATH`      | Folder to search for git repositories                                  | the configured `repo_root`, else the current directory |
| `-n`, `--dry-run` | Show the commands that would be executed without actually running them | off               |
| `-h`, `--help`    | Show the help message and exit                                         |                   |

`repo_root` is set in config.json (`gift config` opens it) and reaches the
script as `GIFT_PULL_DIR`, so a fixed repos folder needs no flag at all. A value
already in the environment wins over the configuration, and a flag wins over
both. A leading `~` is expanded, and a relative path is resolved against the
current directory.


Examples
--------

```bash
# Pull every repo under the current directory
cd ~/code && gift pull-repos

# Pull every repo under a folder chosen on the spot
gift pull-repos --dir=~/work

# Pull every repo under GIFT_PULL_DIR, from wherever you happen to be
gift pull-repos

# Preview what would be pulled without making any changes
gift pull-repos --dry-run
```

The exit status is 2 if any repository failed to pull.


Requirements
------------

- `git` — must be installed and available in PATH
