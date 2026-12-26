# Contributing to vscode-rbm

This project follows the UNNC AIM team repository and code standards, adapted to a TypeScript / VS Code extension. The build, the tests and the dev loop are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Setting up

Node.js 24 or newer, pnpm 11.x (`corepack enable` picks up `packageManager`), VS Code 1.100 or newer and Git:

```bash
git clone git@github.com:unnc-aim/vscode-rbm.git
cd vscode-rbm

pnpm install --frozen-lockfile
pnpm build
pnpm typecheck && pnpm lint && pnpm test   # the checks, before anything else
```

## Branches

All lowercase, words joined by underscores: `fix/<bug_name>` for a bug fix, `feature/<feature_name>` for a new feature, and a version tag for a release.

Work lands on `develop`: a branch is cut from it, and its pull request goes back into it. `main` takes a pull request from `develop`, then the **Release** workflow is run on `main`; the release commit returns to `develop` by itself. Never push to `main` directly.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <subject>

<body>

<footer>
```

| Field       | Required | Rule                                                                                                  |
| ----------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `<type>`    | yes      | `feat` \| `fix` \| `docs` \| `style` \| `refactor` \| `test` \| `chore` \| `perf` \| `ci` \| `build`  |
| `<scope>`   | no       | the module, like `add`, `view`, `debug`                                                               |
| `<subject>` | yes      | **≤ 50 chars**, imperative mood (`add`, not `added`), lowercase first letter, no trailing punctuation |
| `<body>`    | no       | why and how, lines at **≤ 72 chars**                                                                  |
| `<footer>`  | no       | `BREAKING CHANGE: …`, `Closes #12`                                                                    |

```text
feat(dev): reload the window after a new build

scripts/dev.sh installs a package over the running one and writes
a marker. The extension restarts its host when code alone changed,
and reloads the window when the manifest did.
```

All commits, code and comments are written in **American English** (`color`, `behavior`, `optimize`).

## Pull requests

- One logical change per pull request; its body says what and why.
- A pull request is merged when CI is green: typecheck, lint, format, the unit tests, the build, the harness, shellcheck and the test of the scripts.
- A change of what the extension does updates the README in the same pull request.

## Code style

- **TypeScript**, strict (`tsconfig.json`); named exports and `node:`-prefixed built-in imports, as the surrounding code has them.
- Prettier formats every file, the documentation and the workflows among them (`pnpm format`); ESLint reads the flat config (`eslint.config.ts`). `pnpm lint` and `pnpm format:check` are green before a commit.
- The shell scripts run with bash 3.2, the one of macOS: no `local -n`, no `${var,,}`, no associative arrays, no `mapfile`.
- No test runs the real `rbm` or a real VS Code, as a machine with `rbm` and a `sudo` that asks for nothing would have its services installed and started: the tests use `test/rbm-fake.sh` and the stand-ins of `test/harness.mjs` and `test/scripts.sh`.
- No build artifacts in the repo: `dist/` and `*.vsix` are generated and gitignored.

## Documentation

| Doc                                        | For                            |
| ------------------------------------------ | ------------------------------ |
| [README.md](README.md)                     | The one who uses the extension |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | The one who builds it          |
| [docs/RELEASE.md](docs/RELEASE.md)         | The one who releases it        |

Docs commits use `docs(scope): …` like any other change.
