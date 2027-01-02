#!/usr/bin/env bash
# A stand-in for rbm, for the harness of the extension (harness.mjs beside
# it): it notes every call with the directory, the arguments and whether sudo's
# helper and a password were in the environment (never what the password is),
# and answers as the CLI would. Nothing on the machine is touched.
#
#   rbm      the CLI as 0.1.2 says
#   rbm-old  one of 0.1.0, without --json
#
# What the one service is doing may be said otherwise for a check:
#   RBM_FAKE_STATE   active, inactive, failed, changing, missing or restarting
#   RBM_FAKE_NAME    its name
#   RBM_FAKE_HEALTH  what its health check came to: healthy, starting or
#                    unhealthy; none where the variable is not set
#   RBM_FAKE_BUILT   set to 0 for a workspace that is not built
#   RBM_FAKE_MACHINE set to 1 for a shell that reads the defaults of colcon
#                    from the file of the machine, which only --global writes
#   RBM_FAKE_UNSETTLED  set to 1 for an apply after which a service did not stay up
#   RBM_FAKE_FAIL    the verbs that are refused
#   RBM_FAKE_LATEST  the release newer than the one that runs, which a dry run
#                    of an upgrade plans; `package` for a rbm that did not come
#                    from the installer, which says so and does not tell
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
# A backtick, for the words of rbm in what it says: one written out would run a command in the heredoc.
tick=$(printf '\140')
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
    if [ "$old" = 1 ]; then echo "rbm 0.1.0"; else echo "rbm 0.1.2"; fi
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
    # What the one service is doing may be said otherwise for a check: RBM_FAKE_STATE, RBM_FAKE_NAME, RBM_FAKE_HEALTH.
    name=${RBM_FAKE_NAME:-talker}
    state=${RBM_FAKE_STATE:-active}
    sub='"running"'
    active_state='"active"'
    file_state='"enabled"'
    up=312
    restarts=0
    result='"success"'
    ended=null
    hint=null
    active=1
    inactive=0
    failed=0
    restarting=0
    changing=0
    case "$state" in
      inactive) sub='"dead"'; active_state='"inactive"'; active=0; inactive=1; up=null ;;
      failed)
        sub='"failed"'; active_state='"failed"'; active=0; failed=1; up=null
        restarts=3; result='"exit-code"'; ended='{"status": 3}'
        hint="\"exit status 3, restarted 3 times · rbm logs $name\""
        ;;
      changing) sub='"activating"'; active_state='"activating"'; active=0; changing=1; up=null ;;
      # Started again by the manager, among the failed as rbm counts it; its last run was cut short.
      restarting)
        sub='"auto-restart"'; active_state='"activating"'; active=0; failed=1; restarting=1; up=4
        restarts=15; result='"signal"'; ended='{"signal": "9"}'
        ;;
      # A unit that is not installed: nothing to start, and rbm apply is what it takes.
      missing)
        sub=null; active_state=null; file_state=null; up=null; restarts=null; result=null
        hint="\"run ${tick}rbm apply${tick}\""; active=0; inactive=1
        ;;
    esac
    health=null
    case "${RBM_FAKE_HEALTH:-}" in
      healthy) health='{"status": "healthy", "failing": [], "failures": 0}' ;;
      starting) health='{"status": "starting", "failing": [], "failures": 0}' ;;
      unhealthy)
        health='{"status": "unhealthy", "failing": ["the line '"${tick}"'EtherCAT connected'"${tick}"' is not in the log"], "failures": 2}'
        hint='"the line '"${tick}"'EtherCAT connected'"${tick}"' is not in the log · rbm logs '"$name"'"'
        ;;
    esac
    load='"loaded"'
    if [ "${PWD##*/}" = "a" ]; then
      name=driver
      state=inactive
      sub='"dead"'
      active_state='"inactive"'
      active=0
      inactive=1
      up=null
    fi
    if [ "$state" = missing ]; then load=null; fi
    cat <<JSON
{
  "summary": { "services": 1, "active": $active, "inactive": $inactive, "failed": $failed, "restarting": $restarting, "changing": $changing },
  "workspace": "$PWD",
  "services": [
    {
      "name": "$name",
      "unit": "$name.service",
      "from": "$PWD/rbm.toml",
      "description": null,
      "command": "ros2 run demo_nodes_cpp $name",
      "state": "$state",
      "sub_state": $sub,
      "active_state": $active_state,
      "load_state": $load,
      "unit_file_state": $file_state,
      "active_for_seconds": $up,
      "restarts": $restarts,
      "result": $result,
      "exit": $ended,
      "start": "auto",
      "stop": "auto",
      "enable": true,
      "requires": [],
      "health": $health,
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
    # Whether the workspace is built: RBM_FAKE_BUILT.
    built=true
    [ "${RBM_FAKE_BUILT:-}" = 0 ] && built=false
    cat <<JSON
{
  "workspace": "$PWD",
  "file": "$PWD/rbm.toml",
  "built": $built,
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
        },
        {
          "how": "run",
          "target": "referee_node",
          "command": "ros2 run referee referee_node",
          "name": "referee_node",
          "description": "Referee node",
          "in_file": false,
          "source_scripts": null,
          "arguments": [],
          "error": null,
          "config_files": ["config/referee.yaml", "config/referee_slow.yaml"]
        }
      ]
    }
  ]
}
JSON
    ;;
  "doctor --json")
    if [ "$old" = 1 ]; then
      echo "error: unrecognized subcommand 'doctor'" >&2
      exit 101
    fi
    # As the checks come out with an error: the document, then 101.
    cat <<'JSON'
{
  "summary": { "checks": 5, "ok": 3, "warnings": 1, "errors": 1 },
  "checks": [
    { "name": "manager", "status": "ok", "message": "systemd 255 is running", "help": null },
    { "name": "ros", "status": "ok", "message": "ROS 2 Jazzy at /opt/ros/jazzy", "help": null },
    { "name": "commands", "status": "warning", "message": "1 command of the services is not on this machine", "help": "build the workspace for a package of its own, or source the ROS that has the rest" },
    { "name": "talker.service", "status": "error", "message": "talker.service is not installed: its unit file is missing", "help": "run `rbm apply`" },
    { "name": "variables", "status": "ok", "message": "no variable of the services is unset", "help": null }
  ]
}
JSON
    exit 101
    ;;
  "set colcon")
    # What the defaults of colcon build say now, as rbm prints it: the file, then each option as it would be typed to set it.
    if [ "${RBM_FAKE_MACHINE:-}" = 1 ]; then
      echo "/etc/colcon/defaults.yaml"
    else
      echo "$HOME/.colcon/defaults.yaml"
    fi
    echo "  --symlink-install"
    echo "  --parallel-workers 4"
    echo "  --event-handlers console_direct+ console_cohesion-"
    echo "  --option cmake-clean-cache on"
    ;;
  "set colcon --"*)
    # A shell pointed at the file of the machine: the user's own is refused, as rbm does, and only --global writes.
    if [ "${RBM_FAKE_MACHINE:-}" = 1 ] && [ "$3" != "--global" ]; then
      echo "error: this shell reads the defaults of the machine from /etc/colcon/defaults.yaml" >&2
      echo "help: run ${tick}rbm set colcon --global${tick}, or point COLCON_DEFAULTS_FILE at a file of your own" >&2
      exit 101
    fi
    echo "the fake rbm did: $*"
    ;;
  "set catkin")
    # What the configuration of catkin says now, as rbm prints it; nothing where catkin has not initialized the workspace.
    if [ -d "$PWD/.catkin_tools" ]; then
      echo "$PWD/.catkin_tools/profiles/default/config.yaml"
      echo "  --install"
      echo "  --cmake-args -DCMAKE_BUILD_TYPE=Release"
    else
      echo "no configuration of catkin in $PWD"
    fi
    ;;
  "build" | "build "*)
    # The tool follows the workspace, as in rbm: catkin where catkin_tools initialized it, colcon anywhere else.
    echo "Building ${2:-every package} in $PWD" >&2
    if [ -d "$PWD/.catkin_tools" ]; then
      echo "the fake rbm did: catkin build --no-deps ${2:-}"
    else
      echo "the fake rbm did: colcon build --packages-select ${2:-}"
    fi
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
  "upgrade --dry-run")
    # What rbm says of a dry run, which needs no root: RBM_FAKE_LATEST planned, or nothing to upgrade.
    if [ "$old" = 1 ]; then
      echo "error: unrecognized subcommand 'upgrade'" >&2
      exit 101
    fi
    echo "    Checking rbm 0.1.2 against the latest release" >&2
    case "${RBM_FAKE_LATEST:-}" in
      "") echo "note: nothing to upgrade: rbm 0.1.2 is the latest release" >&2 ;;
      package)
        echo "error: $0 is not where the installer of rbm puts it" >&2
        echo "help: upgrade it as it was installed: by its package manager, or by running install.sh again" >&2
        exit 101
        ;;
      *) echo "    Planned    update of rbm 0.1.2 to $RBM_FAKE_LATEST at /usr/local/bin/rbm" >&2 ;;
    esac
    ;;
  "apply" | "upgrade" | "set wsl")
    root || exit $?
    # RBM_FAKE_UNSETTLED: everything written and started, and a service did not stay up. Each is said with a warning, then counted in the error, and rbm ends with 101.
    if [ "$1" = apply ] && [ "${RBM_FAKE_UNSETTLED:-}" = 1 ]; then
      echo "warning: talker.service did not stay up: exited with status 3, restarting" >&2
      echo "Finished 1 started, 1 did not stay up, 0 installed on demand, 0 kept running" >&2
      echo "error: 1 service did not stay up" >&2
      echo "help: see what it wrote with ${tick}rbm logs talker${tick}" >&2
      exit 101
    fi
    echo "the fake rbm did: $*"
    ;;
  "install" | "uninstall" | "prune" | "enable "* | "disable "* | "init" | "init "* | "submodule "* | "add "* | "set "*)
    echo "the fake rbm did: $*"
    ;;
  *)
    echo "the fake rbm did: $*"
    ;;
esac
