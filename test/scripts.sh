#!/usr/bin/env bash
# The scripts of the repository against stand-ins for everything that would
# touch a real VS Code: a fake home with the layout of a vscode-server whose
# node is a script, a fake pgrep, code and ssh. Nothing is installed for real.
#
#   bash test/scripts.sh     from anywhere; runs on Linux and on macOS
set -uo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(node -p "require('$REPO/package.json').version")"
NODE="$(command -v node)"
# The tools of this machine, without the directory of a real `code`, which the
# case without VS Code must not find. ssh and pgrep are stand-ins in every case.
skip="$(dirname "$(command -v code 2>/dev/null || true)")"
TOOLS=""
oldifs="$IFS"
IFS=:
for directory in $PATH; do
  [ "$directory" = "$skip" ] || TOOLS="${TOOLS:+$TOOLS:}$directory"
done
IFS="$oldifs"
S="$(mktemp -d "${TMPDIR:-/tmp}/vscode-rbm-dev.XXXXXX")"
H="$S/home"
CALLS="$S/calls.log"
A1111=1111111111111111111111111111111111111111
B2222=2222222222222222222222222222222222222222
C3333=3333333333333333333333333333333333333333
: >"$CALLS"
# What is installed for real, one a line, before anything ran: the run must add none.
REAL=""
for d in "$HOME"/.vscode-server/extensions/unnc-aim.vscode-rbm-* "$HOME"/.vscode/extensions/unnc-aim.vscode-rbm-*; do
  [ -d "$d" ] && REAL="${REAL:+$REAL
}$d"
done

server() { # server COMMIT [with-node]
  local dir="$H/.vscode-server/cli/servers/Stable-$1/server"
  mkdir -p "$dir/out"
  [ "${2:-yes}" = no ] || stub "$dir/node"
  echo "{}" >"$dir/out/server-main.js"
}
mkdir -p "$S/here-bin" "$S/host-bin" "$H"
# A node that stands for the one of a vscode-server is put where it is looked for.
stub() { sed "s|@NODE@|$NODE|g" "$S/node-template" >"$1"; chmod +x "$1"; }

cat >"$S/node-template" <<'END'
#!/usr/bin/env bash
# The node of a vscode-server, running its command line: what it is asked is
# noted, and an install unpacks the manifest alone. Anything else is the real node.
case "$1" in *server-main.js) ;; *) exec "@NODE@" "$@" ;; esac
echo "server-cli $*" >>"$FAKE_CALLS"
ext="$HOME/.vscode-server/extensions"
case "$2" in
  --list-extensions)
    for d in "$ext"/unnc-aim.vscode-rbm-*; do
      [ -d "$d" ] || continue
      echo "unnc-aim.vscode-rbm@${d##*-}"
    done
    ;;
  --install-extension)
    vsix="$3"
    [ -f "$vsix" ] || { echo "no such package: $vsix" >&2; exit 1; }
    version="$(unzip -p "$vsix" extension/package.json | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -n 1)"
    mkdir -p "$ext/unnc-aim.vscode-rbm-$version"
    unzip -p "$vsix" extension/package.json >"$ext/unnc-aim.vscode-rbm-$version/package.json"
    echo "(server) Extension 'unnc-aim.vscode-rbm' v$version was successfully installed."
    ;;
  *) echo "the fake server knows no: $*" >&2; exit 1 ;;
esac
END
stub "$S/here-bin/node"
cat >"$S/here-bin/pgrep" <<'END'
#!/usr/bin/env bash
[ "${FAKE_WINDOW:-none}" = open ]
END
chmod +x "$S/here-bin"/*

# The servers after the stand-ins exist: one with a node, an older one with, a newer one without.
server "$A1111"
sleep 1.1
server "$B2222"
server "$C3333" no

# ssh is a stand-in wherever a real one may be on the PATH.
cp "$S/here-bin/pgrep" "$S/host-bin/pgrep"
cat >"$S/host-bin/code" <<'END'
#!/usr/bin/env bash
# code as the script uses it: the client here, whose version is asked, and
# where the home has no vscode-server, a desktop VS Code, which installs
# into ~/.vscode/extensions.
echo "code $*" >>"$FAKE_CALLS"
case "$1" in
  --version) echo "1.100.0"; echo "${FAKE_COMMIT:-2222222222222222222222222222222222222222}" ;;
  --remote) ;;
  --list-extensions)
    for d in "$HOME"/.vscode/extensions/unnc-aim.vscode-rbm-*; do
      [ -d "$d" ] || continue
      echo "unnc-aim.vscode-rbm@${d##*-}"
    done
    ;;
  --install-extension)
    vsix="$2"
    [ -f "$vsix" ] || { echo "no such package: $vsix" >&2; exit 1; }
    version="$(unzip -p "$vsix" extension/package.json | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -n 1)"
    mkdir -p "$HOME/.vscode/extensions/unnc-aim.vscode-rbm-$version"
    unzip -p "$vsix" extension/package.json >"$HOME/.vscode/extensions/unnc-aim.vscode-rbm-$version/package.json"
    echo "Extension 'unnc-aim.vscode-rbm' v$version was successfully installed."
    ;;
  *) echo "the fake code knows no: $*" >&2; exit 1 ;;
esac
END
cat >"$S/host-bin/ssh" <<'END'
#!/usr/bin/env bash
# ssh as the script uses it: an option with its value, the host, then a command.
echo "ssh $*" >>"$FAKE_CALLS"
while [ "${1#-}" != "$1" ]; do
  if [ "$1" = -o ]; then shift 2; else shift; fi
done
shift
if [ $# -eq 1 ]; then exec env HOME="$FAKE_HOME" bash -c "$1"; fi
exec env HOME="$FAKE_HOME" "$@"
END
chmod +x "$S/host-bin"/*
cp "$S/host-bin/ssh" "$S/here-bin/ssh"
chmod +x "$S/here-bin/ssh"

pass=0
fail=0
indented() {
  local line
  while IFS= read -r line; do echo "$1$line"; done <<<"$2"
}
# expect LABEL WANT GOT: what a command printed has WANT in it.
expect() {
  if [[ "$3" == *"$2"* ]]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    echo "FAIL  $1: wanted <$2> in:"
    indented "        " "$3"
  fi
}
# absent LABEL NOT_WANT GOT: what a command printed is without it.
absent() {
  if [[ "$3" == *"$2"* ]]; then
    fail=$((fail + 1))
    echo "FAIL  $1: did not want <$2>"
  else
    pass=$((pass + 1))
  fi
}
# holds LABEL COMMAND...: the command must succeed; lacks: it must fail.
holds() {
  local label="$1"
  shift
  if "$@" >/dev/null 2>&1; then pass=$((pass + 1)); else fail=$((fail + 1)); echo "FAIL  $label"; fi
}
lacks() {
  local label="$1"
  shift
  if "$@" >/dev/null 2>&1; then fail=$((fail + 1)); echo "FAIL  $label"; else pass=$((pass + 1)); fi
}
hash_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$REPO/package.json" | awk '{print $1}'
  else
    shasum -a 256 "$REPO/package.json" | awk '{print $1}'
  fi
}
# Run a command that follows a log for a moment, and give what it printed:
# the command and what it started are stopped together.
for_a_moment() {
  local pid
  set -m
  "$@" &
  pid=$!
  sleep 2
  kill -- "-$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  set +m
}
latest_server="$H/.vscode-server/cli/servers/Stable-$B2222/server"

echo "== here: no code, no window, a build was never installed"
out="$(HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_WINDOW=none bash "$REPO/scripts/dev.sh" 2>&1)" || { code=$?; fail=$((fail + 1)); echo "FAIL  exit $code"; }
indented "    " "$out"
expect "the newest server with a node" "through the vscode-server in $latest_server" "$out"
expect "installed" "installed: unnc-aim.vscode-rbm@$VERSION" "$out"
expect "first build" "the first build on this machine" "$out"
expect "no window" "no window is connected: the next one to open runs the new build" "$out"
marker="$H/.config/vscode-rbm/dev-reload"
holds "the marker holds the hash of package.json" test "$(cat "$marker")" = "$(hash_of)"
lacks "dev-reload.new is left behind" test -e "$H/.config/vscode-rbm/dev-reload.new"
holds "the server was asked to install" grep -qF -- "server-main.js --install-extension $REPO/vscode-rbm-$VERSION.vsix --force" "$CALLS"
lacks "code was run" grep -q "^code " "$CALLS"

echo "== here again: a build is there, a window is open, XDG_CONFIG_HOME names the directory"
out="$(env -u XDG_CONFIG_HOME HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_WINDOW=open XDG_CONFIG_HOME="$H/xdg" bash "$REPO/scripts/dev.sh" 2>&1)"
expect "a window" "a window is connected: it takes the new build within a few seconds" "$out"
absent "no first line" "first build" "$out"
holds "the marker is under XDG_CONFIG_HOME" test "$(cat "$H/xdg/vscode-rbm/dev-reload")" = "$(hash_of)"

echo "== here: a relative XDG_CONFIG_HOME is no directory"
out="$(env -u XDG_CONFIG_HOME HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_WINDOW=open XDG_CONFIG_HOME=relative bash "$REPO/scripts/dev.sh" 2>&1)"
absent "nothing under a relative one" "xdg" "$out"
lacks "a relative XDG_CONFIG_HOME was used" test -e "$H/relative/vscode-rbm/dev-reload"

echo "== here: a desktop VS Code alone"
: >"$CALLS"
out="$(env -u XDG_CONFIG_HOME HOME="$S/desk-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_WINDOW=open bash "$REPO/scripts/dev.sh" 2>&1)"
indented "    " "$out"
expect "through code" "through the command code" "$out"
expect "installed" "installed: unnc-aim.vscode-rbm@$VERSION" "$out"
expect "a window" "a window is connected, and nothing watches the marker in it: reload it by hand, once" "$out"
holds "code was asked to install" grep -qF -- "code --install-extension $REPO/vscode-rbm-$VERSION.vsix --force" "$CALLS"
holds "the marker of the desktop" test "$(cat "$S/desk-home/.config/vscode-rbm/dev-reload")" = "$(hash_of)"

echo "== host: no window, a folder to open"
: >"$CALLS"
out="$(env -u XDG_CONFIG_HOME HOME="$S/dev-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_HOME="$H" FAKE_WINDOW=none bash "$REPO/scripts/dev.sh" host myhost "$S/a dir" 2>&1)"
indented "    " "$out"
expect "uploaded" "==> upload to myhost" "$out"
expect "installed on the host" "installed: unnc-aim.vscode-rbm@$VERSION" "$out"
expect "the server of the client's commit" "through the vscode-server in $latest_server" "$out"
expect "the window opened" "==> open a window" "$out"
holds "the window was opened" grep -q "^code --remote ssh-remote+myhost $S/a dir$" "$CALLS"
lacks "the package stayed on the host" test -e "$H/vscode-rbm-dev.vsix"
holds "the marker on the host" test "$(cat "$marker")" = "$(hash_of)"
lacks "the marker was written here and not on the host" test -e "$S/dev-home/.config/vscode-rbm/dev-reload"

echo "== host: a window is open, and no build was there before"
rm -rf "$H/.vscode-server/extensions/unnc-aim.vscode-rbm-$VERSION"
out="$(HOME="$S/dev-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_HOME="$H" FAKE_WINDOW=open FAKE_COMMIT="$A1111" bash "$REPO/scripts/dev.sh" host myhost 2>&1)"
indented "    " "$out"
expect "the server of the commit given" "through the vscode-server in $H/.vscode-server/cli/servers/Stable-$A1111/server" "$out"
expect "first build on the host" "the first build on myhost" "$out"
expect "by hand" "a window is connected, and nothing watches the marker in it: reload it by hand, once" "$out"
absent "not taken by itself" "it takes the new build" "$out"

echo "== host: a window is open, and a build is there"
out="$(HOME="$S/dev-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_HOME="$H" FAKE_WINDOW=open FAKE_COMMIT="$C3333" bash "$REPO/scripts/dev.sh" host myhost 2>&1)"
indented "    " "$out"
expect "the window takes it" "a window is connected: it takes the new build within a few seconds" "$out"
absent "no first line" "first build" "$out"
# The server of a commit that has none gives way to the newest with a node.
expect "a commit without a server" "through the vscode-server in $latest_server" "$out"
absent "no window opened" "open a window" "$out"

echo "== host: no window and no folder"
out="$(HOME="$S/dev-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_HOME="$H" FAKE_WINDOW=none bash "$REPO/scripts/dev.sh" host myhost 2>&1)"
expect "says to open one" "open one, or name the folder to open" "$out"

echo "== status"
out="$(HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_WINDOW=open bash "$REPO/scripts/dev.sh" status 2>&1)"
indented "    " "$out"
expect "== this machine" "== this machine" "$out"
expect "the build" "unnc-aim.vscode-rbm-$VERSION  in $H/.vscode-server/extensions" "$out"
expect "window" "a window is connected" "$out"
out="$(HOME="$S/dev-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_HOME="$H" FAKE_WINDOW=none bash "$REPO/scripts/dev.sh" status myhost 2>&1)"
expect "== myhost" "== myhost" "$out"
expect "no window" "no window is connected" "$out"
out="$(HOME="$S/nowhere" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" bash "$REPO/scripts/dev.sh" status 2>&1)"
expect "not installed" "not installed on " "$out"

echo "== logs"
out="$(HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" bash "$REPO/scripts/dev.sh" logs 2>&1)"; code=$?
holds "logs without a log exited $code" test "$code" = 1
expect "no log yet" "no log of unnc-aim.vscode-rbm on this machine yet" "$out"
log="$H/.vscode-server/data/logs/20261226T120000/exthost3/unnc-aim.vscode-rbm/RBM.log"
mkdir -p "$(dirname "$log")"
printf 'a line\nanother line\n' >"$log"
out="$(for_a_moment env HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" bash "$REPO/scripts/dev.sh" logs 2>&1)"
expect "the log followed" "==> $log" "$out"
expect "its lines" "a line
another line" "$out"
out="$(for_a_moment env HOME="$S/dev-home" PATH="$S/host-bin:$TOOLS" FAKE_CALLS="$CALLS" FAKE_HOME="$H" bash "$REPO/scripts/dev.sh" logs myhost 2>&1)"
expect "the log of the host" "==> $log" "$out"
# A desktop VS Code on macOS keeps its logs under a path with a space.
mac="$H/Library/Application Support/Code/logs/20261226T130000/window1/exthost/unnc-aim.vscode-rbm/RBM.log"
mkdir -p "$(dirname "$mac")"
sleep 1.1
printf 'from the desktop\n' >"$mac"
out="$(for_a_moment env HOME="$H" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" bash "$REPO/scripts/dev.sh" logs 2>&1)"
expect "the newest, under a space" "==> $mac" "$out"
expect "its line" "from the desktop" "$out"

echo "== no VS Code at all"
out="$(HOME="$S/nowhere" PATH="$S/here-bin:$TOOLS" FAKE_CALLS="$CALLS" bash "$REPO/scripts/dev.sh" 2>&1)"; code=$?
holds "no VS Code: exited $code" test "$code" = 1
expect "says what is missing" "no VS Code on " "$out"
expect "both looked for" "neither a vscode-server nor code" "$out"

echo "== help and misuse"
out="$(bash "$REPO/scripts/dev.sh" --help)"
expect "help" "scripts/dev.sh host HOST [DIR]" "$out"
absent "help stops before the script" "set -euo" "$out"
bash "$REPO/scripts/dev.sh" host >/dev/null 2>&1; code=$?
holds "host without a host exited $code" test "$code" = 2
bash "$REPO/scripts/dev.sh" wat >/dev/null 2>&1; code=$?
holds "an unknown word exited $code" test "$code" = 2

echo "== the real home was left alone"
lacks "a marker is in the real home" test -e "$HOME/.config/vscode-rbm/dev-reload"
lacks "a package is in the real home" test -e "$HOME/vscode-rbm-dev.vsix"
for d in "$HOME"/.vscode-server/extensions/unnc-aim.vscode-rbm-* "$HOME"/.vscode/extensions/unnc-aim.vscode-rbm-*; do
  # One that was there before the run is the machine's own, from the Marketplace.
  if printf '%s\n' "$REAL" | grep -Fxq -- "$d"; then continue; fi
  lacks "the extension is installed for real: $d" test -d "$d"
done

# What the stand-ins were asked, at the end, when something failed.
if [ "$fail" != 0 ]; then indented "    " "$(cat "$CALLS")"; fi
rm -rf "$S"
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
