# Android

`android/` is a Kotlin shell around the same engine and pages as the desktop app. The shell's logic (tabs, the desktop,
permission questions, notifications) runs as JS in a Bare worklet next to the engine: `android/js/host.js`, standing in
for `shell/main.js` and `shell/frame.js`. Kotlin only does what needs Android: WebViews, dialogs, installing, the
foreground service that keeps the engine running.

What a page's calls do (the engine's answers, the permission questions, subscriptions, marking a conversation read) is
`shell/bridge.js`, the same module desktop's `shell/main.js` uses: a fix there fixes both. Each platform passes in what
differs, in `host.js` the question dialog, how an event reaches a tab and what a folder or file picker answers.
What is still `host.js`'s own copy of desktop's logic: the tabs and the desktop (`frame.js`), the notification list.

## Files and folders

The engine works on real paths, so the app asks for all-files access (`MANAGE_EXTERNAL_STORAGE`; `READ`/`WRITE_EXTERNAL_STORAGE`
with `requestLegacyExternalStorage` up to Android 10). Not Play-Store compatible; fine for Pear/GitHub. The worklet asks
Kotlin with `{t:'native', id, op:'pick'|'open'|'show'}` and gets `{t:'nativeReply', id, result|error}`.
Pickers are the system ones (`ACTION_OPEN_DOCUMENT_TREE` / `ACTION_OPEN_DOCUMENT`) mapped back to paths (`pathOf`); a file
with no real path is copied to `filesDir/picked/`, a folder without one is an error. Open uses a `FileProvider`
(`file_paths.xml`; SD-card paths are not covered). Viewed files (pictures, audio, video, PDFs) are served by `serveView` (byte ranges, 4 MiB per answer, 206/416) through a
loopback HTTP server in the app (`MediaServer.kt`, `http://127.0.0.1:<port>/<site key>/<token>`): the WebView's request
interception cannot do ranges, so media stalled or failed to decode; Chrome's own network stack can. `network.xml` allows
cleartext (the WebViews can reach no other address), a proxy override keeps loopback direct, and the CSP names the port.
Video fullscreen is `WebChromeClient.onShowCustomView` (turns with the sensor; Back leaves it). Sync to a folder works on a whole
space or on one folder (its menu). Checked on a phone: folder upload, viewer, video play/seek/fullscreen from a peer, download
to a folder, sync of one folder (a file dropped in it appeared), open-with; not checked: Show in folder, Android 10, live two-way sync on FUSE storage.

## Scanning, links and joining

`MainActivity` scans with ZXing (`op: 'scan'`) and passes a tapped `hyperscape://` link to the worklet (`t: 'link'`,
held until the page says `hello`); see [links.md](links.md#on-the-phone). "Join with a code" does what desktop's does,
in the one worklet: the engine is closed, its folder moved aside, a new one started with the code; a failure puts the old
one back. `filesDir/joining` marks a join under way, so one cut short by Android is undone at the next start.

One engine per process (`Running`): Android can destroy the activity and make a new one while `KeepAlive` holds the
process, and a second engine would find the first one's files locked. The new activity takes over the running one
(`t: 'reopened'`), which closes its tabs.

`./gradlew assembleDebug -Psuffix=.test` installs beside your own app, to test with without touching its identity.
`node android/test/pair.mjs` then plays the other device of a join over adb.

## Build and run

You need Node, a JDK 17+, the Android SDK (platform 36, build-tools 36.0.0) and NDK 26.1, with the siblings checked out as
in [CONTRIBUTING](../CONTRIBUTING.md). Put the SDK path in `android/local.properties` (`sdk.dir=...`) or `ANDROID_HOME`.

```bash
cd android
node prepare.js          # bundles the worklets (bare-pack), links their native addons (bare-link), copies shell/ui
./gradlew assembleDebug  # app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`prepare.js` reinstalls the engine's dependencies from scratch each time (npm keeps stale copies of the siblings
otherwise). arm64 only. A change in the engine or the siblings needs `prepare.js` again; one in `android/js/` too, as it
is bundled; Kotlin alone only needs Gradle.

## What differs from desktop

- **Site pages** are one WebView per tab on `https://<key>.hyper`, answered from the engine (`shouldInterceptRequest`),
  with the same CSP and with `guard.js` removing the network APIs a page could leak through.
- **The theme** (`shell/ui/theme.css`) is added to every page inside a CSS `@layer`, so the page's own CSS wins: desktop
  adds it as a user stylesheet, which a WebView cannot.
- **The engine starts with `waitOnline: false`** (a phone's swarm join takes tens of seconds); what is held opens at once.
- **Staying alive**: `KeepAlive` is a foreground service with a "Quit" action; without it Android freezes the engine and
  nothing arrives.

## Releases and updates

`.github/workflows/release.yml` builds `Hyperscape-Android.apk`; `.github/workflows/android.yml` checks every change to
`android/` or what it bundles still builds. Updates come over Pear like desktop's: `npm run release` puts the APK at
`by-arch/android-arm64/app/Hyperscape.apk` in the release folder, the app's updater (`android/js/updater.js`) fetches it
and Android installs it after the person's tap.

## Games and touch controls

A site that declares `controls` in its `site.json` ([site-api.md](site-api.md)) is a game to the shell: it gets a full
screen button (landscape, bars hidden) and `android/js/controller.js` is injected at document start, with the
declared defaults in `window.__hsControls`. The controller draws sticks, trackballs and buttons over the page (only
sideways, and only while the page shows a canvas) and turns them into what the game reads:

- **a virtual gamepad.** `navigator.getGamepads()` also lists a standard-mapping pad, so a game that reads gamepads
  (SM64 does, through SDL) gets analog sticks and buttons with no code of its own. Browsers announce a pad with a
  `gamepadconnected` event on the first button press; the virtual one is always there, so each listener the page
  adds is told right away, 1.5 s later (sooner, SDL has not finished starting and drops it). Games poll once a frame,
  so a button stays down for at least 60 ms.
- **keys** (`KeyboardEvent`s on the canvas) and **the mouse** (`mousemove` with `movementX/Y`, `mousedown/up`).
- **a trackball** keeps turning after a flick and slows down (about 380 ms to a third); a touch stops it. It takes every
  touch that lands on the canvas (the nearest trackball's, when there are several; the circle only shows roughly where
  it is) and hides it from the game, which would make a mouse click of it (a shot). The page's own buttons and pickers
  are not on the canvas, so they still work, and a short tap in place is sent on to the game as a touch, for its menus, but only while the game has no pointer lock (in a game a tap is not a shot). Touches on the overlay's own sticks and buttons are hidden from the game too: an event carrying a stick finger and a camera finger would otherwise reach it and move the view. A button with `drag` also turns a trackball while held (fire and look).

Players change the layout in game with the `edit` button: drag to move, the panel to resize, rename, remap (keys, pad
buttons, mouse; a stick or trackball to either pad stick, WASD, arrows or the mouse), remove, add a button or reset.
It is kept per site in the page's `localStorage` (`hs-controls`).

Without pthreads, games that need `SharedArrayBuffer` cannot run: Android's WebView is never cross-origin isolated,
even with the headers. Hyperdoom ships a second engine build without threads (`st/`, see its `build.sh`) and the page
picks it when `crossOriginIsolated` is false. Test a game on the phone without publishing it: `node android/test/seed.mjs
<site folder>` prints a key to paste in the address bar while it runs.

**The signing key.** Android only installs an update signed with the same key as the installed app, so the release key
must never change or be lost (back it up like the Pear key, see [packaging.md](packaging.md)).

```bash
keytool -genkeypair -v -keystore hyperscape.keystore -alias hyperscape -keyalg RSA -keysize 4096 -validity 36500
base64 -w0 hyperscape.keystore    # the value of the ANDROID_KEYSTORE_B64 secret
```

CI secrets: `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD` (key and keystore share it), `ANDROID_KEY_ALIAS` (default
`hyperscape`). Locally: `KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, then `./gradlew assembleRelease`. There is no
debug-key fallback on purpose: a release signed by accident with the wrong key could never update.

## A site's folder (`showDirectoryPicker`)

Pages call the web's `showDirectoryPicker()`; Android's WebView has none, so `shell/dirs-page.cjs` (put in `site-preload.js` by `prepare.js`)
provides it and `shell/dirs.js` (channel `dir` in `host.js`) does the work on the phone's storage: the system folder picker, the person's
answer, then reads and writes inside that folder only (no `..`, no links out, never the app's own data or the whole storage). Grants are kept in
`folders.json` and listed in Configuration like desktop's. Writes go to a copy that replaces the file when the stream closes, as Chromium's do.
The same suite (`test/fixtures/dirs-suite.js`) runs on Chromium (`test/dirs.electron.js`), on the shim in Node (`test/dirs.test.js`) and on
the phone. Checked on a phone: Hyperdoom, unchanged, makes its folders in a picked folder; the suite passes against a handle read back from
IndexedDB. Not checked: Hypersm64 itself, a ROM, SD-card folders.
