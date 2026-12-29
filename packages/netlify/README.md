# @kiemlabs/netlify

Run `kiem add netlify` in a Kiem project, then `kiem check --static` and `kiem build`. The CLI pins the matching adapter version. Set the Netlify publish directory to `dist/client`.

Kiem writes literal 301/302 moves to `_redirects` when configured. Choose either Kiem redirects or your own `public/_redirects`. Netlify normalizes trailing slashes before matching, so the adapter emits one rule per source. Omit enforced slash policies.

This alpha targets static sites. Request routes, APIs and Kiem form actions require another adapter. Netlify controls method and query handling. Test these on a deploy preview before promoting a build.

[Deployment guide](https://kiem.build/docs/deployment/)
