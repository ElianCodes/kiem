# Releasing Kiem

The framework (`@eliancodes/kiem`) and project generator (`create-kiem`) ship together. The generator depends on that exact framework version. The website, playground and VS Code extension are excluded from npm publication. The extension has its own version and ships as a VSIX attachment.

## Rehearse locally

Use Node 24 and npm 11 from the repository root on macOS or Linux.

```sh
npm ci
npm run release:version -- current
npm run release:check
```

`current` checks the version without changing files. The release check builds Kiem and packs both archives into `.kiem/artifacts/`. It starts a temporary npm registry on loopback and runs `npm create` in a fresh directory with an empty npm cache. The test can fetch missing third-party tarballs from the public URLs in the lockfile. Both Kiem packages always come from the local archives.

The first run verifies that non-interactive defaults create a minimal project and skip Git and dependency installation. The second selects the demo with Tailwind, initializes Git and installs dependencies. It verifies package integrity, starts the dev server on a free port and checks that the counter and stylesheet load. The production build must link to the public guide and CLI reference and leave `/guide/` available for the project to use.

## First release

1. Review the files going to npm, the intended package ownership and license, and the repository visibility. npm publishes public packages even when the GitHub repository is private. A private GitHub release is visible only to people with repository access.
2. Commit the complete project including the workflows. On GitHub, run **Actions → Release → Run workflow** on `main` with **confirm** empty. This runs the CI matrix, including the packaged installer and an offline `npm publish --dry-run`. Inspect the `kiem-release` artifact. It contains two tarballs, the VSIX and `SHA512SUMS`. No version bump is needed for `0.0.1-alpha`.
3. Configure the GitHub environment `npm` for `main` and enable reviewer approval where available. For the first release, download the tested artifact and verify it with `shasum -a 512 -c SHA512SUMS`. As an npm maintainer, publish the framework archive first and the generator second using `npm publish <archive.tgz> --ignore-scripts --access public --tag alpha`. Confirm each upload with npm. The workflow can then verify the matching archives and finish the release without an npm token.
4. To publish, run **Release** on `main` again. Enter the exact version, for example `0.0.1-alpha`, without a leading `v`. Approve the environment if prompted. The workflow tests the selected commit again, verifies the downloaded files and publishes the tested tarballs in order. It checks both immutable versions and npm tags before creating the GitHub release with generated notes and the four attachments.
5. Verify the public install from a new directory outside the repository. For the first alpha, both version queries should print `0.0.1-alpha`.

```sh
npm view @eliancodes/kiem@alpha version
npm view create-kiem@alpha version
npm create kiem@alpha my-site
cd my-site
npm install
npm run check
npm run build
npm run dev
```

Website deployment is separate. After verifying the public commands, deploy the corresponding guide using the [site instructions](../site/README.md).

## Switch to trusted publishing

If a temporary `NPM_TOKEN` was used, remove the bootstrap secret and revoke its token after the initial release. Before the next publish, configure a [GitHub Actions trusted publisher](https://docs.npmjs.com/trusted-publishers/) on **each** npm package. Use owner `ElianCodes`, repository `kiem`, workflow filename `release.yml`, environment `npm` and permission to run `npm publish`. Configure this close to the next release. npm requires the first successful publish within two days of creating a trusted publisher.

The release job runs on a GitHub-hosted runner with Node 24 and OIDC permission. Use npm 11.5.1 or newer. Keep the two package repository URLs in sync with GitHub if the project moves. After verifying trusted publishing, restrict token-based publishing in both packages’ settings.

## Subsequent versions

Run **Actions → Prepare version** on `main`. Choose the intended change. The workflow creates a `release/v…` branch and a pull request. It updates the manifests, lockfile, starter and website badges and the installation channel together. Review and merge it, then use **Release** as above. Ordinary pushes and PRs only run checks.

| Choice | Example | npm tag | GitHub release |
| --- | --- | --- | --- |
| `alpha` | `0.0.1-alpha` → `0.0.1-alpha.1` → `0.0.1-alpha.2` | `alpha` | Prerelease |
| `stable` | `0.0.1-alpha.2` → `0.0.1` | `latest` | Release |
| `alpha` after stable | `0.0.1` → `0.0.2-alpha` | `alpha` | Prerelease |
| `patch`, `minor`, `major` | From `1.2.3` to `1.2.4`, `1.3.0` or `2.0.0` | `latest` | Release |

Enable **Allow GitHub Actions to create and approve pull requests** to let the bot open a PR. Approve its CI run if prompted. If creating the PR fails after pushing the branch, open one from the existing branch. To prepare the same change manually, run `npm run release:version -- alpha` on a new branch, review the diff, run `npm run release:check` and open a PR.

## Recover a partial release

- Re-run the failed job for the same commit while it is still the tip of `main`. The workflow refuses a conflicting Git tag or an npm version with different contents. Matching npm uploads are skipped. A registry error stops the release.
- If an npm tag points to another version, check the package history and owner before correcting it. The workflow never moves an existing tag as part of a retry.
- If only the GitHub step failed, check for a draft or missing assets. Compare the files against `SHA512SUMS` from the same run and complete the draft with the correct commit and prerelease status. A complete existing release is left intact.
- Published npm versions are immutable. If the contents need to change, prepare a new version.

## VS Code Marketplace

The extension uses the publisher ID `kiem-build` and its own numeric version in `packages/vscode/package.json`. Increment it before each subsequent Marketplace release. From a checkout with `npm ci` completed, run the following command to build and scan the Marketplace package with the official CLI.

```sh
npm exec --package=@vscode/vsce@4.1.1 -- npm run vscode:package -- --marketplace
```

Upload the VSIX in `packages/vscode/dist/marketplace/` through [Manage Publishers](https://marketplace.visualstudio.com/manage). Verify the publisher, version and public listing, then install `kiem-build.kiem` in a clean VS Code profile. Try F12 on `<CounterDemo />`, Quick Fix on a misspelled component and Format Document. The offline build remains available through `npm run vscode:package`.

The build stages compiled files and third-party notices before packaging. The Marketplace tool is separate from framework dependencies. When an extension or repository LICENSE is present, the build includes it. Until a project license is chosen, the package contains only the third-party licenses.
