#!/usr/bin/env bash
# The loop of developing the extension: package it, install the package where
# the extension runs, and have every open window take the new build.
#
#   scripts/dev.sh                  this machine
#   scripts/dev.sh host HOST [DIR]  a machine reached over ssh, as Remote-SSH does
#   scripts/dev.sh logs [HOST]      the newest log of the extension, followed as it grows
#   scripts/dev.sh status [HOST]    which build is installed, and whether a window is open
#
# The extension runs where the folder of the window is (`extensionKind:
# workspace`), over Remote-SSH on the server. So the package is installed on
# the machine the services run on, which `host` names, and F5 is for a window
# on the machine the sources are on. `DIR` is the folder the window opens when
# none is open on the host; it needs the `code` of a desktop VS Code here.
#
# A window that runs a build of this extension is not reloaded by hand: the
# extension watches ~/.config/vscode-rbm/dev-reload (src/dev/reload.ts), and
# the marker written here holds the sha256 of the package.json that was
# installed. The one of the running build means that code alone changed, and
# the extension host restarts; another means that commands or menus changed,
# and the window reloads. The first build on a machine has nothing watching
# yet: reload its window by hand, once.
#
# VS Code is looked for on the machine named. The vscode-server comes first:
# the extensions of a window over Remote-SSH are its, whichever `code` is
# installed beside it, and its command line needs no window to be open. Where
# there is none, `code` is the command of a desktop installation. Runs with
# bash 3.2, the one of macOS.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ID="unnc-aim.vscode-rbm"
DATA="vscode-rbm"
# The package and the hash of the manifest in it, once packaged.
VSIX=""
HASH=""
# What the install found on the machine: a window connected, open or none; and
# whether no build of the extension was there before.
WINDOW=""
FIRST=""
# A machine the commands run on: empty for this one, a name of ~/.ssh/config otherwise.
HOST=""

usage() {
  echo "usage: $0" >&2
  echo "       $0 host HOST [DIR]" >&2
  echo "       $0 logs [HOST]" >&2
  echo "       $0 status [HOST]" >&2
  exit 2
}

fail() {
  echo "error: $*" >&2
  exit 1
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

# Run a script on the machine, with the arguments after it. bash reads the
# script from stdin, so the shell the user logs in with there plays no part,
# and the arguments travel as they are.
on_machine() {
  local script="$1"
  shift
  if [ -n "$HOST" ]; then
    ssh -o IdentitiesOnly=yes "$HOST" bash -s -- "$@"
  else
    bash -s -- "$@"
  fi <<CODE
$script
CODE
}

# ── the scripts that run on the machine ─────────────────────────────────────

# Install the package. Arguments: the package, absolute or named in the home
# directory of the machine; the size it must have arrived with; the identifier;
# and the commit of the VS Code the client runs, to prefer its server, empty
# when unknown. Ends with three lines: how it was installed, whether a window
# is connected, and whether no build was there before. An error is a line of
# its own, on the standard output, which the script here reads.
read -r -d '' INSTALL <<'END' || true
set -euo pipefail
size="$2" id="$3" want="$4"
home="$(cd ~ && pwd)"
# A package that is only named is in the home directory of the machine, where it was uploaded.
case "$1" in /*) vsix="$1" ;; *) vsix="$home/$1" ;; esac
[ -f "$vsix" ] || { echo "ERROR: the package did not arrive"; exit 1; }
got="$(wc -c < "$vsix" | tr -d ' ')"
[ "$got" = "$size" ] || { echo "ERROR: the package arrived incomplete: $got of $size bytes"; exit 1; }
# The vscode-server of the machine comes first: the extensions of a window over
# Remote-SSH are its, whichever `code` is installed beside it, and it needs no
# window to be open. A desktop VS Code is reached through its command.
server=""
if [ -n "$want" ] && [ -x "$home/.vscode-server/cli/servers/Stable-$want/server/node" ]; then
  server="$home/.vscode-server/cli/servers/Stable-$want/server"
else
  # The newest server: the extensions are one directory for all of them.
  for candidate in "$home"/.vscode-server/cli/servers/Stable-*/server; do
    [ -x "$candidate/node" ] && [ -f "$candidate/out/server-main.js" ] || continue
    if [ -z "$server" ] || [ "$candidate" -nt "$server" ]; then server="$candidate"; fi
  done
fi
if [ -n "$server" ]; then
  cli=("$server/node" "$server/out/server-main.js")
  how="the vscode-server in $server"
elif command -v code >/dev/null 2>&1; then
  cli=(code)
  how="the command code"
else
  echo "ERROR: no VS Code on $(hostname): neither a vscode-server nor code"
  exit 1
fi
list() { "${cli[@]}" --list-extensions --show-versions 2>/dev/null | grep "^$id@" || true; }
before="$(list)"
"${cli[@]}" --install-extension "$vsix" --force >/dev/null
after="$(list)"
[ -n "$after" ] || { echo "ERROR: $id is not among the extensions after the install"; exit 1; }
# What was uploaded does not stay on the machine.
case "$1" in /*) ;; *) rm -f "$vsix" ;; esac
if pgrep -f "vscode-server.*server-main" >/dev/null 2>&1; then window=open; else window=none; fi
echo "installed: $after"
echo "how=$how"
echo "window=$window"
[ -n "$before" ] || echo "first=yes"
END

# Write the marker the running extension watches. Arguments: the directory of
# the extension under the configuration directory, and the hash of the package.json installed.
read -r -d '' MARK <<'END' || true
set -euo pipefail
case "${XDG_CONFIG_HOME:-}" in /*) ;; *) unset XDG_CONFIG_HOME ;; esac
dir="${XDG_CONFIG_HOME:-$HOME/.config}/$1"
mkdir -p "$dir"
printf '%s' "$2" >"$dir/dev-reload.new"
mv -f "$dir/dev-reload.new" "$dir/dev-reload"
echo "$dir/dev-reload"
END

# The newest log of the extension's output channel, the extension host's own
# where there is none, followed as it grows. The channels are kept under the
# logs of the server of a remote machine, or of a desktop VS Code.
read -r -d '' LOGS <<'END' || true
set -euo pipefail
shopt -s nullglob
id="$1"
logs=("$HOME"/.vscode-server/data/logs/*/exthost*/"$id"/RBM.log
  "$HOME"/.config/Code/logs/*/window*/exthost*/"$id"/RBM.log
  "$HOME/Library/Application Support/Code/logs/"*/window*/exthost*/"$id"/RBM.log)
if [ ${#logs[@]} -eq 0 ]; then
  logs=("$HOME"/.vscode-server/data/logs/*/remoteexthost.log)
fi
[ ${#logs[@]} -gt 0 ] || { echo "ERROR: no log of $id on this machine yet: one is written when a window with the extension opens" >&2; exit 1; }
newest="${logs[0]}"
for candidate in "${logs[@]}"; do
  if [ "$candidate" -nt "$newest" ]; then newest="$candidate"; fi
done
echo "==> $newest"
tail -n 60 -f "$newest"
END

# Which builds are installed, and whether a window is connected.
read -r -d '' STATUS <<'END' || true
set -euo pipefail
id="$1"
found=no
for directory in "$HOME"/.vscode-server/extensions/"$id"-* "$HOME"/.vscode/extensions/"$id"-*; do
  [ -d "$directory" ] || continue
  echo "$(basename "$directory")  in $(dirname "$directory")"
  found=yes
done
[ "$found" = yes ] || echo "not installed on $(hostname)"
if pgrep -f "vscode-server.*server-main" >/dev/null 2>&1; then echo "a window is connected"; else echo "no window is connected"; fi
END

# ── here ────────────────────────────────────────────────────────────────────

# What the machine said, as the lines of the install end. A line that starts
# with ERROR fails, and so does an exit other than zero that said nothing.
# Ends with what the windows of the machine do with the new build.
report() {
  local machine="$1" output="$2" status="${3:-0}" line
  WINDOW="" FIRST=no
  while read -r line; do
    case "$line" in
      ERROR:*) fail "$machine: ${line#ERROR: }" ;;
      installed:*) echo "    $line" ;;
      how=*) echo "    through ${line#how=}" ;;
      window=*) WINDOW="${line#window=}" ;;
      first=yes) FIRST=yes ;;
      *) echo "    $line" ;;
    esac
  done <<<"$output"
  [ "$status" = 0 ] || fail "$machine: exit $status"
  if [ "$FIRST" = yes ]; then echo "    the first build on $machine"; fi
  if [ "$WINDOW" != open ]; then
    echo "    no window is connected: the next one to open runs the new build"
  elif [ "$FIRST" = yes ]; then
    # Nothing of this extension runs in it, so nothing watches the marker.
    echo "    a window is connected, and nothing watches the marker in it: reload it by hand, once"
  else
    echo "    a window is connected: it takes the new build within a few seconds"
  fi
}

package() {
  local name version packaged
  name="$(node -p "require('$ROOT/package.json').name")"
  version="$(node -p "require('$ROOT/package.json').version")"
  VSIX="$ROOT/$name-$version.vsix"
  echo "==> package"
  # `vsce package` builds first, as `vscode:prepublish` says.
  if ! packaged="$(cd "$ROOT" && pnpm run package 2>&1)"; then
    echo "$packaged" | tail -n 20 >&2
    fail "packaging failed"
  fi
  [ -f "$VSIX" ] || fail "packaging produced no $(basename "$VSIX")"
  echo "    $(basename "$VSIX"), $(wc -c < "$VSIX" | tr -d ' ') bytes"
  # vsce packages package.json as it is in the tree.
  HASH="$(sha256_of "$ROOT/package.json")"
}

# The commit of the VS Code the client here runs, when there is one: its server is preferred on a host.
client_commit() {
  local commit
  command -v code >/dev/null 2>&1 || return 0
  commit="$(code --version 2>/dev/null | sed -n 2p || true)"
  case "$commit" in
    *[!0-9a-f]* | '') return 0 ;;
  esac
  echo "$commit"
}

here() {
  package
  local size marker output status=0
  size="$(wc -c < "$VSIX" | tr -d ' ')"
  echo "==> install"
  output="$(on_machine "$INSTALL" "$VSIX" "$size" "$ID" "$(client_commit)")" || status=$?
  report "this machine" "$output" "$status"
  echo "==> marker"
  marker="$(on_machine "$MARK" "$DATA" "$HASH")" || fail "the marker could not be written"
  echo "    $marker"
}

host() {
  [ -n "${2:-}" ] || usage
  HOST="$2"
  package
  local size remote_vsix marker output status=0
  size="$(wc -c < "$VSIX" | tr -d ' ')"
  remote_vsix=vscode-rbm-dev.vsix
  echo "==> upload to $HOST"
  # $HOME is the one of the host: it expands there.
  # shellcheck disable=SC2016
  ssh -o IdentitiesOnly=yes "$HOST" "cat > \$HOME/$remote_vsix" <"$VSIX"
  echo "    $size bytes"
  echo "==> install on $HOST"
  output="$(on_machine "$INSTALL" "$remote_vsix" "$size" "$ID" "$(client_commit)")" || status=$?
  report "$HOST" "$output" "$status"
  echo "==> marker"
  marker="$(on_machine "$MARK" "$DATA" "$HASH")" || fail "the marker could not be written"
  echo "    $marker"
  if [ "$WINDOW" != open ]; then
    if [ -n "${3:-}" ] && command -v code >/dev/null 2>&1; then
      echo "==> open a window"
      code --remote "ssh-remote+$HOST" "$3"
    else
      echo "    open one, or name the folder to open: $0 host $HOST DIR"
    fi
  fi
}

case "${1:-}" in
  "") here ;;
  host) host "$@" ;;
  logs)
    [ -z "${3:-}" ] || usage
    HOST="${2:-}"
    on_machine "$LOGS" "$ID"
    ;;
  status)
    [ -z "${3:-}" ] || usage
    HOST="${2:-}"
    if [ -n "$HOST" ]; then echo "== $HOST"; else echo "== this machine"; fi
    on_machine "$STATUS" "$ID"
    ;;
  -h | --help)
    awk 'NR > 1 && /^set -e/ { exit } NR > 1 { sub(/^#( |$)/, ""); print }' "$0"
    ;;
  *) usage ;;
esac
