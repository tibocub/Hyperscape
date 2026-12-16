# The helper

An always-on Hyperscape engine for a server (a VPS): it joins your circles like a person and holds their spaces,
so two people who are never online together still get each other's messages, and it keeps the official apps online
24/7. It has **its own identity** (never one of your devices) and no owner key: it gets new app versions like any
Hyperscape does, live. Command line only, managed over SSH; no open ports (Hyperswarm finds its peers).

## Install (Ubuntu 24.04, x86_64)

Node 22 or later first (Ubuntu's own is older):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
```

Then, from a copy of this repo's `scripts/helper-install.sh`:

```bash
sudo bash helper-install.sh
```

Or paste this line directly:
```bash
curl -L https://raw.githubusercontent.com/tibocub/Hyperscape/refs/heads/main/scripts/helper-install.sh | sudo bash
```

It makes a `hyperscape` system user (no login, home `/var/lib/hyperscape`), clones Hyperscape and the
engine's own dependencies beside it into `/opt/hyperscape` (`swarmwire`, `hypergraph`, `SwarmFS`, `hyperDNS`: `file:`
dependencies, as on a developer's machine; `HB_GITHUB=<url>` clones from elsewhere), runs `npm ci --omit=dev` in
each (no Electron), and installs, enables and starts `scripts/hyperscape-helper.service` (systemd: starts at boot,
restarted on failure, stopped with SIGTERM, which closes the engine cleanly).

With 1 GB of RAM or less, `npm ci` runs out of memory without swap: the script stops and says so. Add 2 GB first:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

The I2P router addon is not in git: put `router/prebuilds/linux-x64/i2pd.node` (the `router-linux-x64` artifact of the
router workflow, [router.md](router.md)) in `/opt/hyperscape/Hyperscape/`, owned by `hyperscape`. Without it the
script warns, and the helper runs on the regular network only.

Once `package.json` has the release channel (`"upgrade"`, see [packaging.md](packaging.md)), the script also installs
Pear (`npm i -g pear`) and a second service, `scripts/hyperscape-seed.service`, which runs `pear seed <channel>` so
new Hyperscape versions stay downloadable while your PC is off. The channel is written to
`/etc/default/hyperscape-seed`; it needs no key. Its log: `journalctl -u hyperscape-seed -f`.

**Updating**: run the script again (it `git pull`s each repo, `npm ci`s and restarts the service). By hand:

```bash
cd /opt/hyperscape/Hyperscape && sudo -u hyperscape git pull && sudo -u hyperscape npm ci --omit=dev
sudo systemctl restart hyperscape-helper
```

## Run it by hand

```bash
node engine/cli.js helper [--config <file>] [--dir <folder>] [--join hg:...]
```

It stays online until Ctrl+C (SIGINT) or SIGTERM and logs to stdout (the journal under systemd:
`journalctl -u hyperscape-helper -f`).

## The standalone helper

The same helper as one file, with the I2P router in it: nothing to clone or install. Each release has
`Hyperscape-Helper-Linux` (x86_64; `chmod +x` it first), `Hyperscape-Helper-Windows.exe` (x86_64) and
`Hyperscape-Helper-macOS` (Apple Silicon; unsigned, so macOS asks before running it), or build the one for your
machine (with the router addon in place, [router.md](router.md)):

```bash
npm run build:helper     # out/helper/<platform>-<arch>/hyperscape-helper
./hyperscape-helper [--config <file>] [--dir <folder>] [--join hg:...]
./hyperscape-helper purge --helper
```

With no command it runs the helper. It doesn't update itself, and the install script doesn't use it yet.

## The config file

`~/.config/hyperscape-helper.conf` (`--config` for another; under the service:
`/var/lib/hyperscape/.config/hyperscape-helper.conf`). Missing, it is written with every setting commented out
and its default shown. `key = value` lines, `#` comments; `join` and `seed` may be repeated. The command line wins
over the file, the file over the defaults (a `--join` adds to the file's). An unknown setting or a bad value is
logged and ignored. The file is **read again when it changes** (edit it as the `hyperscape` user:
`sudo -u hyperscape nano /var/lib/hyperscape/.config/hyperscape-helper.conf`): everything applies at once,
except `dir`, at the next start.

| Setting | Default | |
|---|---|---|
| `dir` | `~/.local/share/hyperscape-helper` | its engine folder: identity and data |
| `name` | `Helper (<hostname>)` | its name, as Contacts sets a person's (shown in its conversations; a circle's Members list still shows its short key, as for anyone not your contact) |
| `upload` | none | MB per second it sends to everyone together (the most; `seed.setUploadLimit`) |
| `share` | half the free disk at first start, at most 100 | GB for its circles; at most the free space + what it holds − 2 GB: above that, the most allowed, logged (a change under 0.1 GB is ignored: free space drifts) |
| `apps` | `official` | `official`: every app in `shell/preset.json` (a `git pull` follows the list); `none` |
| `seed` | | another site's key to keep online (repeatable) |
| `space` | | how it holds one space, `<key> full\|rare\|off [GB]` (repeatable): `full` keeps all of it, `rare` only what few others hold (a GB cap is needed), `off` only what it was asked for; the cap limits that space. A space not joined yet waits |
| `join` | | a circle invite, `hg:…` (repeatable) |
| `i2p` | `on` | `on`: also on I2P, its own router ([I2P](#i2p)); `off`: the regular network only (restart) |
| `port` | a new one at every start | the I2P router's port, TCP and UDP, to open in the firewall (restart) |

**Joining a circle**: in Hyperscape, your circle's **…** → Invite: paste the link as a `join = hg:…` line. Each link
is used once: joined, or refused (already used, expired…), and remembered in `<dir>/helper.json`, never tried again.
A link nobody answered (no member online) is tried again every minute. The helper doesn't answer invites. To remove
it, remove it from the circle's Members, as a person.

Holding is always on, with `share` as its budget; what it holds for others in `space` lines is held to the same `share`.
On a 1 GB machine keep to a few spaces: it tracks which files its peers hold, in memory.
 The helper takes one of each space's 5 copies, like any member;
two helpers in a circle of two people may keep every copy on servers.

## Apps

Each app is kept whole (every file, not only what a page read) and followed live: when the owner runs
`npm run apps:seed`, the new version reaches the helper while both are online (seconds; a test checks under 30 s),
with no restart, and the helper serves it. An app not reachable yet (nobody serving it) is tried again every minute.
The **official forum** is an invite-only instance (docs/forum.md): a stranger can't open it by its key, the helper
included, so it logs it as not reached.

## Logs

One line per change: `joined "Family"`, `refused: <why>`, `keeping Chat (<key>)`, `Chat: new version (24 KB)`
(seen as a new size: a same-size edit isn't logged), `share: 40 GB` or `share: … (capped: …)`, `name: …`; config
lines ignored. Every hour, and at start, a summary: circles, members, GB held of the share, the apps kept and their
sizes; and, per `space` line, its mode, what it holds, its health (an estimate) and the files at risk. A `space` line logs
`space <8 letters>: rare, 20 GB`, or `not joined yet`, `refused: …`, `back to browse` once its line is removed.

An error nobody caught (a bug) is one line, `escaped error <code> in <method>: <message>` (code and method when
it has them), and the helper keeps running: no restart, nothing re-joined.

## I2P

With `i2p = on` (the default) the helper runs its own I2P router (in its folder, `i2p-router/`, relaying up to
256 KB/s) and listens on I2P beside the regular network, as a full node of the DHT inside I2P: anonymous identities
find the spaces it keeps, and it is the node they start from. It needs the router addon for its OS:
`router/prebuilds/linux-x64/i2pd.node`, from the router workflow ([router.md](router.md)). Once its tunnels are
built it logs

```text
i2p: ready, <52 letters>:1
```

That `<address>:1` goes into `shell/i2p-bootstrap.json` (a list) so every Hyperscape starts from it. It stays the
same across restarts: its key is kept in its folder (`i2p-destination`). `i2p = off` (restart): the regular network
only.

The router has one port, TCP and UDP. On a server, set it (`port = 10489`, restart) and open it in every firewall in
front of the machine (the system's and the provider's): without `port` i2pd picks a new one at every start, and a
router nobody can reach stays "Firewalled": it works for itself but relays almost nothing. UPnP finds nothing on a
VPS, which is harmless.

## Purge

Until the open beta a data format change isn't migrated: the helper starts over instead. On a server:

```bash
sudo bash /opt/hyperscape/Hyperscape/scripts/helper-install.sh --purge        # lists what goes
sudo bash /opt/hyperscape/Hyperscape/scripts/helper-install.sh --purge --yes  # deletes it
```

With `--yes` it stops `hyperscape-helper` (and `hyperscape-seed` if installed), runs
`node engine/cli.js purge --helper --yes` as `hyperscape`, then starts them again: a new identity, which joins and
seeds again from the config. Everything in its engine folder (the config's `dir`) is deleted but `i2p-destination`,
so its I2P address listed in `shell/i2p-bootstrap.json` stays; the config file stays too. `--all` deletes both.

`node engine/cli.js purge` (`npm run purge`) is the same for Hyperscape on a PC: every identity and everything
in the app's data folder (`identities.json`, each engine folder, `Partitions`, Local Storage, the caches, `selftest-*`
leftovers, the I2P router's data, rebuilt at the next start) and the CLI's engine folder (`~/.hyperscape`, or `--dir`: the identity `publish` and `open` use; stop them first), never the projects in `Documents/Hyperscape`. The
folder is Electron's `userData` worked out without Electron (`userData()` in `engine/purge.js`). `--helper` is the
helper's folder and config instead (`--config`, `--dir` as for `helper`).

It always prints each path it would delete and deletes nothing without `--yes`. It refuses while the app or the
helper runs (deleting under a running engine breaks RocksDB): the app holds Electron's single-instance lock in its
data folder, the helper writes `helper.pid` in its own. A `helper.pid` naming a live process that isn't the helper
(the number reused after a crash) refuses too: delete that file.

## Not yet

A helper built into Hyperscape (pairing code), answering invites, a status command, Docker, Windows or ARM
service files (ARM may just work: untested).

`npm run perf:helper [-- --people 3 --minutes 1]` (`perf/helper.mjs`): the helper alone in a fresh process, joined
to a circle of 4 and keeping the official apps: idle CPU and memory (about 0.3 % of a core and 113 MB resident when last measured).
