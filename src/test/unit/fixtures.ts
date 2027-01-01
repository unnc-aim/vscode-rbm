/**
 * Texts and documents the tests read: close to what `rbm init` writes, and to
 * what `rbm` prints with `--json`.
 */

/** What `rbm init` writes, its comments shortened. */
export const EXAMPLE = `# Services of this workspace as systemd units.

# submodules = ["perception", "src/driver_ws"]

[systemd]
unit_dir = "/etc/systemd/system"
wanted_by = "multi-user.target"

[default]
# environment.ROS_DOMAIN_ID = 0                          # tells networks apart
restart = "on-failure"
restart_sec = 3
source_scripts = ["/opt/ros/jazzy/setup.bash", "install/setup.bash"]

# [[services]]
# name = "foxglove-bridge"
# command = "ros2 launch foxglove_bridge foxglove_bridge_launch.xml"
# stop = "manual"
`;

/** The services in a list, an inline table each; the variables in an inline table too. */
export const INLINE = `services = [
  { name = "talker", command = "ros2 run demo_nodes_cpp talker", environment = { ROS_DOMAIN_ID = 7 } },
  { name = "listener", command = "ros2 run demo_nodes_cpp listener", requires = ["talker"] },
]
`;

/** The variables in tables of their own: `[default.environment]`, and one under the last service. */
export const TABLES = `[default]
restart = "always"

[default.environment]
ROS_DOMAIN_ID = 0
RCUTILS_COLORIZED_OUTPUT = "1"

[[services]]
name = "a"
command = "ros2 run a a"

[services.environment]
A_VAR = "x"
`;

/** The variables on dotted lines, as a file met on a robot writes them. */
export const DOTTED = `[default]
environment.ROS_DOMAIN_ID = 0

[[services]]
name = "a"
command = "ros2 run a a"

[[services]]
name = "b"
command = "ros2 run b b"
environment.B_VAR = "y"
`;

/** A service that says what makes it healthy, with keys of the `[Unit]` section; `[apply]` says how long apply waits. */
export const CHECKED = `[systemd]
unit_dir = "/etc/systemd/system"

[apply]
confirm_sec = 5

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
unit.After = "network-online.target"
unit.Wants = ["docker.service"]
healthcheck.test = ["PORT", 8765]
healthcheck.start_period = "10s"
`;

/** A file for launchd: the check as an inline table, the last service with a table of variables under it. */
export const MAC = `[launchd]
plist_dir = "/Library/LaunchDaemons"
log_dir = "/Library/Logs/rbm"

[apply]
confirm_sec = 0

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
restart = "never"
healthcheck = { test = ["LOG", "EtherCAT connected"], interval = "5s" }

[[services]]
name = "listener"
command = "ros2 run demo_nodes_cpp listener"
requires = ["talker"]

[services.environment]
ROS_DOMAIN_ID = 7
`;

/** A service whose check is a table of its own under it. */
export const TABLED = `[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"

[services.healthcheck]
test = ["CMD-SHELL", "curl -f http://localhost:8765/health"]
interval = "30s"
`;

/** What `rbm status --json` printed in a workspace with a submodule, the names changed: a service up and healthy, one that failed, and one whose unit is not installed. */
export const STATUS = `{
  "summary": { "services": 3, "active": 1, "inactive": 1, "failed": 1, "restarting": 0, "changing": 0 },
  "workspace": "/home/rob/robot_ws",
  "services": [
    {
      "name": "talker",
      "unit": "talker.service",
      "from": "/home/rob/robot_ws/rbm.toml",
      "description": "Talks",
      "command": "ros2 run demo_nodes_cpp talker",
      "state": "active",
      "sub_state": "running",
      "active_state": "active",
      "load_state": "loaded",
      "unit_file_state": "enabled",
      "active_for_seconds": 312,
      "restarts": 0,
      "result": "success",
      "exit": null,
      "start": "auto",
      "stop": "auto",
      "enable": true,
      "requires": [],
      "health": { "status": "healthy", "failing": [], "failures": 0 },
      "hint": null
    },
    {
      "name": "listener",
      "unit": "listener.service",
      "from": "/home/rob/robot_ws/rbm.toml",
      "description": "Listens",
      "command": "ros2 run demo_nodes_cpp listener",
      "state": "failed",
      "sub_state": "failed",
      "active_state": "failed",
      "load_state": "loaded",
      "unit_file_state": "enabled",
      "active_for_seconds": null,
      "restarts": 3,
      "result": "exit-code",
      "exit": { "status": 3 },
      "start": "auto",
      "stop": "auto",
      "enable": true,
      "requires": ["talker.service"],
      "health": { "status": "unhealthy", "failing": ["the line \`EtherCAT connected\` is not in the log"], "failures": 2 },
      "hint": "the line \`EtherCAT connected\` is not in the log, exit status 3, restarted 3 times · rbm logs listener"
    },
    {
      "name": "talker",
      "unit": "talker.service",
      "from": "/home/rob/robot_ws/src/a/rbm.toml",
      "description": null,
      "command": "ros2 run demo_nodes_cpp talker --ros-args -r __node:=a",
      "state": "missing",
      "sub_state": null,
      "active_state": null,
      "load_state": null,
      "unit_file_state": null,
      "active_for_seconds": null,
      "restarts": null,
      "result": null,
      "exit": null,
      "start": "manual",
      "stop": "auto",
      "enable": true,
      "requires": [],
      "health": null,
      "hint": "run \`rbm apply\`"
    }
  ],
  "workspaces": [
    {
      "directory": "/home/rob/robot_ws",
      "file": "/home/rob/robot_ws/rbm.toml",
      "own": true,
      "submodules": [
        { "path": "src/a", "directory": "/home/rob/robot_ws/src/a", "state": "workspace" }
      ]
    },
    {
      "directory": "/home/rob/robot_ws/src/a",
      "file": "/home/rob/robot_ws/src/a/rbm.toml",
      "own": false,
      "submodules": []
    }
  ]
}`;

/** What `rbm doctor --json` printed in a workspace whose units are not installed, the names changed; it exits with 101 then. */
export const DOCTOR = `{
  "summary": { "checks": 6, "ok": 3, "warnings": 1, "errors": 2 },
  "checks": [
    {
      "name": "manager",
      "status": "ok",
      "message": "systemd 255 is running",
      "help": null
    },
    {
      "name": "ros",
      "status": "ok",
      "message": "ROS 2 Jazzy at /opt/ros/jazzy",
      "help": null
    },
    {
      "name": "commands",
      "status": "warning",
      "message": "0 of 2 commands found after sourcing; not found: ros2 run demo_nodes_cpp talker; ros2 run demo_nodes_cpp listener",
      "help": "build the workspace for a package of its own, or source the ROS that has the rest"
    },
    {
      "name": "talker.service",
      "status": "error",
      "message": "talker.service is not installed: its unit file is missing",
      "help": "run \`rbm apply\`"
    },
    {
      "name": "listener.service",
      "status": "error",
      "message": "listener.service is not installed: its unit file is missing",
      "help": "run \`rbm apply\`"
    },
    {
      "name": "variables",
      "status": "ok",
      "message": "ROS_DOMAIN_ID, RMW_IMPLEMENTATION and ROS_LOCALHOST_ONLY agree between this shell and the services",
      "help": null
    }
  ]
}`;

/** What `rbm add --list` printed in a built workspace, shortened: a package with a launch file and an executable. */
export const LISTING = `{
  "workspace": "/home/rob/robot_ws",
  "file": "/home/rob/robot_ws/rbm.toml",
  "built": true,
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
            { "name": "serial_port", "default": "/dev/ttyUSB0", "description": "The serial port" },
            { "name": "config_file", "default": null, "description": "The configuration" }
          ],
          "error": null,
          "config_files": []
        },
        {
          "how": "run",
          "target": "referee_node",
          "command": "ros2 run referee referee_node",
          "name": "referee-referee-node",
          "description": "referee (referee_node)",
          "in_file": true,
          "source_scripts": null,
          "arguments": [],
          "error": null,
          "config_files": ["/home/rob/robot_ws/install/referee/share/referee/config/topic_config.yaml"]
        }
      ]
    }
  ]
}`;

/** The offset right after the first `needle` in `text`. */
export function after(text: string, needle: string): number {
  const at = text.indexOf(needle);
  if (at < 0)
    throw new Error(`Nothing reads ${JSON.stringify(needle)} in the text`);
  return at + needle.length;
}

/** The offset of the first `needle` in `text`. */
export function before(text: string, needle: string): number {
  const at = text.indexOf(needle);
  if (at < 0)
    throw new Error(`Nothing reads ${JSON.stringify(needle)} in the text`);
  return at;
}

/** A change to make, as the editors of the file say it. */
export interface Change {
  span: { start: number; end: number };
  text: string;
}

/** The text with the changes made, each by its span. */
export function edited(text: string, changes: Change[]): string {
  let out = text;
  for (const {
    span: { start, end },
    text: by,
  } of [...changes].sort((a, b) => b.span.start - a.span.start))
    out = out.slice(0, start) + by + out.slice(end);
  return out;
}
