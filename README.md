# vscode-rbm

**RBM Config** files for VS Code: the `rbm.toml` of [rbm](https://github.com/unnc-aim/rbm), the ROS Boot Manager, as a language of its own, and the `rbm` CLI at hand for it, in this window and over Remote-SSH on the server where the services run.

The extension runs the `rbm` CLI; it does not ship it. Where the machine has no `rbm`, it installs it: the installer of the rbm repository, for the whole system, with the password asked for in a box when `sudo` needs one.

## Requirements

- VS Code 1.100 or newer.
- An `rbm` that takes `--json` in `status`, `--list` and `--yes` in `add`. These are on the `develop` branch of the rbm repository; the release 0.1.0 does not have them. `rbm status --help` says whether the one on the machine does.
- Linux with systemd, as rbm needs: the machine the extension host runs on, which over Remote-SSH is the server.

Without `--json`, a command of the plain list still runs from the Command Palette; the view and the status bar show no state and say what is missing, and the buttons above the file are not shown.

## Install

The extension is not published. Package it and install the file:

```sh
pnpm install --frozen-lockfile
pnpm run package
code --install-extension vscode-rbm-0.1.0.vsix
```

Over Remote-SSH, do this on the server, with the `code` of the server, or pick **Extensions: Install from VSIX…** in the window of the remote. The extension runs where the extension host is (`extensionKind: workspace`), so `rbm` is looked for, and installed, on the machine the services run on.

## The file

An `rbm.toml` opens as **RBM Config**.

- Highlighting, brackets, comments with <kbd>Ctrl</kbd>+<kbd>/</kbd>, and a file icon of its own.
- The Outline and the breadcrumbs: the tables, and under them their settings; a service is shown by its name. Comment lines in a run fold, and so does a setting written on several lines.
- Completion of what can be written where the cursor is: the tables, the settings a table takes, the values a setting takes (the restart policy, `start` and `stop`, the names of the services where one is required, the scripts there are to source), and variable names of the environment.
- Diagnostics: what rbm refuses a file by, in the words of rbm, underlined where rbm points: a setting no table takes, one of the wrong kind, a service without a name, a name that is not one for a unit, a key written twice. All of it at once, where rbm stops at the first. The words of a syntax error of TOML itself come from the TOML parser of the extension and can differ from those of rbm.
- Hover: what a setting means and what rbm does with it, a variable's value and the one it inherits, the command of a service a `requires` names.
- Formatting, with <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd>: the `=` of settings that stand next to each other in one column, and the comments at the end of those lines in one column too. Nothing else moves: an array, a string or an inline table on several lines, a comment, the order of the settings and the blank lines stay as they are written.

Buttons above the lines (CodeLens), each running `rbm` for this file:

| Above           | Buttons                                         |
| --------------- | ----------------------------------------------- |
| The first line  | Apply, Update, Build, Status, and `+ Service`   |
| A service       | Start, Stop, Restart, Logs, and `+ Environment` |
| The `[default]` | `+ Environment`                                 |

Start, Stop and Restart are the commands of rbm; Logs follows the journal of the service in a debug session.

## Commands

All of them are in the Command Palette. Most ask which workspace or which service when the active editor does not say.

| Command                                         | What it does                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Add Service from a Package…**                 | A wizard on what `rbm add --list` offers: a package of the workspace, or one from outside it, then how to run it (a launch file or an executable, several ways ticked at once), its name and description, and its arguments answered or left at their defaults. Then `rbm add` writes the file. The workspace has to be built with colcon first for its packages to be listed. |
| **Add Environment Variable**                    | Asks the name and the value, and writes the file itself: into the `environment` inline table that is there, or on a dotted line when the file writes its variables so. Nothing else in the file moves.                                                                                                                                                                         |
| **Start / Stop / Restart / Show Service Logs**  | `rbm start`, `rbm stop`, `rbm restart`; the logs are followed in a debug session.                                                                                                                                                                                                                                                                                              |
| **Enable / Disable Service on Boot**            | `rbm enable`, `rbm disable`.                                                                                                                                                                                                                                                                                                                                                   |
| **Apply: Write Units, Start, Enable**           | `rbm apply`.                                                                                                                                                                                                                                                                                                                                                                   |
| **Update: Stop, Drop What Is Gone, Start**      | `rbm update`.                                                                                                                                                                                                                                                                                                                                                                  |
| **Write Unit Files (rbm install)**              | `rbm install`: the units are written, nothing is started.                                                                                                                                                                                                                                                                                                                      |
| **Uninstall Services**                          | `rbm uninstall`, after a question.                                                                                                                                                                                                                                                                                                                                             |
| **Build with colcon**                           | `rbm build`.                                                                                                                                                                                                                                                                                                                                                                   |
| **Prune the Units Whose rbm.toml Is Gone**      | `rbm prune`, after a question.                                                                                                                                                                                                                                                                                                                                                 |
| **Create rbm.toml (rbm init)**                  | `rbm init` in a folder of the window that has no `rbm.toml` at or above it.                                                                                                                                                                                                                                                                                                    |
| **Register Submodule… / Unregister Submodule…** | `rbm submodule add` and `rbm submodule remove`: the directories below a workspace that have an `rbm.toml` of their own, in the list of the file above or out of it. Nothing is uninstalled.                                                                                                                                                                                    |
| **Set ROS DDS Variables (rbm set)**             | `rbm set`: `ROS_DOMAIN_ID`, `RMW_IMPLEMENTATION` or `ROS_LOCALHOST_ONLY`, written into the startup files of the shell.                                                                                                                                                                                                                                                         |
| **Install the rbm CLI on This Machine**         | See below.                                                                                                                                                                                                                                                                                                                                                                     |
| **Refresh**                                     | Reads the files and the state of the services again.                                                                                                                                                                                                                                                                                                                           |
| **Open rbm.toml**, **Show Output**              | The file of a workspace, on the line of a service; the log of every `rbm` command of this window.                                                                                                                                                                                                                                                                              |

The editor's context menu has Apply, Update, Add Service and Add Environment Variable for an `rbm.toml`.

### Add Environment Variable

The file keeps its style. A file that writes its variables in an inline table,

```toml
[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
environment = { RCUTILS_COLORIZED_OUTPUT = "0" }
```

gets the new one in that table; a file that writes them one to a line keeps that:

```toml
[default]
environment.ROS_DOMAIN_ID = 0
environment.RMW_IMPLEMENTATION = "rmw_cyclonedds_cpp"
```

The value goes in as TOML writes it: `7`, `true` and `"1"` are an integer, a boolean and a string; anything else is written as a string, in quotes. A variable that is there already has its value changed.

## The RBM Services view

In the **Run and Debug** panel. It reads the `rbm.toml` files from the folders of the window upward to the root, and from each file down through the submodules it registers, and shows the family as a tree: a workspace, under it the services it declares and the workspaces it registers, as deep as they go.

- A service shows what it is doing, read from `rbm status --json`: running, stopped, failed, changing; and whether it starts on boot or is kept running. The view reads again every 5 seconds while it is shown (`rbm.refreshIntervalSeconds`).
- A workspace inside another that the file above does not register is shown as **not registered**: its services are left alone by the commands run above it. Its context menu registers it; a registered one is taken out of the list the same way.
- A registered directory without an `rbm.toml`, or with one rbm refuses, is marked and says why.
- Inline: Start, Stop, Restart and Logs for a service. The context menu has more: Enable and Disable on boot, and Apply, Update, Build for a workspace.
- Every output of `rbm` goes to the **RBM** output channel; when a command does not do, what rbm said is shown and the channel is offered.

The status bar counts what runs: `RBM 2/5`, red when a service failed. Picked, it opens the view. `rbm.statusBar.enabled` switches it off. It is not shown without an `rbm.toml` in the window or without `rbm`; with an `rbm` that has no `--json` it says so, and picking it offers the latest release.

## Run and Debug

A service is a debug session: the session starts the service with `rbm start` and streams its journal into the Debug Console for as long as it lives. The Stop button stops the service, unless `stopOnDisconnect` is `false`. One session lives for a service: a new one ends the old one and takes the service over.

With no `launch.json`, **Run and Debug: create a launch.json file** writes a start and a stop for every service of the family, and a snippet adds a configuration that picks a service each time it runs. By hand:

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
| `action`           | `start` (the default), `stop` or `restart`. A stop ends the session at once.                                                                                                 |
| `directory`        | Where rbm runs: the one named, else the workspace of the service as the view reads it, else the folder of the `launch.json`.                                                 |
| `config`           | The `rbm.toml` to act on; the nearest one by default.                                                                                                                        |
| `stopOnDisconnect` | `true` by default: the Stop button stops the service.                                                                                                                        |
| `followLogs`       | `true` by default: the journal goes into the Debug Console.                                                                                                                  |
| `lines`            | How many lines of the past the journal starts with; `rbm.logs.lines` by default.                                                                                             |

The session is not a debugger: nothing is attached to the process of the service.

## rbm and root

`apply`, `install`, `start` and the other commands that touch systemd need root; rbm elevates itself and asks for the password of `sudo` where it needs one. The extension asks for it in a password box, and gives it to rbm through a `SUDO_ASKPASS` helper that lives as long as the one command and holds no password itself: it prints what the command's environment carries. The password stays in the memory of this window for `rbm.password.cacheMinutes` (5 by default; 0 asks every time). It is never written to a file that outlives the command, and never to the log.

**Install the rbm CLI on This Machine** fetches `scripts/install.sh` from the rbm repository and runs it as `install.sh --system --yes`: the binary, the completion and the startup files, for the whole system. There the password goes to `sudo -S` on stdin, and nowhere else. Over Remote-SSH all of this happens on the server.

In a workspace that is not trusted, no `rbm` command runs: it would change system services. The file can be edited, completed and formatted all the same.

## Settings

| Setting                      | Default | Meaning                                                                                                                                                                                          |
| ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rbm.binaryPath`             | `rbm`   | The `rbm` executable. A bare name is looked up in the PATH of the extension host, then in `/usr/local/bin` and `~/.local/bin`.                                                                   |
| `rbm.statusBar.enabled`      | `true`  | Show in the status bar how many services are running.                                                                                                                                            |
| `rbm.refreshIntervalSeconds` | `5`     | How often the services are asked what they are doing while the view is shown; while only the status bar counts them, every 30 seconds at the most. 0: only when a file changes or a command ran. |
| `rbm.codeLens.enabled`       | `true`  | The buttons above the lines of an `rbm.toml`.                                                                                                                                                    |
| `rbm.format.align`           | `true`  | Line up the `=` of adjacent settings.                                                                                                                                                            |
| `rbm.format.alignComments`   | `true`  | Line up the comments at the end of adjacent settings too.                                                                                                                                        |
| `rbm.saveBeforeRun`          | `true`  | Save an edited `rbm.toml` before a command started from it runs.                                                                                                                                 |
| `rbm.password.cacheMinutes`  | `5`     | How long a sudo password stays in the memory of this window. 0 asks every time.                                                                                                                  |
| `rbm.logs.lines`             | `100`   | How many lines of the past a service's logs start with.                                                                                                                                          |

## Development

```sh
pnpm install
pnpm run build        # dist/extension.js, bundled; F5 in VS Code runs the extension host on it
pnpm test             # the unit tests, from the sources, with the test runner of node
pnpm run harness      # the bundle against a stand-in for VS Code and for rbm
pnpm run test:scripts # the dev script below against stand-ins for VS Code and ssh
pnpm run typecheck
pnpm run lint
pnpm run format
pnpm run package      # the .vsix
```

To try a change, `scripts/dev.sh` packages the extension, installs it where the extension runs, on this machine or on a host over ssh (`scripts/dev.sh host HOST`), and has every open window take the new build.

The unit tests cover what reads a file, what checks it, what formats it and what reads the JSON of `rbm`. The harness (`test/harness.mjs`) loads the bundle with a stand-in for the `vscode` module and a stand-in for the `rbm` CLI (`test/rbm-fake.sh`): the commands as VS Code calls them, the rows of the tree, the providers on a document, the password of sudo, the wizard, and a session over the Debug Adapter Protocol. It writes its workspaces in a directory of the system's own and removes it; no service is touched. What only the window can show (the menus, the buttons above the lines, the boxes) is to be tried in VS Code itself.

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) has the dev loop, the tests, the packaging, the CI and the publishing; [CONTRIBUTING.md](CONTRIBUTING.md) the conventions.

## License

Apache-2.0, as [LICENSE](LICENSE).
