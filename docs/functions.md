
Functions
=========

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
the menu. The entry script is a `.js`, or a shell script — and a built-in shell
function always comes as a pair, `pull-repos.sh` and `pull-repos.bat`: Windows
runs the `.bat` and everywhere else the `.sh`, so each has to be kept doing what
the other does. The same goes for the scripts behind `gift serve`, `restart`
and `stop` — `start.sh`, `restart.sh`, `stop.sh` and a `.bat` of each. Each has its own README with the full parameters and examples, and its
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
`repo_root`. See [functions/repo-master/README.txt](../functions/repo-master/README.txt).

clean-old-branches — `gift clean-old-branches [--remote=NAME] [-y] [-n]`  
Deletes every local branch in the repository you are in that the remote does not
have: the ones deleted on GitHub once their pull request was merged, and the ones
never pushed. The remote is asked directly, so nothing needs fetching first. A
branch tracking one of another name that is still there is kept, and so is one
checked out here or in another worktree. It lists them and asks before deleting
anything; `-y` deletes without asking, `-n` only lists, and `--remote` names a
remote other than `origin`. Each deleted branch is printed with its last commit,
so `git branch <name> <commit>` brings one back. See [functions/clean-old-branches/README.txt](../functions/clean-old-branches/README.txt).

clone-repos — `gift clone-repos [--out=DIR] [organization]`  
Clones every repository an organization has into one folder: the public ones,
the private ones the token can see, the forks and the archived ones, each in a
folder of its own. Without the name it asks for one, and takes the URL of the
organization's page as an answer. A repository already there is left alone, so
running it again clones what is new — `--pull` updates those instead. `--ssh`
clones over SSH rather than with the token, `--no-archived` and `--no-forks`
narrow what is taken, `--depth` clones shallow, `-j` says how many at a time,
and `-n` lists what would be cloned without cloning it. A name that is nobody's
organization is tried as a user account. See [functions/clone-repos/README.txt](../functions/clone-repos/README.txt).

fetch-repo-files — `gift fetch-repo-files [--file] [--branch=NAME] <url>`  
Copies a folder, or a single file, out of a GitHub repository into the current
directory — nothing is cloned, and no `.git` is left behind. The URL is the one
the browser shows: the repository, a `/tree/` folder, a `/blob/` file, a raw
link, or the path written straight after the repository name. `--file` (`-f`)
says the URL names one file rather than a folder, `--branch` (`-b`) reads a
branch, tag or commit other than the default one, `--out` puts it somewhere
other than here, and `--force` writes over what is already there. A private
repository wants a token — configured, in the environment, or a signed-in `gh`.
See [functions/fetch-repo-files/README.txt](../functions/fetch-repo-files/README.txt).

nosleep — `gift nosleep [start [DURATION] | stop | status]`  
Keeps the computer awake in the background — until stopped, or for a while
(`90`, `45m`, `2h`, `1h30m`). Without a command it shows the status and a menu.
The hold is a detached process of the system's own — `caffeinate` on macOS, a
hidden PowerShell calling `SetThreadExecutionState` on Windows, `systemd-inhibit`
on Linux — so it outlasts the terminal, and `stop` and `status` work from any
other. See [functions/nosleep/README.txt](../functions/nosleep/README.txt).

pull-repos — `gift pull-repos [--dir=PATH]`  
Finds every git repository under one directory and runs
`git pull --recurse-submodules --autostash` in each. The directory is the current one
unless `--dir` or the configured `repo_root` names another, and `-n` shows the
commands without running them. See [functions/pull-repos/README.txt](../functions/pull-repos/README.txt).

weekly-prs — `gift weekly-prs [--repos=owner/repo1,owner/repo2] [--author=login]`  
Lists GitHub pull requests for a chosen week, grouped by date. Weeks run Monday
to Sunday; `--weeks=N` counts back from this one and skips the prompt, and `-v`
adds each PR's number, state and URL. Configure `repos` and `author` once and
the common case needs no flags. See [functions/weekly-prs/README.txt](../functions/weekly-prs/README.txt).
