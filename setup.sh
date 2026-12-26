#!/usr/bin/env bash
# Preparation for ./install.sh: find Node.js >= 18.12 or install it, check the tools the
# functions need, and create config.json and hooks.json.
# Does not install the global `gift` command — run ./install.sh after this.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

MIN_NODE_MAJOR=18
MIN_NODE_MINOR=12

# Sets NODE to NODE_BIN if it is new enough, otherwise to the node on PATH.
find_node() {
    NODE=""
    local cmd
    for cmd in "${NODE_BIN:-}" node; do
        [ -z "$cmd" ] && continue
        command -v "$cmd" >/dev/null 2>&1 || continue
        if "$cmd" -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > $MIN_NODE_MAJOR || (major === $MIN_NODE_MAJOR && minor >= $MIN_NODE_MINOR) ? 0 : 1)" 2>/dev/null; then
            NODE="$cmd"
            return 0
        fi
    done
    return 1
}

# Root already, or through sudo — a system package manager needs one of them.
as_root() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif command -v sudo >/dev/null 2>&1; then
        sudo "$@"
    else
        echo "    cannot run '$*': not root and no sudo" >&2
        return 1
    fi
}

# Installs Node.js with whatever package manager the machine has. Best effort:
# the caller checks again afterwards, since a distribution's own package can
# still be older than the minimum.
install_node() {
    if command -v brew >/dev/null 2>&1; then
        echo "==> Installing Node.js (brew install node)"
        brew install node
    elif command -v apt-get >/dev/null 2>&1; then
        echo "==> Installing Node.js (apt-get install nodejs npm)"
        as_root apt-get update && as_root apt-get install -y nodejs npm
    elif command -v dnf >/dev/null 2>&1; then
        echo "==> Installing Node.js (dnf install nodejs npm)"
        as_root dnf install -y nodejs npm
    elif command -v pacman >/dev/null 2>&1; then
        echo "==> Installing Node.js (pacman -S nodejs npm)"
        as_root pacman -S --needed --noconfirm nodejs npm
    elif command -v apk >/dev/null 2>&1; then
        echo "==> Installing Node.js (apk add nodejs npm)"
        as_root apk add nodejs npm
    else
        echo "    no known package manager to install Node.js with" >&2
        return 1
    fi
}

if ! find_node; then
    echo "==> Node.js >= $MIN_NODE_MAJOR.$MIN_NODE_MINOR not found"
    install_node || true
    hash -r
fi

if [ -z "$NODE" ] && ! find_node; then
    echo "error: need Node.js >= $MIN_NODE_MAJOR.$MIN_NODE_MINOR to run setup, and could not install it." >&2
    if command -v node >/dev/null 2>&1; then
        echo "  found $(node --version 2>/dev/null) at $(command -v node), which is too old" >&2
    fi
    echo "  nvm:           nvm install --lts" >&2
    echo "  or point at one explicitly: NODE_BIN=/path/to/node ./setup.sh" >&2
    exit 1
fi

# Settings live in config.json; utils/config.js is the one reader and writer, so
# this script and the CLI never disagree about what is configured.
config_get() {
    "$NODE" "$ROOT_DIR/utils/config.js" get "$1"
}

# The target a setting belongs to — `gift` for its own, or a trigger type for
# one of theirs. The webhook secret is the GitHub trigger's, not gift's.
config_set() {
    "$NODE" "$ROOT_DIR/utils/config.js" set "$1" "$2" "$3"
}

valid_webhook_url() {
    "$NODE" -e '
        try {
            const url = new URL(process.argv[1]);
            const valid = ["http:", "https:"].includes(url.protocol)
                && url.hostname && !url.username && !url.password && !url.hash;
            process.exit(valid ? 0 : 1);
        } catch {
            process.exit(1);
        }
    ' "$1"
}

echo "==> Using $($NODE --version) ($(command -v "$NODE"))"

# pnpm comes through corepack where Node ships it, otherwise from npm — with
# sudo when the global prefix belongs to root, as it does for a packaged Node.
if ! command -v pnpm >/dev/null 2>&1; then
    echo "==> Installing pnpm"
    if command -v corepack >/dev/null 2>&1 && corepack enable pnpm 2>/dev/null; then
        :
    elif command -v npm >/dev/null 2>&1; then
        npm install -g pnpm 2>/dev/null || as_root npm install -g pnpm || true
    fi
    hash -r
fi
if ! command -v pnpm >/dev/null 2>&1; then
    echo "error: pnpm is required and could not be installed. Try: npm install -g pnpm  (or corepack enable pnpm)" >&2
    exit 1
fi
# The full dependency set, not just production ones: the dashboard is a React
# app built by Vite, and building it locally is how `gift update` (a plain
# `git pull`, since web/dist is git-ignored) ends up with a working one.
echo "==> Installing dependencies and building the dashboard (pnpm i && pnpm run build)"
(cd "$ROOT_DIR" && pnpm i && pnpm run build)

echo "==> Checking the tools the functions use"
for tool in git gh jq; do
    if command -v "$tool" >/dev/null 2>&1; then
        echo "    ok       $tool"
    else
        echo "    missing  $tool"
        case "$tool" in
            git) echo "             needed by: pull-repos, repo-master  (xcode-select --install)" ;;
            gh)  echo "             needed by: gift create, weekly-prs, repo-master  (brew install gh, then gh auth login)" ;;
            jq)  echo "             needed by: weekly-prs  (brew install jq)" ;;
        esac
    fi
done

# The clipboard trigger needs one of these, and there is no portable way to read
# a clipboard without one. A headless server has none, which is usually the right
# answer — there is nothing there to watch.
CLIPBOARD_TOOL=""
for tool in pbpaste wl-paste xclip xsel powershell; do
    if command -v "$tool" >/dev/null 2>&1; then
        CLIPBOARD_TOOL="$tool"
        break
    fi
done
if [ -n "$CLIPBOARD_TOOL" ]; then
    echo "    ok       $CLIPBOARD_TOOL  (clipboard hooks)"
else
    echo "    missing  a clipboard tool — clipboard hooks will not fire"
    echo "             install one of: pbpaste (macOS), wl-paste, xclip, xsel"
fi
unset CLIPBOARD_TOOL

# Installed is not enough for gh: `gift create` creates the repository webhook
# through `gh api`, so a signed-out gh means the hook is written to hooks.json
# while GitHub is never told about it — the one failure worth naming here.
if command -v gh >/dev/null 2>&1; then
    if GH_AUTH="$(gh auth status 2>&1)"; then
        GH_ACCOUNT="$(printf '%s\n' "$GH_AUTH" | sed -n 's/.*account \([^ ]*\).*/\1/p' | head -n 1)"
        echo "    ok       gh is signed in${GH_ACCOUNT:+ as $GH_ACCOUNT}"
    else
        echo "    warning  gh is installed but not signed in — run: gh auth login"
        echo "             until then \`gift create\` adds the local hook only, and the GitHub"
        echo "             webhook has to be added under the repository's Settings > Webhooks"
    fi
    unset GH_AUTH GH_ACCOUNT
fi

# One file, created here with every setting the functions declare so that
# `gift config` opens a list to work from rather than a blank page.
CONFIG_FILE="$("$NODE" "$ROOT_DIR/utils/config.js" ensure)"
echo "==> Settings live in $CONFIG_FILE"

# gift used to read .env files, and does not any more. One left over from then
# is now inert, which is worth saying out loud rather than letting somebody
# wonder where their settings went.
STALE_ENV="$(find "$ROOT_DIR" -name ".env" -not -path "*/node_modules/*" -not -path "*/.git/*" 2>/dev/null)"
if [ -n "$STALE_ENV" ]; then
    echo "    warning  these .env files are no longer read — move what they hold into config.json:"
    printf '             %s\n' $STALE_ENV
fi
unset STALE_ENV

SECRET="$(config_get GITHUB_WEBHOOK_SECRET)"
if [ -z "$SECRET" ] || [ "$SECRET" = '""' ] || [ "$SECRET" = "''" ]; then
    SECRET="$("$NODE" -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
    config_set github github_webhook_secret "$SECRET"
    echo "==> Generated github_webhook_secret in config.json (under triggers.github)"
else
    echo "==> Keeping existing github_webhook_secret"
fi
unset SECRET

WEBHOOK_URL="$(config_get GIFT_WEBHOOK_URL)"
if [ -t 0 ]; then
    echo ""
    while true; do
        if [ -n "$WEBHOOK_URL" ]; then
            read -r -p "Public webhook URL [$WEBHOOK_URL]: " ENTERED_URL
            CANDIDATE_URL="${ENTERED_URL:-$WEBHOOK_URL}"
        else
            read -r -p "Public webhook URL (include /hooks/github; leave blank to skip): " CANDIDATE_URL
        fi

        if [ -z "$CANDIDATE_URL" ] || valid_webhook_url "$CANDIDATE_URL"; then
            WEBHOOK_URL="$CANDIDATE_URL"
            break
        fi
        echo "Invalid URL — use a complete public http:// or https:// URL without credentials or a fragment." >&2
    done
    if [ -n "$WEBHOOK_URL" ]; then
        config_set github webhook_url "$WEBHOOK_URL"
        echo "==> Saved webhook_url in config.json (under triggers.github)"
    else
        echo "==> webhook_url left empty"
    fi
elif [ -z "$WEBHOOK_URL" ]; then
    echo "==> webhook_url left empty (run ./setup.sh in a terminal to enter it)"
fi
unset WEBHOOK_URL ENTERED_URL CANDIDATE_URL

# The dashboard's lock. Asked for here because the server is about to be put
# somewhere, and an unlocked dashboard on a public address shows every hook's
# output to whoever finds it. Typed without echo, and handed to node through the
# environment so it is never part of a command line.
PASSWORD_SET="$("$NODE" -e '
    const config = require(process.argv[1]);
    const row = config.settings(config.GIFT).find((setting) => setting.key === "password");
    process.stdout.write(row && row.stored ? "yes" : "");
' "$ROOT_DIR/utils/config.js")"
if [ -t 0 ]; then
    if [ -n "$PASSWORD_SET" ]; then
        read -r -s -p "Dashboard password [keep the current one]: " ENTERED_PASSWORD
    else
        read -r -s -p "Dashboard password (leave blank for no lock): " ENTERED_PASSWORD
    fi
    echo ""
    if [ -n "$ENTERED_PASSWORD" ]; then
        GIFT_SETUP_PASSWORD="$ENTERED_PASSWORD" "$NODE" -e '
            const config = require(process.argv[1]);
            const result = config.set(config.GIFT, "password", process.env.GIFT_SETUP_PASSWORD);
            if (!result.ok) {
                console.error(`gift config: ${result.error}`);
                process.exit(2);
            }
        ' "$ROOT_DIR/utils/config.js"
        echo "==> Saved password in config.json — the dashboard asks for it (restart the server if it is running)"
    elif [ -n "$PASSWORD_SET" ]; then
        echo "==> Keeping the existing dashboard password (\`gift config\` removes it)"
    else
        echo "==> No dashboard password — the dashboard is open to anyone who can reach it"
    fi
elif [ -z "$PASSWORD_SET" ]; then
    echo "==> No dashboard password (run ./setup.sh in a terminal to set one)"
fi
unset PASSWORD_SET ENTERED_PASSWORD

if [ ! -f "hooks.json" ]; then
    cat > hooks.json <<'EOF'
{
  "log": "hooks.log",
  "hooks": []
}
EOF
    echo "==> Created hooks.json with no hooks — see hooks.example.json for the format"
else
    echo "==> Keeping existing hooks.json"
fi
chmod 600 hooks.json

chmod +x ./*.sh bin/gift.js 2>/dev/null || true
find . -path ./.git -prune -o -name "*.sh" -print0 2>/dev/null | xargs -0 chmod +x 2>/dev/null || true

cat <<EOF

Setup complete — ready for ./install.sh

Next step (installs the global \`gift\` command):
    ./install.sh
EOF
