# Releasing Kiem

**Merge the bot’s release PR into `main` to publish.** An ordinary push or feature merge updates the proposal. Closing the PR without merging it publishes nothing. Running **Release** manually only rehearses the release.

## Review a release PR

1. After a push to `main`, [Prepare version](../.github/workflows/version.yml) collects changes since the current npm version’s Git tag. It maintains one PR from `release/from-v<current-version>`. Further pushes refresh that PR.
2. Review the changelog, every public npm manifest in the [release list](../scripts/release-packages.json), the generator’s pinned dependency, the lockfile, version badges and installation commands. Check whether `packages/vscode/package.json` has a higher version than at the previous release tag. Only that change schedules a Marketplace update.
3. Check CI before merging. With a configured release App, GitHub starts the checks on each proposal automatically. The default Actions bot needs approval when GitHub prompts you. If the branch is stale, run **Actions → Prepare version** on `main` to refresh it before merging. Keep feature work in separate PRs.
4. Merge when ready. [Release](../.github/workflows/release.yml) runs on the push to `main` that changes `package.json`. Changes that leave the framework version untouched skip publication. For a version change, the workflow looks up the merged PR for the exact commit, checks the bot, source repository and branch, then regenerates the proposed tree from its first parent. A missing PR or a different tree stops the release before either publisher runs.
5. After testing the merge commit, the workflow publishes each missing archive under the public `candidate` tag. The [release list](../scripts/release-packages.json) puts the framework first, integrations and adapters next, and the installer last. After verifying all immutable versions and archive digests, the workflow moves the installation tags in that order. It checks the registry versions, file integrity and npm tags before creating the Git tag and GitHub release. It then tests the public installation and publishes any scheduled extension update.

Every green push to `main` [deploys the website and docs](../site/README.md) together, independently of package publication. The playground is deployed separately.

The public install command is `npm create kiem my-site`. Until the first stable release, the workflow advances `latest` only after verifying every archive on `alpha`. Once a stable version exists, preview releases use only `alpha`. The unscoped generator pins the corresponding `@kiemlabs/kiem` release under the local alias `kiem`. Existing projects pinned to `@eliancodes/kiem` can keep their lockfiles.

## Start release PR checks automatically

Use a dedicated private GitHub App owned by Kiemlabs. Install it **only on
Kiemlabs/kiem** with Contents and Pull requests read/write and the required
metadata access. Disable webhooks. Keep it separate from the example update
app. No npm, Actions administration, private key or personal token is needed.

[GitHub requires approval for pull requests made with its built-in token](https://docs.github.com/en/actions/concepts/security/github_token).
Configure [workload federation](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/workload-federation-in-github-apps)
for the repository and `refs/heads/main`. Limit the policies to these paths.

| Caller | Events | Reusable workflow |
| --- | --- | --- |
| `.github/workflows/version.yml` | `push` and `workflow_dispatch` | Direct |
| `.github/workflows/release.yml` | `push` | `Kiemlabs/kiem/.github/workflows/version.yml@refs/heads/main` as `job_workflow_ref` |

Set two **repository Actions variables**. `KIEM_RELEASE_APP_CLIENT_ID` is
the App client ID. `KIEM_RELEASE_BOT_ID` is the numeric user ID from
`gh api 'users/<app-slug>[bot]' --jq .id`, distinct from the App and
installation IDs. Leave both unset for the built-in bot. A partial setup
or an unexpected bot stops preparation before it can push.

Run **Prepare version** on `main` after a normal merge. Check the author
and the two automatic PR workflows. A pre-existing Actions PR keeps its
original author until it merges. The App token is scoped to the one repo
and supplies both Git and the PR API. The release verifier accepts only
the existing Actions bot or the configured numeric bot identity, and still
checks the entire release tree. This never approves a workflow or merges
a PR. Keep the bot ID configured until any open App release has finished.

## Choose a version

The default `auto` increments the current alpha or picks a patch after a stable release. To change the proposal, run **Prepare version** on `main` with an explicit bump. Later pushes preserve that choice for the pending release.

| Bump | Example | npm tag |
| --- | --- | --- |
| `alpha` | `0.0.1-alpha` → `0.0.1-alpha.1` | `alpha` |
| `alpha` after stable | `0.0.1` → `0.0.2-alpha` | `alpha` |
| `stable` | `0.0.1-alpha.2` → `0.0.1` | `latest` |
| `patch`, `minor`, `major` | From `1.2.3` to `1.2.4`, `1.3.0` or `2.0.0` | `latest` |

## Rehearse locally

Use Node 24 and npm 11 from the repository root on macOS or Linux.

```sh
npm ci
npm run release:version -- current
npm run release:check
```

`current` checks the version without changing files. The release check builds Kiem and packs all public workspaces into `.kiem/artifacts/`. It starts a temporary npm registry on loopback and runs `npm create` in a fresh directory with an empty npm cache. The test can fetch missing third-party tarballs from the public URLs in the lockfile. All Kiem packages come from the local archives.

The first run verifies that non-interactive defaults create a minimal project and skip Git and dependency installation. The second selects the demo with `--add tailwind,motion`, initializes Git and installs dependencies. It verifies package integrity, starts the dev server on a free port and checks that the counter and stylesheet load. The production build must link to the public guide and CLI reference and leave `/guide/` available for the project to use.

The installed CLI also builds the minimal project before and after `kiem add motion`. Two figures using `data-scroll="fade-up"` must share the same stylesheet as one. Its contents must match `kiem why / --motion --source`. Removing the final attribute must drop the stylesheet from the page and the build output. Each build must ship zero JavaScript.

Each integration gets a fresh project created with `--add` and `--no-install`. The rehearsal checks each exact pin before installing it and compares the lockfile integrity with its local tarball. For Node and Workers it builds an endpoint, removes the installed dependencies and calls the generated handler. Netlify and Vercel checks inspect static output and redirect rules. These tests run locally. Record host deployments separately.

The plain project must contain none of the six optional packages. Enabling a feature with an absent package must fail during diagnosis, checking, development and building, before the project loader runs. The previous output must remain intact. A legacy project must be able to preview, install and re-add both Markdown and Tailwind without changing its flags.

The [package lifecycle test](../scripts/release-smoke.mjs) exercises the [CLI upgrade path](../site/src/content/docs/cli.md#extend) for [migration guidance](https://github.com/Kiemlabs/kiem/issues/53) and [upgrade testing](https://github.com/Kiemlabs/kiem/issues/55). The temporary registry serves a synthetic older Markdown release. The rehearsal checks an offline failure, byte-for-byte metadata recovery, retry, repair after losing an installed module, removal blockers, and a final rebuild. The fixture never modifies an archive intended for publication.

To inspect what npm would publish, run this on the release branch after the rehearsal. Use the same npm version as the workflow. Check that the names and versions match the release list.

```sh
for archive in .kiem/artifacts/*.tgz; do
  npm publish "$archive" --dry-run --ignore-scripts --offline --access public \
    --registry=https://registry.npmjs.org/ --tag candidate || exit 1
done
```

This command keeps every archive local. A successful dry run leaves registry permissions and trusted publishing untested.

## One-time setup

Before the first automated release, check the following settings.

- **GitHub Actions** needs **Allow GitHub Actions to create and approve pull requests** in the repository settings. The workflow opens and updates the PR. A maintainer decides when to merge.
- **GitHub Environments** should allow only the `main` branch to deploy to `npm` and `marketplace`. Both jobs run from the push to `main`. Leave PR refs out of the deployment rules.
- **npm** — Configure [trusted publishing](https://docs.npmjs.com/trusted-publishers/) separately for **every public package** with owner `Kiemlabs`, repository `kiem`, workflow `release.yml` and environment `npm`. Allow both `npm publish` and `npm dist-tag`. The workflow pins npm 11.21.3 to support OIDC for both commands. For a name requiring a first upload, use the exact verified tarball from the merged release with public access and the `candidate` tag. Configure trust for that name, then retry the original release workflow. The verified version must match byte for byte. Remove any temporary `NPM_TOKEN` when switching to OIDC and revoke it after verifying the new setup.
- **VS Code Marketplace.** For publisher `kiem-build`, configure [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#_publish-with-github-actions-and-trusted-publishing) with the same owner, repository and workflow and the environment `marketplace`. The job uses `@vscode/vsce@4.1.1` with `--oidc`. To ship an update, increment the independent numeric version in `packages/vscode/package.json` in a feature PR.

Time the setup close to publication. A [new trusted publisher](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry) expires unless it completes its first successful publication within two days. Check each publisher before merging the first release that includes its package. An existing grant for the framework covers only that package.

| npm package | What to verify |
| --- | --- |
| `@kiemlabs/kiem` | Framework and installed CLI |
| `@kiemlabs/markdown` | Markdown content integration |
| `@kiemlabs/tailwind` | Tailwind CSS integration |
| `@kiemlabs/node` | Node server output |
| `@kiemlabs/cloudflare` | Cloudflare assets and Worker output |
| `@kiemlabs/netlify` | Netlify static output |
| `@kiemlabs/vercel` | Vercel static output |
| `create-kiem` | Installer pinned to the same framework version |

## Example update PRs

Before merging a release PR, check [Starter and example rehearsal](../.github/workflows/example-check.yml). It runs when a proposal changes the root package manifest or the rehearsal and update tooling. Two read-only jobs log each public repository's main commit and run its usual checks in a disposable clone. They install the proposed framework and selected integrations from local archives. Each new lockfile must resolve to the archive's version, local path and SHA-512 digest. The jobs have no publishing credentials. This check is separate from verifying the published npm packages.

To reproduce the check on a machine with Git and registry access, run `npm run release:pack` after installing the workspace dependencies. Then run `node scripts/examples/rehearse.mjs examples` and `node scripts/examples/rehearse.mjs starters`. These commands download and execute public project tests. Use an isolated environment without credentials. Compare the logged revisions when rerunning a check after a project changes.

Once **Verify the public npm installation** passes on a release push, [the update workflow](../.github/workflows/update-examples.yml) runs separately for each [listed repository](../scripts/examples/targets.mjs). A manual release rehearsal cannot open PRs. Each starter gets one reviewable PR. The `examples` repository groups the demos and integrations in one PR. The bot never merges.

The planner preserves the exact `kiem` npm alias. From `0.0.1-alpha.9` onward it pins enabled integrations and adapters to the same release. It resolves fresh v3 lockfiles outside the target checkout, with install scripts disabled, so review transitive changes too. To preview changes in a **clean disposable clone**, run `node scripts/examples/plan.mjs /path/to/clone <published-version>` and inspect its Git diff. This writes files locally and makes no GitHub changes.

The private **Kiemlabs Example Updates** app needs Contents and Pull requests read/write only on the listed repositories. When adding a repository, update the installation and the list together. Its GitHub Actions workload federation policy trusts a `push` to `Kiemlabs/kiem` on `main` via `.github/workflows/release.yml`, with `job_workflow_ref` equal to `Kiemlabs/kiem/.github/workflows/update-examples.yml@refs/heads/main`. Keep the policy in sync if renaming either workflow. The client ID in the workflow is public. Each token covers one target. No private key or personal token is needed.

Follow the PR links in the release summary. A fresh runner without app access tests each proposed commit. An example failure leaves the npm release in place. For a transient test failure, retry the failed verification job. If the example itself needs a fix, merge it into that repository’s main branch. Rerun its **update** job on the original release run so the bot refreshes the PR and the dependent verification tests the new commit. Retrying verification alone would test the old commit again. The app reuses its `automation/kiem` branch, skips current pins and refuses downgrades or manual commits on that branch. Keep manual fixes on a separate branch.

If the updater itself needs a fix, retrying the original run would execute the old code. To request a fresh set of example PRs, change `scripts/examples/refresh.json` in the fix PR. Set `version` and `revision` to the current public version and its exact release commit. Increment `attempt` to repeat for the same version. The push verifies the tag, published GitHub release and installer. Only the example update jobs run for this request. A signed GitHub commit must retain the example app as author and its recorded base as the final parent when GitHub is the committer.

## Verify or retry

Inspect the `kiem-release` artifact for one npm archive per entry in the release list, the VSIX and `SHA512SUMS`. After a Marketplace update, verify [kiem-build.kiem](https://marketplace.visualstudio.com/items?itemName=kiem-build.kiem) in a clean VS Code profile.

An accepted npm upload can take several minutes to appear in the registry. The workflow waits for the published versions and tags to resolve to the tested archives. With eight packages and two installation tags, the job may have to wait for 24 writes to become visible. It retries reads for up to six minutes per version or tag, sharing ten minutes across the whole batch. Each upload runs at most once per attempt.

The publisher verifies the framework before uploading the optional integrations. It uploads those archives in order so npm can replicate them together, then verifies each digest before uploading the generator. Tag updates still happen one package at a time. A missing version or tag can use at most six minutes of the twenty-minute verification budget.

If publication fails, check the registry and **re-run the failed jobs on the original Release run for the push to main**. This keeps the same commit and version. Matching npm uploads are skipped. Investigate conflicting package contents or tags before retrying. For an incomplete GitHub release, compare its assets with the tested checksums. If the published code needs a fix, ship a new version.
