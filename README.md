# RBM: ROS Boot Manager

[rbm](https://github.com/unnc-aim/rbm), the ROS Boot Manager, in VS Code: `rbm.toml` as a language of its own, and the `rbm` CLI at hand for it, in this window and over Remote-SSH on the server where the services run.

## Install

The extension is on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=unnc-aim.vscode-rbm), as `unnc-aim.vscode-rbm`: search for `RBM` in the Extensions view, or run:

```sh
code --install-extension unnc-aim.vscode-rbm
```

It takes VS Code 1.100 or newer, and a machine where rbm runs: Linux with systemd, or macOS with launchd. The extension runs the `rbm` CLI and does not ship it: where the machine has none, it installs it, with the password asked for in a box when `sudo` needs one. Over Remote-SSH it runs on the server, where the services do.

## The file

An `rbm.toml` opens as **RBM Config**.

- Highlighting, brackets, comments with <kbd>Ctrl</kbd>+<kbd>/</kbd>, a file icon of its own, the Outline and the breadcrumbs.
- Completion of what can be written where the cursor is: the tables, the settings a table takes, the values a setting takes, the names of the services and of the scripts there are to source; the command of a health check, then what it takes; the keys of the `[Unit]` section after `unit.`.
- Diagnostics of what rbm refuses a file by, in the words of rbm and underlined where rbm points; all of it at once.
- Hover: what a setting means, the value of a variable and where it inherits it from, the command of a service, what a health check's command passes on.
- Formatting, with <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd>: the `=` of adjacent settings in one column, the comments at the end of them too. Nothing else moves.
- Buttons above the lines, each acting on this file:

| Above           | Buttons                                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| The first line  | Apply, Build, Status, Doctor, and `+ Service`                                                                                       |
| A service       | What may be done to it as it is: Start, Stop, Restart, Logs; Apply where its unit is not written yet; and `… More` for its settings |
| The `[default]` | `+ Environment`                                                                                                                     |

A service's buttons follow what it is doing, read from `rbm status --json`: one that runs has Stop, Restart and Logs, whether it is healthy or not; one that is stopped has Start and Logs; one that failed has Start, Stop and Logs; one on its way up or down has Logs; one whose unit is not written yet has Apply.

**More** lists the settings of the service, each with what it has, its own or what `[default]` gives it: its command, description and name; how it starts and stops, `start`, `stop`, `enable`, `requires`, `restart` and `restart_sec`; where it runs, `user`, `group`, `home`, `source_scripts` and `environment`; and what makes it healthy, `healthcheck`. A value is picked where the setting takes a few and typed where it takes anything; a setting left empty, or taken out of the list, goes from the service, and what `[default]` says applies then, else what rbm takes. The name and the command are never left empty. The file is written as its author would write it, and **Apply**, offered after a change, brings it to the unit.

The `healthcheck` row lists the keys of the check: its `test`, where the command is picked from the ones rbm takes and what the command takes is typed, and its `interval`, `timeout`, `retries` and `start_period`. The check may be taken out of the service as a whole.

**Add Environment Variable**, the `+ Environment` button and the `environment` row of **More**, asks for the name and the value, and writes it where the file keeps its variables, in an inline table or on a dotted line, as TOML writes that type. Nothing else in the file moves.

## Commands

All of them are in the Command Palette; most ask which workspace or which service when the editor does not say.

| Command                                              | What it does                                                                                                                                                                                                                                             |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apply: Write Units, Start, Enable**                | `rbm apply`: the unit files are written, the services started and enabled on boot, those whose file changed restarted; rbm waits for them to stay up and to become healthy. Where one did not, a warning names the first and the rest are in the Output. |
| **Write Unit Files (rbm install)**                   | `rbm install`: the units are written, nothing is started.                                                                                                                                                                                                |
| **Start / Stop / Restart / Show Service Logs**       | `rbm start`, `rbm stop`, `rbm restart`. Logs shows the last lines of the journal in a debug session and follows it; the service is left as it is.                                                                                                        |
| **Enable / Disable Service on Boot**                 | `rbm enable`, `rbm disable`.                                                                                                                                                                                                                             |
| **Uninstall Services**                               | `rbm uninstall`, after a question.                                                                                                                                                                                                                       |
| **Prune the Units Whose rbm.toml Is Gone**           | `rbm prune`, after a question.                                                                                                                                                                                                                           |
| **Add Service from a Package…**                      | A wizard over what `rbm add --list` offers; a workspace not built yet is built first, after a question.                                                                                                                                                  |
| **Edit Service Settings…**                           | The `… More` button above a service: its settings from a list, changed in `rbm.toml`.                                                                                                                                                                    |
| **Add Environment Variable**                         | See above.                                                                                                                                                                                                                                               |
| **Create rbm.toml (rbm init)**                       | `rbm init` in a folder of the window that has no `rbm.toml` at or above it: the example of rbm, the two demo nodes of ROS 2, or a short file.                                                                                                            |
| **Register Submodule… / Unregister Submodule…**      | `rbm submodule add` and `rbm submodule remove`: a directory below the workspace with an `rbm.toml` of its own.                                                                                                                                           |
| **Build with colcon**                                | `rbm build`.                                                                                                                                                                                                                                             |
| **Set ROS DDS Variables (rbm set ros2)**             | `rbm set ros2`: `ROS_DOMAIN_ID`, `RMW_IMPLEMENTATION` or `ROS_LOCALHOST_ONLY`.                                                                                                                                                                           |
| **Set colcon Build Defaults (rbm set build)**        | The defaults of `colcon build` for the user, one option at a time.                                                                                                                                                                                       |
| **Turn systemd on in WSL (rbm set wsl)**             | `rbm set wsl`, after a question; in the palette on WSL only.                                                                                                                                                                                             |
| **Check the Machine and the Workspace (rbm doctor)** | `rbm doctor`: the machine and the file checked, each line with what to do about it; Apply where a unit is not installed.                                                                                                                                 |
| **Upgrade the rbm CLI (rbm upgrade)**                | `rbm upgrade`, after a question.                                                                                                                                                                                                                         |
| **Install the rbm CLI on This Machine**              | `scripts/install.sh --system --yes`, from the rbm repository.                                                                                                                                                                                            |
| **Refresh**, **Open rbm.toml**, **Show Output**      | The state of the services again; the file of a workspace; the log of every `rbm` command of this window.                                                                                                                                                 |

The context menu of an `rbm.toml` has Apply, Doctor, Add Service, Edit Service Settings and Add Environment Variable; the title bar of its editor and the view have Doctor too.

## The RBM Services view

In the **Run and Debug** panel: the `rbm.toml` files from the folders of the window upward, and down through the submodules they register, as a tree.

- A service shows what it is doing, read from `rbm status --json`: running, stopped, failed, restarting, with how the last run ended and how often it was started again; whether it starts on boot; and what its health check says where it has one, healthy, becoming healthy or unhealthy, with what the check missed. The view reads again every 5 seconds while it is shown or an `rbm.toml` is open.
- A workspace inside another that the file above does not register is **not registered**: its services are left alone from above. Its context menu registers it. A registered directory without an `rbm.toml`, or with one rbm refuses, is marked and says why.
- A service has Start, Stop, Restart, Logs and Edit Service Settings in its menu; the buttons beside it follow what it is doing, as the buttons above the lines of the file do. A workspace has Apply and Build.
- The status bar counts what runs, `RBM 2/5`: red when a service failed, yellow when one fails its health check. Picked, it opens the view.

Every output of `rbm` goes to the **RBM** output channel.

## Run and Debug

A service runs as a debug session: it is started with `rbm start`, and its journal goes into the Debug Console for as long as it lives. The Stop button stops the service; a new session for a service ends the old one. **Logs** is a session of the journal alone: the service is not started, and its Stop button ends the session only. With no `launch.json`, VS Code offers one with a configuration per service:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "rbm",
      "request": "launch",
      "name": "Start talker",
      "service": "talker"
    },
    {
      "type": "rbm",
      "request": "launch",
      "name": "Stop talker",
      "service": "talker",
      "action": "stop"
    },
    {
      "type": "rbm",
      "request": "launch",
      "name": "RBM: Pick a service"
    }
  ]
}
```

| Property           | Meaning                                                                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `service`          | As `rbm start` takes it: the name, with or without `.service`; `--all` for every service, those that start only when named included. Left out, one is picked when it starts. |
| `action`           | `start` (the default), `stop`, `restart` or `logs`. A stop ends the session at once; logs shows the journal alone and leaves the service as it is.                           |
| `directory`        | Where rbm runs: the one named, else the workspace of the service as the view reads it, else the folder of the `launch.json`.                                                 |
| `config`           | The `rbm.toml` to act on; the nearest one by default.                                                                                                                        |
| `stopOnDisconnect` | `true` by default: the Stop button stops the service.                                                                                                                        |
| `followLogs`       | `true` by default: the journal goes into the Debug Console.                                                                                                                  |
| `lines`            | How many lines of the past the journal starts with; `rbm.logs.lines` by default.                                                                                             |

The session is not a debugger: nothing is attached to the process of the service.

## rbm and root

The commands that touch systemd need root. rbm elevates itself; the extension asks for the password in a box, gives it to rbm through an askpass helper that lives as long as the one command, and keeps it in the memory of this window for 5 minutes (`rbm.password.cacheMinutes`). It is never written to a file or to the log.

**Install the rbm CLI on This Machine** runs the installer of the rbm repository for the whole system: the binary, the completion and the startup files. **Upgrade the rbm CLI** runs `rbm upgrade`, which puts the latest release in its place; the version the window knows is read again after it.

In a workspace that is not trusted, no `rbm` command runs, as it would change system services. The file can be edited, completed and formatted all the same.

## Settings

| Setting                      | Default | Meaning                                                                                                                                                                                                                   |
| ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rbm.binaryPath`             | `rbm`   | The `rbm` executable. A bare name is looked up in the PATH of the extension host, then in `/usr/local/bin` and `~/.local/bin`.                                                                                            |
| `rbm.statusBar.enabled`      | `true`  | Show in the status bar how many services are running.                                                                                                                                                                     |
| `rbm.refreshIntervalSeconds` | `5`     | How often the services are asked what they are doing while the view is shown or an `rbm.toml` is open; while only the status bar counts them, every 30 seconds at the most. 0: only when a file changes or a command ran. |
| `rbm.codeLens.enabled`       | `true`  | The buttons above the lines of an `rbm.toml`: above a service what may be done to it as it is, and More for its settings.                                                                                                 |
| `rbm.format.align`           | `true`  | Line up the `=` of adjacent settings.                                                                                                                                                                                     |
| `rbm.format.alignComments`   | `true`  | Line up the comments at the end of adjacent settings too.                                                                                                                                                                 |
| `rbm.saveBeforeRun`          | `true`  | Save an edited `rbm.toml` before a command started from it runs.                                                                                                                                                          |
| `rbm.password.cacheMinutes`  | `5`     | How long a sudo password stays in the memory of this window. 0 asks every time.                                                                                                                                           |
| `rbm.logs.lines`             | `100`   | How many lines of the past a service's logs start with.                                                                                                                                                                   |

## Development

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) has the build, the tests and the dev loop; [CONTRIBUTING.md](CONTRIBUTING.md) the conventions; [docs/RELEASE.md](docs/RELEASE.md) the releases.

## License

Apache-2.0, as [LICENSE](LICENSE).
