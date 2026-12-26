#!/bin/bash
# Get this Mac ready to build the iPhone app — once, and again after Xcode
# is installed or updated.
#
#   ./setup.sh
#
# The other scripts here need the tools inside Xcode (xcodebuild, simctl,
# devicectl). A Mac that has only the Command Line Tools selected answers
# them with: xcrun: error: unable to find utility "devicectl". This points
# the Mac at Xcode, finishes Xcode's own first-launch setup, and says what
# is still missing. It asks for the password (sudo) where it has to.
set -e

# Xcode: the one already selected, else the one in Applications, else any.
XCODE=""
SELECTED="$(xcode-select -p 2>/dev/null || true)"
case "$SELECTED" in
  *.app/Contents/Developer) XCODE="$SELECTED" ;;
esac
if [ -z "$XCODE" ] && [ -d /Applications/Xcode.app/Contents/Developer ]; then
  XCODE=/Applications/Xcode.app/Contents/Developer
fi
if [ -z "$XCODE" ]; then
  FOUND="$(mdfind "kMDItemCFBundleIdentifier == 'com.apple.dt.Xcode'" 2>/dev/null | head -1)"
  [ -n "$FOUND" ] && XCODE="$FOUND/Contents/Developer"
fi
if [ -z "$XCODE" ] || [ ! -d "$XCODE" ]; then
  echo "Xcode is not installed — get it from the App Store (16 or later)," >&2
  echo "open it once, then run this again." >&2
  exit 1
fi

if [ "$SELECTED" != "$XCODE" ]; then
  echo "Selecting Xcode at $XCODE (was: ${SELECTED:-nothing})..."
  sudo xcode-select -s "$XCODE"
fi
echo "Using $(xcodebuild -version | tr '\n' ' ')"

# The licence, and the packages Xcode installs the first time it is opened.
if ! xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1; then
  echo "Finishing Xcode's first-launch setup..."
  sudo xcodebuild -license accept
  sudo xcodebuild -runFirstLaunch
fi

# The iOS platform is a separate download since Xcode 15.
if ! xcodebuild -showsdks 2>/dev/null | grep -q iphoneos \
   || ! xcrun simctl list runtimes 2>/dev/null | grep -q '^iOS'; then
  echo "Downloading the iOS platform (several GB)..."
  xcodebuild -downloadPlatform iOS
fi

for TOOL in devicectl simctl; do
  if ! xcrun -f "$TOOL" >/dev/null 2>&1; then
    echo "$TOOL is still missing — this Xcode is too old (16 or later is needed)." >&2
    exit 1
  fi
done

# Signing, which only ./restart.sh (a real iPhone) needs.
if ! security find-certificate -c 'Apple Development' >/dev/null 2>&1; then
  echo ""
  echo "No Apple Development certificate yet — for a real iPhone, sign in to"
  echo "Xcode (Settings › Accounts) and let it make one. The simulator needs none."
fi

echo ""
echo "Setup complete."
echo "Run ./emulate.sh for the simulator, ./restart.sh for a connected iPhone"
