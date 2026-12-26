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

/** What `rbm status --json` printed in a workspace with a submodule, the names changed. */
export const STATUS = `{
  "summary": { "services": 3, "active": 0, "inactive": 3, "failed": 0, "changing": 0 },
  "workspace": "/home/rob/robot_ws",
  "services": [
    {
      "name": "talker",
      "unit": "talker.service",
      "from": "/home/rob/robot_ws/rbm.toml",
      "description": "Talks",
      "command": "ros2 run demo_nodes_cpp talker",
      "state": "missing",
      "sub_state": null,
      "unit_file_state": null,
      "start": "auto",
      "stop": "auto",
      "enable": true,
      "requires": [],
      "hint": "run \`rbm apply\`"
    },
    {
      "name": "listener",
      "unit": "listener.service",
      "from": "/home/rob/robot_ws/rbm.toml",
      "description": "Listens",
      "command": "ros2 run demo_nodes_cpp listener",
      "state": "missing",
      "sub_state": null,
      "unit_file_state": null,
      "start": "auto",
      "stop": "auto",
      "enable": true,
      "requires": ["talker.service"],
      "hint": "run \`rbm apply\`"
    },
    {
      "name": "talker",
      "unit": "talker.service",
      "from": "/home/rob/robot_ws/src/a/rbm.toml",
      "description": null,
      "command": "ros2 run demo_nodes_cpp talker --ros-args -r __node:=a",
      "state": "missing",
      "sub_state": null,
      "unit_file_state": null,
      "start": "manual",
      "stop": "auto",
      "enable": true,
      "requires": [],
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

/** What `rbm add --list` printed in a built workspace, shortened: a package with a launch file and an executable. */
export const LISTING = `{
  "workspace": "/home/rob/robot_ws",
  "file": "/home/rob/robot_ws/rbm.toml",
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
