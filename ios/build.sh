#!/bin/bash
# Build the iPhone app.
#
#   ./build.sh            for the simulator (the default)
#   ./build.sh device     for a real iPhone, signed
#
# The app lands in ios/build/Build/Products/<configuration>-<sdk>/gift.app.
# CONFIGURATION=Release builds a release; DEVELOPMENT_TEAM=<id> picks the
# signing team when the one found in the keychain is not the one wanted.
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
TARGET="${1:-sim}"
CONFIGURATION="${CONFIGURATION:-Debug}"

case "$TARGET" in
  sim|simulator|emulator)
    echo "Building for the simulator ($CONFIGURATION)..."
    xcodebuild -project "$ROOT/gift.xcodeproj" -scheme gift \
      -configuration "$CONFIGURATION" \
      -destination 'generic/platform=iOS Simulator' \
      -derivedDataPath "$ROOT/build" \
      -quiet build
    echo "Built $ROOT/build/Build/Products/$CONFIGURATION-iphonesimulator/gift.app"
    ;;

  device|iphone)
    # The team is the organisational unit of the Apple Development certificate.
    TEAM="${DEVELOPMENT_TEAM:-}"
    if [ -z "$TEAM" ]; then
      TEAM="$(security find-certificate -c 'Apple Development' -p 2>/dev/null \
        | openssl x509 -noout -subject -nameopt multiline 2>/dev/null \
        | awk -F'= ' '/organizationalUnitName/ { print $2; exit }')"
    fi
    if [ -z "$TEAM" ]; then
      echo "No signing team found — sign in to Xcode (Settings › Accounts)," >&2
      echo "or run with DEVELOPMENT_TEAM=<team id>." >&2
      exit 1
    fi

    build_device() {
      xcodebuild -project "$ROOT/gift.xcodeproj" -scheme gift \
        -configuration "$CONFIGURATION" \
        -destination 'generic/platform=iOS' \
        -derivedDataPath "$ROOT/build" \
        -allowProvisioningUpdates \
        DEVELOPMENT_TEAM="$TEAM" \
        -quiet "$@" build
    }

    echo "Building for iPhone ($CONFIGURATION, team $TEAM)..."
    LOG="$(mktemp)"
    trap 'rm -f "$LOG"' EXIT
    if ! build_device >"$LOG" 2>&1; then
      # A free (personal) team cannot sign the push capability. Without it
      # the app is the same but for the lock screen: Apple gives it no token.
      if grep -q 'do not support the Push Notifications capability' "$LOG"; then
        echo "This team is a free one, which Apple does not let push —"
        echo "building without it. The notifications still show in the app."
        # An empty file, not an empty setting: with none named, Xcode still
        # asks for a profile that has the capability.
        NONE="$ROOT/build/none.entitlements"
        printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?>' \
          '<plist version="1.0"><dict/></plist>' > "$NONE"
        build_device CODE_SIGN_ENTITLEMENTS="$NONE"
      else
        cat "$LOG" >&2
        exit 1
      fi
    else
      cat "$LOG"
    fi
    echo "Built $ROOT/build/Build/Products/$CONFIGURATION-iphoneos/gift.app"
    ;;

  *)
    echo "usage: $0 [sim|device]" >&2
    exit 1
    ;;
esac
