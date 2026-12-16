#!/usr/bin/env bash
# Installs the Hyperscape helper on x86_64 Linux with systemd (docs/helper.md):
#   sudo bash helper-install.sh
# A `hyperscape` system user with no login, the helper's one binary from the latest release in /opt/hyperscape/helper
# (it updates itself from then on), and its systemd service enabled and (re)started. Where Node's npm or Pear is
# there, also a second service seeding the release channel. An earlier install from git clones keeps its identity and
# data. HS_RELEASE, HS_RAW: where the binary and the service files are downloaded from.
set -euo pipefail

ROOT=/opt/hyperscape
BIN=$ROOT/helper/hyperscape-helper
RELEASE=${HS_RELEASE:-https://github.com/tibocub/Hyperscape/releases/latest/download}
RAW=${HS_RAW:-https://raw.githubusercontent.com/tibocub/Hyperscape/main}
NAME=hyperscape
HOME_DIR=/var/lib/hyperscape # the user's: its config (~/.config) and engine folder (~/.local/share)

if [ "$(id -u)" != 0 ]; then echo "Run it with sudo." >&2; exit 1; fi

# --purge: list the helper's data (`purge --helper`); --purge --yes deletes it with the services stopped, then starts
# them again: a fresh identity, the same I2P address. More options pass through (--all).
if [ "${1:-}" = --purge ]; then
  shift
  purge () { sudo -u "$NAME" -H "$BIN" purge --helper "$@"; }
  if [[ " $* " != *" --yes "* ]]; then purge "$@"; exit; fi
  units=hyperscape-helper
  if systemctl cat hyperscape-seed >/dev/null 2>&1; then units="$units hyperscape-seed"; fi
  systemctl stop $units
  status=0
  purge "$@" || status=$?
  systemctl start $units
  exit $status
fi
if [ "$(uname -m)" != x86_64 ]; then echo "The helper binary is for x86_64, not $(uname -m)." >&2; exit 1; fi
if ! command -v curl >/dev/null; then apt-get update && apt-get install -y curl; fi

if ! id "$NAME" >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "$HOME_DIR" --shell /usr/sbin/nologin "$NAME"
fi
mkdir -p "$ROOT/helper"
chown -R "$NAME:$NAME" "$ROOT/helper" # the service replaces its own binary
as () { sudo -u "$NAME" -H "$@"; }

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
chmod 755 "$tmp"
curl -fL --retry 3 -o "$tmp/helper" "$RELEASE/Hyperscape-Helper-Linux"
chmod 755 "$tmp/helper"
new=$(as "$tmp/helper" check) || { echo "The downloaded helper does not run here: nothing changed." >&2; exit 1; }
# the one installed may be ahead of the release (it updates from Pear): never go back
old=""
if [ -x "$BIN" ]; then old=$(as "$BIN" check || true); fi
if [ -z "$old" ] || [ "$(printf '%s\n' "${old% *}" "${new% *}" | sort -V | tail -1)" != "${old% *}" ]; then
  install -o "$NAME" -g "$NAME" -m 755 "$tmp/helper" "$BIN"
  echo "Helper ${new% *} installed."
else
  echo "Helper ${old% *} is already installed."
fi

curl -fsSL --retry 3 -o "$tmp/hyperscape-helper.service" "$RAW/scripts/hyperscape-helper.service"
install -m 644 "$tmp/hyperscape-helper.service" /etc/systemd/system/hyperscape-helper.service
systemctl daemon-reload
systemctl enable hyperscape-helper
systemctl restart hyperscape-helper

LINK=$(curl -fsSL --retry 3 "$RAW/package.json" | sed -n 's/^ *"upgrade": *"\([^"]*\)".*/\1/p')
if [[ ! "$LINK" =~ ^pear://[a-z0-9]+$ ]]; then
  echo "No release channel in package.json ($LINK): the release seeder is not installed." >&2
elif command -v pear >/dev/null || command -v npm >/dev/null; then
  command -v pear >/dev/null || npm i -g pear --no-audit --no-fund
  as pear help >/dev/null || true # its first run downloads Pear itself into the user's home; seed's log shows a failure
  echo "HB_RELEASE_LINK=$LINK" > /etc/default/hyperscape-seed
  curl -fsSL --retry 3 -o "$tmp/hyperscape-seed.service" "$RAW/scripts/hyperscape-seed.service"
  install -m 644 "$tmp/hyperscape-seed.service" /etc/systemd/system/hyperscape-seed.service
  systemctl daemon-reload
  systemctl enable hyperscape-seed
  systemctl restart hyperscape-seed
  echo "The release seeder runs ($LINK). Its log: journalctl -u hyperscape-seed -f"
else
  echo "No release seeder: it is optional and needs Node's npm (docs/helper.md)."
fi

echo
echo "The helper runs. Its log: journalctl -u hyperscape-helper -f"
echo "Its config: $HOME_DIR/.config/hyperscape-helper.conf (written at its first start; read again on change)"
echo "Join a circle: add a line  join = hg:...  there (sudo -u $NAME nano <that file>)"
if [ -d "$ROOT/Hyperscape" ]; then echo "The git clones of the earlier install in $ROOT are no longer used: you can delete them."; fi
