gift for iPhone
===============

The dashboard, in the pocket: what `POST /notify` was sent and what the
triggers noticed, as the website lists them — and a notification on the lock
screen the moment one is sent, whether or not the app is open.

    ios/gift.xcodeproj         open in Xcode 16 or later; runs on iOS 17 or later
    ios/gift/GiftApp.swift     the app: the dashboard, with the way-in box over it until a server has let the phone in
    ios/gift/GiftModel.swift   which server, what it last said, and whether notifications reach the phone
    ios/gift/GiftAPI.swift     the server's HTTP API, as the website uses it
    ios/gift/Push.swift        the app delegate: Apple's device token, and a notification arriving or pressed
    ios/gift/Session.swift     the dashboard's password, in the keychain
    ios/gift/Views/            ConnectView (address, then password), DashboardView (the two lists and the bar),
                               Rows (a notification, an event), EventModal (what the hooks printed),
                               HooksModal (hooks.json), MonitorModal (tracking by app), ModalBox (the box they share)
    ios/gift/Style.swift       the look — stash's: its ground, its compact rows, its boxes and its bar
    ios/gift/Localizable.xcstrings   English, Chinese, Japanese
    ios/setup.sh               once: point the Mac at Xcode and finish its setup
    ios/build.sh               build it: for the simulator, or `./build.sh device` for an iPhone
    ios/restart.sh             build if needed, reinstall on a connected iPhone and reopen it
    ios/emulate.sh             build and run it in the simulator


What it does
------------

**The way in.** Once: the server's address (`gift.example.com`; `https://` is
assumed, `http://` for an address on the local network such as
`192.168.0.79:3999`). Where the server has a `password`, it is asked for next,
as the website asks. It is kept in the keychain, so a session that has run out
is opened again without asking.

**The dashboard.** Notifications on top, each with a × that takes it off the
list (and off the lock screen); events under them, each with how it ended.
An event, pressed, opens what its hooks printed; the arrow at its end opens
what it happened to. Everything is asked for again every ten seconds while the
app is in front, and by the arrow in the bar or pulling the list down.

The bar: the **monitor** (what apps reported to `POST /track` — the app chosen
at the top instead of in a pane at the left, then its counts, its actions and
what each count is made of; the × after an address adds it to `track_ignore`,
asked first), **hooks.json**, the **server** (which one this is, whether
notifications are pushed, a test notification, and leaving it), the arrow, and
— on a server with a password — the **lock**, which locks this phone again.


Notifications on the phone
--------------------------

A phone is told by Apple's push service, and Apple wants to know who is
sending. So this takes one thing made by hand, once:

1. At developer.apple.com › Certificates, Identifiers & Profiles › **Keys**,
   make a key with **Apple Push Notifications service (APNs)** ticked, and
   download it (`AuthKey_<key id>.p8` — it can be downloaded only once).
2. Put the file on the machine gift runs on, somewhere only it reads, and name
   it in `config.json` (`gift config`), with the key's ID and the team's:

       "apns_key_file": "~/.gift/AuthKey_ABC123DEFG.p8",
       "apns_key_id":   "ABC123DEFG",
       "apns_team_id":  "1A2B3C4D5E"

   `apns_topic` is the app's bundle identifier, `com.gcc3.gift` unless the app
   was built under another.
3. Restart the server. Its log says `push to N device(s)`; until the three
   are set it says `push is off`.

The app does the rest: allowed to notify, it hands the server its device token
(`POST /api/devices`, behind the lock like the rest of `/api`), and from then
on whatever `POST /notify` keeps is also sent to the phone — the title, who
sent it under that, and the message. The tokens are in `devices.json`. A phone
that locks itself or leaves the server is taken off; so is one whose app was
deleted, when Apple says so.

Apple has two push services, one for apps run from Xcode and one for
TestFlight and the App Store. The server finds out which a token is for by
trying, and remembers.

Without the key everything else works: the notifications are in the app's
list, and the server's box in the app says they are not being pushed.

Push needs a paid Apple Developer membership — the capability is in
`gift/gift.entitlements` — and the server has to reach `api.push.apple.com`
on port 443.


Building
--------

    ios/setup.sh                 once, and after Xcode is installed or updated
    ios/emulate.sh               build and run in the simulator (the one running, else an iPhone 17)
    ios/restart.sh               build if needed, reinstall on the iPhone, reopen it
    ios/build.sh [sim|device]    only build, into ios/build/

For an iPhone the app is signed with the team of the Apple Development
certificate in the keychain (`DEVELOPMENT_TEAM=<id>` picks another). The phone
has to be paired, unlocked and in Developer Mode.

In the simulator, `http://127.0.0.1:3999` is the gift running on the Mac.
