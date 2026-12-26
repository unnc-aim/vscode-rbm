# Release

One dispatch on `main` releases the extension.

1. Actions → **Release** → **Run workflow** → branch `main` → a version (like `0.1.1`), and **pre-release** ticked or not.
2. The workflow runs the checks, then writes the version into `package.json`, makes one release commit `chore(release): v<version>` with its tag, and pushes both.
3. It packages `vscode-rbm-<version>.vsix`, attaches it to a GitHub Release with generated notes, publishes it to the Visual Studio Marketplace, and to OpenVSX unless it is a pre-release.
4. It fast-forwards `develop` to `main`: the release commit is on both.

The run stops before anything is written while a secret is empty, or while the version is not three numbers or its tag is there already.

## Required setup

Once, before the first release:

| Item                                | Where                                                                                                                                                                                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VSCE_PAT` secret                   | A personal access token of the Visual Studio Marketplace, made under [Publishing Extensions → Getting a PAT](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#getting-a-pat): every accessible organization, and the scope **Marketplace → Manage** |
| `OVSX_PAT` secret                   | An access token of OpenVSX: sign in at open-vsx.org with GitHub, then [user settings → access tokens](https://open-vsx.org/user-settings/tokens)                                                                                                                                  |
| The publisher `unnc-aim`            | On the Marketplace, and the one who made `VSCE_PAT` its member                                                                                                                                                                                                                    |
| The namespace `unnc-aim` on OpenVSX | `pnpm dlx ovsx create-namespace unnc-aim -p <OVSX_PAT>`, run once by a member of the organization                                                                                                                                                                                 |

The secrets go under Settings → Secrets and variables → Actions. They are needed by the **Release** workflow; **Release Preview** needs `VSCE_PAT` alone.

## Versions

A version is three numbers, `0.1.1`, and a pre-release is the same with the box ticked: the tag and the version always agree. A number is released once: the workflow refuses a tag that is there, so a run that failed after its tag takes the next number, or the tag is deleted and the commit undone first.

Users get a pre-release only by choosing it: **Switch to Pre-Release Version** in the menu of the extension, and they stay on the pre-releases until they switch back.

## Preview releases

`release-preview.yml` makes a pre-release of every push to `develop` that changes what the extension ships. One run: the checks → the next version, the latest tag with its last number up by one → `package.json` bumped in a commit that belongs to no branch, only its tag pushed (`develop` stays where it is) → a GitHub pre-release with the commits since the latest tag → the Marketplace, as a pre-release. OpenVSX is left out. Where `VSCE_PAT` is empty, the pre-release stays on GitHub and the run says so with a warning.

A preview spends its number: the next preview, and the next release, take a number that no tag has.

The release commit that the **Release** workflow brings to `develop` starts no preview: a run is skipped when the message of the push starts with `chore(release)`.

## develop and main

`sync-develop.yml` runs on every push to `main` and fast-forwards `develop` to it; it creates `develop` where there is none. A push made by a workflow fires no event, so the **Release** workflow brings `develop` level itself. Where `develop` has commits that `main` lacks, both say so with a warning: merge `develop` into `main` by hand, a release does not write over it.
