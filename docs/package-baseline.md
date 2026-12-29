# What does a plain Kiem site install?

From a clean checkout run the following with Node 24 and npm.

```sh
npm ci
npm run release:check
node scripts/measure-install.mjs
```

The last command installs local archives in two temporary directories outside the workspace. It seeds npm with the checkout lock and checks every installed dependency against a known integrity. It counts regular file bytes, excludes links and npm’s hidden lockfile, and lists native binaries. These are installed sizes. Network transfer, filesystem allocation and JS sent to a browser are different measurements.

## Baseline at [alpha.8](https://github.com/Kiemlabs/kiem/commit/c1d816f952b984d16b95985adc6a23d313dbeb0a)

Linux x64, Node 24.24.0, npm 11.21.3. Repeated with a warm offline cache on 29 December 2026.

| One static route | Core archive | Installed packages | Installed bytes | Native binaries | Direct browser JS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Plain HTML | 142,464 B | 41 | 76,503,351 | 3 | 0 B |
| Markdown, Tailwind and Cloudflare | 142,464 B | 41 | 76,503,351 | 3 | 0 B |

The plain site installed Oxide (3,042,488 B), Rolldown (22,309,712 B) and Lightning CSS (10,032,264 B). Measure again after each extraction. A transitive dependency shared with Vite can remain installed. Both pages must render the heading. Only the full project should link the compiled utility and emit Wrangler configuration.

## Adding an official package

Register its workspace and add the public name, directory and exact archive files to [the release list](../scripts/release-packages.json) before the installer. README, LICENSE and package.json are always required. Keep matching alpha versions in the package and lock. Run the packed smoke test to verify each import in an isolated consumer, then exercise the feature in a real project. Rehearse interrupted publication with `node --test test/release*.test.mjs`. Verify npm publishing permissions for each new name before releasing it.

The proposed release flow uploads each immutable version under the public `candidate` tag first. The normal channel only moves once all versions pass integrity checks. The installer moves last. After a partial upload, retry the same workflow with the same archives. npm cannot update a group of tags atomically, so verify all channels after any failure. A different digest or newer channel blocks that retry.
