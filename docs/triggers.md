
Triggers
========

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
[triggers/index.js](../triggers/index.js). It gains a `gift create` menu entry, a
section in `config.json` and a place in `gift list` with nothing else edited.
