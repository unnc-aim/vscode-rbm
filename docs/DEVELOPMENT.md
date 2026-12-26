# Development Guide

How to build, test, debug, package and release vscode-rbm. The release procedures are in [RELEASE.md](RELEASE.md); how to contribute is in [CONTRIBUTING.md](../CONTRIBUTING.md).

- [Development Guide](#development-guide)
- [Repository layout](#repository-layout)
- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Build](#build)
- [Tests](#tests)
- [The dev loop](#the-dev-loop)
- [Debugging in VS Code](#debugging-in-vs-code)
- [Over Remote-SSH](#over-remote-ssh)
- [Packaging the extension](#packaging-the-extension)
- [Continuous integration](#continuous-integration)
- [Publishing](#publishing)

## Repository layout

```text
vscode-rbm/                    # this repository is the extension package
├── src/                       # TypeScript sources
│   ├── extension.ts           # what the host activates
│   ├── cli/                   # where the rbm binary is, how it is run and installed
│   ├── commands/              # the commands of the palette, of the view and of the menus
│   ├── debug/                 # a service as a debug session
│   ├── dev/reload.ts          # the marker that makes a window take a new build
│   ├── providers/             # completion, hover, diagnostics, formatting, CodeLens
│   ├── rbm/                   # the file as rbm reads it, and the JSON rbm answers
│   ├── toml/scan.ts           # the scanner of the file
│   ├── view/                  # the tree and the status bar
│   └── test/unit/             # the unit tests
├── scripts/dev.sh             # the dev loop
├── test/                      # the harness and its stand-ins
│   ├── harness.mjs            # the bundle against a stand-in for vscode and for rbm
│   ├── rbm-fake.sh            # the stand-in for the rbm CLI
│   └── scripts.sh             # the dev loop against stand-ins for VS Code and ssh
├── syntaxes/                  # the grammar, with language-configuration.json beside
├── assets/icons/              # the icon of the extension and of its file
├── dist/extension.js          # the bundle, a build artifact
└── docs/                      # this documentation
```

## Prerequisites

| Tool       | Version        | Notes                                                         |
| ---------- | -------------- | ------------------------------------------------------------- |
| Node.js    | 24 or newer    | the unit tests run the TypeScript sources as they are         |
| pnpm       | 11.x           | `packageManager: pnpm@11.24.0`; `corepack enable` picks it up |
| VS Code    | 1.100 or newer | `engines.vscode`                                              |
| shellcheck | any            | for the shell scripts; CI runs it                             |

## Setup

```bash
git clone git@github.com:unnc-aim/vscode-rbm.git
cd vscode-rbm

pnpm install --frozen-lockfile
pnpm build
```

## Build

```bash
pnpm build      # dist/extension.js, minified
pnpm watch      # the same, rebuilt on a change, with a source map
```

esbuild bundles `src/extension.ts` into one file, CommonJS with `vscode` external: a server over Remote-SSH has nothing to install for it. The unit tests are not bundled; node runs them from the sources.

## Tests

| Suite        | Where              | Command                      | What it covers                                                                                                                                                                                  |
| ------------ | ------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit         | `src/test/unit`    | `pnpm test`                  | what reads a file, checks it and formats it; the JSON of rbm; the marker of the dev loop                                                                                                        |
| Harness      | `test/harness.mjs` | `pnpm build && pnpm harness` | the bundle against a stand-in for the `vscode` module and for the `rbm` CLI: the commands, the rows of the view, the providers on a document, the password of sudo, the wizard, a debug session |
| The dev loop | `test/scripts.sh`  | `pnpm test:scripts`          | `scripts/dev.sh` against stand-ins for VS Code and ssh                                                                                                                                          |

The gate before every commit:

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build && pnpm harness && pnpm test:scripts
```

No test runs the real `rbm` or a real VS Code: the harness writes its workspaces in a directory of the system's own and removes it, and `test/scripts.sh` installs into a home of its own. A machine with `rbm` and a `sudo` that asks for nothing would have its services installed and started otherwise.

## The dev loop

```bash
scripts/dev.sh                   # this machine
scripts/dev.sh host HOST [DIR]   # a machine over ssh, as Remote-SSH reaches it
scripts/dev.sh logs [HOST]       # the newest log of the extension, followed as it grows
scripts/dev.sh status [HOST]     # which build is installed, and whether a window is connected
```

One run packages the tree (`pnpm run package`), installs the package with the VS Code of the machine named (the vscode-server first, else the `code` of a desktop installation), and has every window that runs the extension take the new build: the extension watches `~/.config/vscode-rbm/dev-reload` (under `XDG_CONFIG_HOME` where it is set), and the script writes the sha256 of the `package.json` it installed there. The hash of the running build means that code alone changed, and the extension host restarts; another means that commands or menus changed, and the window reloads. The first build on a machine has nothing watching yet: reload its window by hand, once.

The script runs with bash 3.2, the one of macOS, and needs `ssh` for a host.

## Debugging in VS Code

**Run Extension** (F5) opens an Extension Development Host on `dist/extension.js`, built by the `watch` task. Its **Output** panel has the **RBM** channel: every `rbm` command of the window and what it answered. The tasks of the repository are under **Terminal → Run Task…**: `dev` is the loop above, `check` (the default test task) is typecheck, lint, the unit tests and the harness, and each of them is a task of its own.

### Over Remote-SSH

F5 opens a window on the machine the sources are on. The extension is `extensionKind: workspace`: over Remote-SSH it runs on the server, so a change is tried there with `scripts/dev.sh host HOST`, which does the whole loop on the server and opens a window when none is connected and a folder is named. By hand: `pnpm run package`, then in the window of the host **Extensions: Install from VSIX…**, and reload.

## Packaging the extension

```bash
pnpm run package     # vscode-rbm-<version>.vsix
```

`vscode:prepublish` builds first. `.vscodeignore` keeps the package to what the extension needs: `dist/extension.js`, `package.json`, the README, the license, the grammar with its configuration and the icons. It is about 120 KB packed.

## Continuous integration

- [ci.yml](../.github/workflows/ci.yml) runs on every pull request and on every push to `main`: typecheck, lint, format, the unit tests, the build, the harness, shellcheck and the dev loop against its stand-ins. A newer push to a pull request ends its older run.
- [release.yml](../.github/workflows/release.yml) is run by hand and publishes a version: [RELEASE.md](RELEASE.md).
- [release-preview.yml](../.github/workflows/release-preview.yml) makes a pre-release of every push to `develop` that changes what ships.
- [sync-develop.yml](../.github/workflows/sync-develop.yml) keeps `develop` fast-forwarded to `main`, and creates it where it is not.

## Publishing

Nothing is published by hand. Actions → **Release** → **Run workflow**, on `main`, with a version: the workflow checks, bumps `package.json`, commits and tags `v<version>`, attaches the package to a GitHub Release and publishes it to the Visual Studio Marketplace and to OpenVSX. What it needs once, and how the pre-releases work, is in [RELEASE.md](RELEASE.md).
