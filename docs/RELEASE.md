# Release

Actions → **Release** → **Run workflow** → branch `main` → a version, like `0.1.1`, with **pre-release** ticked or not. One run:

1. Runs the checks.
2. Writes the version into `package.json` and makes one release commit, `chore(release): v<version>`, with its tag.
3. Packages `vscode-rbm-<version>.vsix`, attaches it to a GitHub Release with generated notes, and publishes it to the Visual Studio Marketplace and, unless it is a pre-release, to OpenVSX.
4. Fast-forwards `develop` to `main`, so the release commit is on both.

Nothing is written while a secret is empty, while the version is not three numbers or while its tag is there already.

## Required setup

Once, before the first release:

| Item                                | Where                                                                                                                                                                                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VSCE_PAT` secret                   | A personal access token of the Visual Studio Marketplace, made under [Publishing Extensions → Getting a PAT](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#getting-a-pat): every accessible organization, and the scope **Marketplace → Manage** |
| `OVSX_PAT` secret                   | An access token of OpenVSX: sign in at open-vsx.org with GitHub, then [user settings → access tokens](https://open-vsx.org/user-settings/tokens)                                                                                                                                  |
| The publisher `unnc-aim`            | On the Marketplace, with the one who made `VSCE_PAT` as its member                                                                                                                                                                                                                |
| The namespace `unnc-aim` on OpenVSX | `pnpm dlx ovsx create-namespace unnc-aim -p <OVSX_PAT>`, run once by a member of the organization                                                                                                                                                                                 |

The secrets go under Settings → Secrets and variables → Actions. **Release Preview** needs `VSCE_PAT` alone.

## Versions

A version is three numbers, and a pre-release is the same with the box ticked. A number is released once: a run that failed after its tag takes the next number, or the tag is deleted and the commit undone first. Users get a pre-release only by **Switch to Pre-Release Version** in the menu of the extension, and stay on the pre-releases until they switch back.

## Preview releases

Every push to `develop` that changes what ships makes a pre-release: the next version, with `package.json` bumped in a commit that belongs to no branch and only its tag pushed; a GitHub pre-release with the commits since the latest tag; and the Marketplace, as a pre-release. OpenVSX is left out, and without `VSCE_PAT` the pre-release stays on GitHub.

A preview spends its number: the next preview, and the next release, take a number that no tag has. The release commit that the **Release** workflow brings to `develop` starts none.

## develop and main

`sync-develop.yml` fast-forwards `develop` to `main` on every push to `main`, and creates it where there is none. A push made by a workflow fires no event, so the **Release** workflow brings `develop` level itself. Where `develop` has commits that `main` lacks, both say so with a warning: merge `develop` into `main` by hand, a release does not write over it.
