# Development Guide

How to build, test, debug and package vscode-rbm: [setup](#setup), [build](#build), [tests](#tests), [the dev loop](#the-dev-loop), [debugging](#debugging-in-vs-code), [packaging](#packaging-the-extension) and [CI](#continuous-integration). The releases are in [RELEASE.md](RELEASE.md), the conventions in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Setup

| Tool       | Version        | Notes                                                         |
| ---------- | -------------- | ------------------------------------------------------------- |
| Node.js    | 24 or newer    | the unit tests run the TypeScript sources as they are         |
| pnpm       | 11.x           | `packageManager: pnpm@11.24.0`; `corepack enable` picks it up |
| VS Code    | 1.100 or newer | `engines.vscode`                                              |
| shellcheck | any            | for the shell scripts; CI runs it                             |

```bash
git clone git@github.com:unnc-aim/vscode-rbm.git
cd vscode-rbm

pnpm install --frozen-lockfile
pnpm build
```

Under `src/`, a folder per role: `commands/`, `providers/` and `view/` for the extension, `toml/` for the scanner of the file, `rbm/` for what rbm answers and `cli/` for running it; the unit tests are in `src/test/unit`.

## Build

```bash
pnpm build   # dist/extension.js, minified
pnpm watch   # the same, rebuilt on a change, with a source map
```

esbuild bundles `src/extension.ts` into one file, CommonJS with `vscode` external, so a server over Remote-SSH has nothing to install for it.

## Tests

| Suite        | Command                      | What it covers                                                                                                                                                                                                                                                                                                                      |
| ------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit         | `pnpm test`                  | what reads a file, checks it and formats it; the JSON of rbm, and what `rbm upgrade --dry-run` plans                                                                                                                                                                                                                                |
| Harness      | `pnpm build && pnpm harness` | the bundle against a stand-in for `vscode` and for `rbm`: the commands, the view, the providers, the buttons by what a service is doing and how healthy it is, the settings and the health check of a service, the defaults of colcon and catkin, the password, the wizard, doctor, the integrated terminal, a newer release of rbm |
| The dev loop | `pnpm test:scripts`          | `scripts/dev.sh` against stand-ins for VS Code and ssh                                                                                                                                                                                                                                                                              |

No test runs the real `rbm` or a real VS Code, so no service is ever touched. The gate before a commit:

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build && pnpm harness && pnpm test:scripts
```

## The dev loop

```bash
scripts/dev.sh                   # this machine
scripts/dev.sh host HOST [DIR]   # a machine over ssh, as Remote-SSH reaches it
scripts/dev.sh logs [HOST]       # the newest log of the extension, followed as it grows
scripts/dev.sh status [HOST]     # which build is installed, and whether a window is connected
```

One run packages the tree, installs it where the extension runs, and has every window that runs the extension take the new build: code alone changed restarts the extension host, a change of the manifest reloads the window. The first build on a machine has nothing watching yet: reload its window by hand, once. The script runs with bash 3.2 and needs `ssh` for a host.

## Debugging in VS Code

**Run Extension** (F5) opens an Extension Development Host on `dist/extension.js`; its **Output** panel has the **RBM** channel with every `rbm` command of the window and what it answered. Over Remote-SSH the extension runs on the server, so a change is tried there with `scripts/dev.sh host HOST`, or with **Extensions: Install from VSIX…** after a `pnpm run package`.

## Packaging the extension

```bash
pnpm run package   # vscode-rbm-<version>.vsix
```

`vscode:prepublish` builds first, and `.vscodeignore` keeps the package to what the extension needs: about 120 KB packed.

## Continuous integration

- [ci.yml](../.github/workflows/ci.yml), on every pull request and on every push to `main`: the checks and shellcheck. A newer push to a pull request ends its older run.
- [release.yml](../.github/workflows/release.yml), run by hand: [RELEASE.md](RELEASE.md).
- [release-preview.yml](../.github/workflows/release-preview.yml): a pre-release of every push to `develop` that changes what ships.
- [sync-develop.yml](../.github/workflows/sync-develop.yml): keeps `develop` fast-forwarded to `main`, and creates it where it is not.

Nothing is published by hand.
