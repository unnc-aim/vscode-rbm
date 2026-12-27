#!/usr/bin/env bash
# A stand-in for rbm, for the harness of the extension (harness.mjs beside
# it): it notes every call with the directory, the arguments and whether sudo's
# helper and a password were in the environment (never what the password is),
# and answers as the CLI would. Nothing on the machine is touched.
#
#   rbm      takes --json, --list and --yes
#   rbm-old  the same without --json, as the release 0.1.0
#
# The harness writes a copy of this file for each of the two, with __CALLS__
# replaced by the path of the log.
log="${RBM_FAKE_LOG:-__CALLS__}"
old=0
case "$0" in *rbm-old) old=1 ;; esac
[ "$1" = "--color" ] && shift 2
note() {
  printf '%s\t%s\t%s\t%s\n' "$PWD" "$*" \
    "${SUDO_ASKPASS:+askpass}${RBM_SUDO_PASSWORD:+ password}" "$(id -un)" >> "$log"
}
note "$@"
# What needs root is run again through sudo, as rbm does: sudo asks through the helper.
root() {
  [ "$(id -u)" = 0 ] && return 0
  [ -n "$SUDO_ASKPASS" ] && "$SUDO_ASKPASS" >/dev/null 2>&1
  if [ "${RBM_SUDO_PASSWORD:-}" = "right" ]; then return 0; fi
  echo "sudo: 1 incorrect password attempt" >&2
  echo "error: needs root, elevating" >&2
  return 101
}
for refused in ${RBM_FAKE_FAIL:-}; do
  if [ "$1" = "$refused" ]; then
    echo "error: $1 is refused by the fake" >&2
    exit 101
  fi
done
case "$*" in
  "--version")
    echo "rbm 0.1.0"
    ;;
  "status --help")
    echo "Usage: rbm status [OPTIONS] [SERVICE]..."
    if [ "$old" = 0 ]; then
      echo "      --json           Print the services as one JSON document, for a tool to read"
    fi
    ;;
  "status --json" | "status --json "*)
    if [ "$old" = 1 ]; then
      echo "error: unexpected argument '--json' found" >&2
      exit 101
    fi
    # What the one service is doing may be said otherwise for a check: RBM_FAKE_STATE, RBM_FAKE_NAME.
    name=${RBM_FAKE_NAME:-talker}
    state=${RBM_FAKE_STATE:-active}
    sub=running
    file_state=enabled
    hint=null
    active=1
    inactive=0
    failed=0
    changing=0
    case "$state" in
      inactive) sub=dead; active=0; inactive=1 ;;
      failed) sub=failed; active=0; failed=1 ;;
      changing) sub=activating; active=0; changing=1 ;;
      # A unit that is not installed: nothing to start, and rbm apply is what it takes.
      missing) sub=null; file_state=null; hint='"run `rbm apply`"'; active=0; inactive=1 ;;
    esac
    if [ "${PWD##*/}" = "a" ]; then
      name=driver
      state=inactive
      sub=null
      active=0
      inactive=1
    fi
    cat <<JSON
{
  "summary": { "services": 1, "active": $active, "inactive": $inactive, "failed": $failed, "changing": $changing },
  "workspace": "$PWD",
  "services": [
    {
      "name": "$name",
      "unit": "$name.service",
      "from": "$PWD/rbm.toml",
      "description": null,
      "command": "ros2 run demo_nodes_cpp $name",
      "state": "$state",
      "sub_state": $([ "$sub" = null ] && echo null || echo "\"$sub\""),
      "unit_file_state": $([ "$file_state" = null ] && echo null || echo "\"$file_state\""),
      "start": "auto",
      "stop": "auto",
      "enable": true,
      "requires": [],
      "hint": $hint
    }
  ],
  "workspaces": []
}
JSON
    ;;
  "add --list" | "add --list --external")
    if [ "$old" = 1 ]; then
      echo "error: unexpected argument '--list' found" >&2
      exit 101
    fi
    cat <<JSON
{
  "workspace": "$PWD",
  "file": "$PWD/rbm.toml",
  "missing": [],
  "packages": [
    {
      "name": "referee",
      "external": false,
      "ways": [
        {
          "how": "launch",
          "target": "referee_launch.py",
          "command": "ros2 launch referee referee_launch.py",
          "name": "referee",
          "description": "referee",
          "in_file": false,
          "source_scripts": null,
          "arguments": [
            { "name": "serial_port", "default": "/dev/ttyUSB0", "description": "The serial port" }
          ],
          "error": null,
          "config_files": []
        }
      ]
    }
  ]
}
JSON
    ;;
  "logs "* | "--help" | "status")
    if [ "$1" = "logs" ]; then
      echo "Dec 26 00:00:00 host $2[1]: a line of the fake journal"
      echo "Dec 26 00:00:01 host $2[1]: another line of the fake journal"
      # As a process that follows a journal does: it ends on the interrupt, at once.
      trap 'kill "$sleeper" 2>/dev/null; exit 0' INT TERM
      sleep 20 &
      sleeper=$!
      wait "$sleeper"
    else
      echo "the fake rbm says: $*"
    fi
    ;;
  "apply" | "install" | "uninstall" | "prune" | "enable "* | "disable "* | "init" | "submodule "* | "add "* | "set "* | "build")
    case "$*" in apply) root || exit $? ;; esac
    echo "the fake rbm did: $*"
    ;;
  *)
    echo "the fake rbm did: $*"
    ;;
esac
