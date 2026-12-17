# Packaging and releases

Hyperscape installs without an installer or admin rights, and updates itself over P2P through Pear, the
way Keet does:

- **Windows**: an installer, `Hyperscape-Windows.exe` (where to install, a desktop and a Start menu shortcut, each optional), or the same
  `Hyperscape` folder as `Hyperscape-Windows-portable.zip`, with nothing to install: run `Hyperscape.exe` inside it.
- **Linux**: `Hyperscape-Linux.AppImage`, one file (`npm run build` makes `Hyperscape.AppImage`; the release workflow renames it).

The maintainer releases each new version on the **release channel**, a pear link. Installed copies download it while they
run. On Linux it replaces the AppImage at once; on Windows it replaces the folder as soon as Hyperscape
quits. The next launch is the new version. Until then, **Hyperscape ▾** shows "Update ready (x.y.z):
restart". The data folder (identity, installed sites, forums, settings) is elsewhere and never moves.

Why it works this way (a folder rather than MSIX or one `.exe`, who seeds, where the keys are): `specs/011-packaging/plan.md`.

Swarmwire's native hasher (`native/prebuilds/<platform>-<arch>/swarmwire-native.node` in the vendored swarmwire) is copied
in like the router's addon and pruned to the build's platform. swarmwire commits its prebuilds, so a build has it and hashing is native by default; `npm run build` fails when this platform's is missing (JavaScript hashing is about 30 times slower). If it is, build it with `npm run build:native` in swarmwire (this machine only), or run `npm run fetch:native` there: it downloads
CI's prebuilds for every platform, which is what a Linux or macOS build needs.

## What you need

- The repo, set up as for development (`npm install`; README).
- **Pear's command line**, v3. Check with `pear versions`.
  - To install or upgrade it: `npm i -g pear`, then run `pear` once.
  - It prints a PATH line to add, and `pear run pear://runtime` fixes it.
  - Its folder (`%APPDATA%\pear` on Windows) holds the release channel's **key pair**: see "Keys" below.

## Once: make the release channel

On the PC you release from (a Windows PC):

```bash
pear touch
```

It prints a link like `pear://qxenz5wm…`. Put it in `package.json`, as a line after `"version"`:

```json
  "upgrade": "pear://qxenz5wm…",
```

Commit that line: it is public, like a site key. Every build made from now on follows this channel.

## Cut a release (tag, CI, draft, Pear)

`.github/workflows/release.yml` builds the first download of each version; Pear carries every update after it.

1. Commit and push `main` and the sibling repos.
2. `npm version patch && git push --follow-tags` (or `minor`: [CONTRIBUTING, Versions](../CONTRIBUTING.md#versions)).
   It pins the siblings in `siblings.json`, commits and tags `v<version>`. The workflow also runs by hand (Actions → release → Run workflow): on a branch it builds and keeps the two files as workflow artifacts and makes no release.
3. It builds `Hyperscape-Windows.exe` and `Hyperscape-Windows-portable.zip` on `windows-latest` and `Hyperscape-Linux.AppImage` on `ubuntu-24.04` with `npm run build`, and the signed `Hyperscape-Android.apk` ([android.md](android.md)), then makes a **draft** release of the tag with them attached. Review the draft, then publish it. Nothing is signed (see "Install it") and CI never touches Pear.
4. Make the Pear release by hand, from the PC, as in "Each release" below. It is what installed copies update from, and it is the one that carries the preset apps.

What the CI build is, and is not:

- **No preset apps.** `--apps-from` needs the owner's engine folder, which only exists on the PC, so CI builds without it and a fresh install opens the apps only from peers. The Pear release (built on the PC with `--apps-from`) has them, and replaces the download at the first update.
- **No update channel unless `package.json` has `"upgrade"`**: do the "Once" step above before the first tag. The workflow warns when it is missing.
- **The I2P router addon** is not in git. The build downloads it from the newest unexpired artifact of the `router` workflow (artifact `router-win32-x64` or `router-linux-x64`), and fails if there is none. Artifacts expire after 90 days: run the `router` workflow by hand (Actions → router → Run workflow), then re-run the release job.
- **swarmwire's native hasher** comes from swarmwire's committed prebuilds, so nothing is fetched.
- **The AppImage is not started in CI**: that would need FUSE 2 and a display. The job opens it with `--appimage-extract` (no FUSE) and checks the router addon and the native hasher are inside; the zip's listing gets the same check.

- **Android** is built by its own job and needs the signing key in the repo's secrets (see [android.md](android.md)). The job failing (no key, say) does not stop the desktop draft release: the APK is just not attached.

## Each release

1. **Version**: `git pull` here and in each sibling, then `npm install`. The version was raised when the release was
   tagged ("Cut a release"). Only a higher version reaches installed copies; there is no going back down, so a rollback
   is a new, higher version.
2. **Publish the apps, then build on Windows** (in the repo, on the PC). Stop anything running on the owner
   folder first (`cli.js publish`): the build opens it to pack the apps.

   ```bash
   npm run apps:publish -- --dir <owner engine folder>
   ```

   ```bash
   npm run build -- --apps-from <owner engine folder>
   ```

   `--apps-from` packs the preset apps ([engine.md](engine.md#bundled-apps)) into the build: their own signed data, the same sites with the
   same keys, so a new install opens them with nobody online, and peers update them as before. It packs what
   is published in that folder (run `apps:publish` first: edits not published yet are not packed). The forum
   icon's official instance is invite-only, so only the forum **app** is packed; the instance's posts still come
   from a peer. Without `--apps-from` the build warns and ships no apps.

   This takes about 3–5 minutes and gives two things:
   - `out/dist/win-unpacked/`: the Hyperscape folder, which is what gets released;
   - `out/dist/Hyperscape.zip`: the same folder zipped (~180 MB, one `Hyperscape` folder inside), for people to download.

   The first build downloads the packages and build tools (~300 MB) into `out/cache`. It uses the Electron already in `node_modules`.
3. **Build on Linux** (on a Linux machine, the same commit, set up the same way; copy the owner folder there first,
   with nothing running on it on either machine, or skip `--apps-from`: that build then ships no apps):

   ```bash
   npm run build -- --apps-from <the owner folder's copy>
   ```

   This gives `out/dist/Hyperscape.AppImage`. Copy it to the PC, next to the repo for example (USB stick, `scp`, a shared folder).
4. **Make the release folder** (on the PC):

   ```bash
   npm run release -- out/dist/win-unpacked ../Hyperscape.AppImage ../Hyperscape-Android.apk ../Hyperscape-Helper-Linux ../Hyperscape-Helper-Windows.exe
   ```

   The helpers (`Hyperscape-Helper-Linux`, `-Windows.exe`, `-macOS`) are the ones on the version's GitHub release
   (the browser, or `gh release download v<version> -p "Hyperscape-Helper-*"`), under those names; add
   `../Hyperscape-Helper-macOS` when the release has it. Name each file: Windows expands no `*`. They are what running
   helpers [update themselves](helper.md#updates) from: left out, helpers stay on their version.

   It makes `out/release/hyperscape-<version>/` and prints the next command. A release can also carry one OS only: the other OS keeps its previous version.
5. **Stage** it on the channel. Try it first with `--dry-run`, which shows what would change:

   ```bash
   pear stage --dry-run <your link> out/release/hyperscape-<version>
   ```

   ```bash
   pear stage <your link> out/release/hyperscape-<version>
   ```

6. **Seed**: keep this running so installed copies can download the release:

   ```bash
   pear seed <your link>
   ```

   Copies that are open get it within the hour (at once if they started less than a minute ago). The others get it at their next launch. Leave `pear seed` running as long as you can, at least until your own copies say "Update ready".

Releasing is done from the PC that ran `pear touch`, because only that PC can write the channel.

## Install it (the first time)

On every machine. The first copy comes from a plain download; after that, updates come over P2P.
The release workflow puts `Hyperscape-Windows.exe`, `Hyperscape-Windows-portable.zip` and `Hyperscape-Linux.AppImage` on the GitHub release of the tag (a draft until you publish it). The official site's start page links to `https://github.com/tibocub/Hyperscape/releases/latest`.

- **Windows**: run `Hyperscape-Windows.exe`, pick the folder (by default `%LOCALAPPDATA%ProgramsHyperscape`) and the shortcuts, and finish.
  Or, without installing:
  1. Right-click `Hyperscape-Windows-portable.zip`, choose **Extract All…**, and pick where it will stay: `Documents` for example, or any folder you can write to. That gives `Documents\Hyperscape\` (about 430 MB).
  2. Double-click `Hyperscape.exe` in it.
  3. For a shortcut: right-click `Hyperscape.exe`, then **Send to → Desktop (create shortcut)**.

  Things to expect:
  - **SmartScreen**: the first time, Windows says "Windows protected your PC" (unknown publisher: the files aren't code-signed). Click **More info**, then **Run anyway**.
  - **Windows Firewall** may ask whether `bare.exe` (Hyperscape's P2P engine) may communicate on networks. Choose **Allow access**. Refused or ignored, Windows blocks incoming connections, and Hyperscape is harder for others to reach.
  - The first launch of each new version is slow (20–40 s, then about 7 s), most likely Windows Defender scanning the new files once.
  - An update downloads into `Hyperscape.update\` beside the folder. When Hyperscape quits (or "restart"), the folders are swapped and the old version is deleted.
  - Leave the folder's name and place as they are while Hyperscape runs.
### The Windows installer

`scripts/installer.iss` (Inno Setup 6, compiled by `scripts/installer.js`; `npm run build` runs it when `ISCC.exe` is there, `npm run installer`
after a build otherwise) copies `out/dist/win-unpacked` into the chosen folder. It installs **for the current user** (no admin): an update
swaps the whole folder, which needs one the person can write, so Program Files is not offered a default. The **uninstaller is outside that
folder** (`%LOCALAPPDATA%Hyperscape-Setup`): the swapped-in version has none, and would delete it. Uninstalling removes the folder, an
update's leftover `Hyperscape.update` beside it and the shortcuts, and asks whether to delete the data in `%APPDATA%Hyperscape` too (No by
default; a silent uninstall keeps it). The release workflow installs it silently into a temp folder, checks the exe and both shortcuts, then
uninstalls silently and checks nothing is left. The setup program has Inno's default icon (the shortcuts and the folder's `Hyperscape.exe` have ours).

- **Linux**: put `Hyperscape-Linux.AppImage` where it will stay (`~/Applications/` for example).

  ```bash
  chmod +x ~/Applications/Hyperscape-Linux.AppImage
  ```

  ```bash
  ~/Applications/Hyperscape-Linux.AppImage
  ```

  - AppImages need FUSE 2. On Ubuntu 22.04 and newer: `sudo apt install libfuse2` (24.04: `libfuse2t64`). Without it, run with `--appimage-extract-and-run`.
  - Nothing is signed on Linux and nothing asks. Your file manager may need "Allow executing file as program" once.
  - Updates replace that file in place, so the folder must be writable by you.
- **macOS** (not tested): `npm run build` on a Mac gives `out/dist/Hyperscape-mac.zip` (the `.app`). Unsigned, other Macs refuse it unless right-click → Open, and updates don't get past Gatekeeper. That needs an Apple Developer certificate.

From source, `npm start` uses **the same data folder** as an installed copy: `%APPDATA%\Hyperscape` on Windows, `~/.config/Hyperscape` on Linux. So switching between them keeps your identity, sites and settings, but only one runs at a time.

## Keys: where, and what to back up

- The channel's **key pair** (write access) is in Pear's folder on the PC that ran `pear touch`: `%APPDATA%\pear` on Windows. It is not in the repo or in Hyperscape.
- **Back up `%APPDATA%\pear`** (with Pear stopped). Without it, nobody can release on that channel again. You would make a new one, and installed copies would need the new build downloaded by hand once.
- The Android **signing key** (a Java keystore, see [android.md](android.md)) is a second key to back up: an APK only updates over an installed one signed with the same key.
- The link in `package.json` is public: anyone can download releases, only that PC can make them.
- Later, with more people on the project: Pear's multisig (`pear provision`, `pear multisig`) makes releases need 2 of 3 signers, and the channel no longer depends on one PC.

## Who seeds

- Your PC, with `pear seed <link>` running. It holds every OS's build.
- Installed Hyperscapes only download releases. They don't serve them to others, even from the tray: each one has only its own OS's build. A later setting could make them help.
- More seeders = releases reach people faster and while your PC is off. Any always-on machine with Pear can run `pear seed <link>`; it needs no key.
- The helper's VPS can seed too: once `"upgrade"` is in `package.json` and pushed, run `helper-install.sh` there again and it installs `hyperscape-seed.service` ([helper.md](helper.md)). It seeds every later release with no further step.

## If an update doesn't come

- Each installed copy writes what it does to `hyperscape.log` in its data folder:
  - `Hyperscape 0.0.2, channel pear://…`: its version and channel.
  - `update: updating`, then `update: ready 0.0.3`: a release came. On Windows, a line follows at the quit: `takes the place of … (started)`.
  - `update: error …`: something failed.
- `no updates` in that line means a build without a channel, or a run from source.
- Is the version higher than the installed one? Is `pear seed` running? Did `pear stage` print the new version?
- A copy that started while nobody seeded looks again about every 15 minutes, or at its next launch.

## Check the update path

```bash
npm run test:update
```

This builds two versions (1.0.0, 1.0.1) on a throwaway channel and a local DHT, "installs" 1.0.0, releases 1.0.1 while it runs, and checks:

- 1.0.0 picks it up;
- the next launch is 1.0.1;
- the identity and settings are the same.

The installed copy is pointed at the throwaway channel by two environment variables, which are for tests only:
- `HYPERSCAPE_UPDATE_BOOTSTRAP=host:port`: a local DHT;
- `HYPERSCAPE_UPDATE_DELAY=0`: no random wait after a release (normally up to an hour).

It takes about 10 minutes and about 2 GB in `out/update-check` (`--tmp <dir>` to put it elsewhere). `--reuse` skips the builds on a second run. It passes on Windows. On Linux it should work but hasn't been run.

## Development

Nothing changes: `npm start`, `--dir`, the checks and the tests never update and never need a channel. `npm run build` copies the app into `out/` (git-ignored). It never builds inside `shell/` or `engine/`.
