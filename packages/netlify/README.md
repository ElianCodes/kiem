# @kiemlabs/netlify

Run `kiem add netlify` in a Kiem project, then `kiem check --static` and `kiem build`. The CLI pins the matching adapter version. Set the Netlify publish directory to `dist/client`.

Enable Pretty URLs. Kiem writes exact 301 and 302 moves to `_redirects`. Choose either Kiem redirects or your own `public/_redirects`. Netlify matches both slash spellings of a source, including file aliases. Leave `trailingSlash` unset.

Keep `%20`, `%2B` and `%C3%A9` encoded. The CDN distinguishes a raw `+` from `%2B`. Local handlers can miss encoded rules because they decode paths before matching. No manual TOML rules are needed.

For a page destination of `/docs`, Kiem writes `docs.html`. For `/docs/`, it writes `docs/index.html`. Targeting both spellings of the same page fails the build.

This adapter serves static sites. Use Node or Cloudflare for request routes, APIs and Kiem form actions. Keep POST endpoints separate from redirect aliases. Test a deploy preview with the [migration fixture](https://github.com/Kiemlabs/kiem/blob/main/docs/redirects.md#verify-the-migration-fixture).

[Deployment guide](https://kiem.build/docs/deployment/)
