# Contributing to vscode-rbm

Thanks for contributing! This project follows the UNNC AIM team repository and code standards, adapted to a TypeScript / VS Code extension.

- [Contributing to vscode-rbm](#contributing-to-vscode-rbm)
- [Setting up](#setting-up)
- [Branches](#branches)
- [Commit messages](#commit-messages)
- [Pull requests](#pull-requests)
- [Code style](#code-style)
- [Documentation](#documentation)

## Setting up

Requirements:

- Node.js **24** or newer: the unit tests run the TypeScript sources as they are
- pnpm **11.x** (`corepack enable` picks up `packageManager` automatically)
- VS Code **1.100** or newer, to try the extension
- Git

```bash
git clone git@github.com:unnc-aim/vscode-rbm.git
cd vscode-rbm

pnpm install --frozen-lockfile
pnpm build                                  # dist/extension.js
pnpm typecheck && pnpm lint && pnpm test    # the checks, before anything else
```

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) has the build, the tests, the dev loop and the release.

## Branches

Branch names are **all lowercase**, words joined by underscores `_`.

| Branch type | Pattern                  | Example                     |
| ----------- | ------------------------ | --------------------------- |
| Bug fix     | `fix/<bug_name>`         | `fix/reload_marker_path`    |
| New feature | `feature/<feature_name>` | `feature/unit_file_preview` |
| Release     | version tag              | `v0.1.1`                    |

The default branch is `main`. Work lands on `develop`: a branch is cut from it, and its pull request goes back into it. Every push to `develop` that changes what ships makes a pre-release. `main` takes a pull request from `develop`, and the **Release** workflow is run on `main` afterwards; the release commit returns to `develop` by itself. Do not push to `main` directly.

## Commit messages

This project uses [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <subject>

<body>

<footer>
```

| Field       | Required | Rule                                                                                                     |
| ----------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `<type>`    | yes      | see the types below                                                                                      |
| `<scope>`   | no       | the module, like `add`, `view`, `debug`, `dev`                                                           |
| `<subject>` | yes      | **≤ 50 chars**, imperative mood (`add` not `added`), **lowercase first letter**, no trailing punctuation |
| `<body>`    | no       | why and how, lines at **≤ 72 chars**                                                                     |
| `<footer>`  | no       | `BREAKING CHANGE: …`, `Closes #12`                                                                       |

Types: `feat` | `fix` | `docs` | `style` | `refactor` | `test` | `chore` | `perf` | `ci` | `build`.

Example:

```text
feat(dev): reload the window after a new build

scripts/dev.sh installs a package over the running one and writes
a marker. The extension restarts its host when code alone changed,
and reloads the window when the manifest did.
```

All commits, code, and code comments are written in **American English** (`color`, `behavior`, `optimize`).

## Pull requests

- One logical change per pull request; say **what and why** in its body.
- A pull request is merged when CI is green: typecheck, lint, format, the unit tests, the build, the harness, shellcheck and the test of the scripts.
- A change of what the extension does updates the README in the same pull request.

## Code style

- **TypeScript**, strict (`tsconfig.json`).
- Prettier formats every file, the documentation and the workflows among them (`pnpm format`); ESLint reads the flat config (`eslint.config.ts`). `pnpm lint` and `pnpm format:check` are green before a commit.
- Match the surrounding code: named exports, `node:`-prefixed built-in imports.
- The shell scripts run with bash 3.2, the one of macOS: no `local -n`, no `${var,,}`, no associative arrays, no `mapfile`. `shellcheck scripts/*.sh test/*.sh` is clean.
- No test runs the real `rbm` or a real VS Code. A machine with `rbm` and a `sudo` that asks for nothing would have its services installed and started: the tests use `test/rbm-fake.sh` and the stand-ins of `test/harness.mjs` and `test/scripts.sh`.
- No build artifacts in the repo: `dist/` and `*.vsix` are generated and gitignored.

## Documentation

| Doc                                        | Covers                                                           |
| ------------------------------------------ | ---------------------------------------------------------------- |
| [README.md](README.md)                     | What the extension does, for the one who uses it                 |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Build, tests, the dev loop, debugging, CI, packaging, publishing |
| [docs/RELEASE.md](docs/RELEASE.md)         | The release procedures, and what they need once                  |

Docs commits use `docs(scope): …` like any other change.
