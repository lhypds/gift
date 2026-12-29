
Getting started
===============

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
that folder on PATH if it is not there yet. gift's own shell scripts each come with a
`.bat` beside the `.sh` and Windows runs that one, so they need no `bash`; a
hook's `run` command and a `.sh` of your own in `.gift/` still do, and Git for
Windows provides it. `uninstall.bat` removes the command again.

Update  
Run the same one-liner again. `config.json`, `hooks.json` and the logs are
carried across, so the webhook secret and the hooks survive the upgrade. Hooks
written before triggers existed are read as GitHub triggers and need no editing.

`gift update` is the checkout equivalent — it is a `git pull --ff-only` in the
folder gift is installed from, so it has nothing to pull in a release install.

Uninstall  
`~/.gift/uninstall.sh` removes the `gift` command; delete `~/.gift` to remove
the rest. From a checkout it is `./uninstall.sh`.  
