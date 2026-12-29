# @kiemlabs/vercel

From a Kiem project, run `kiem add vercel`, then `kiem check --static` and `kiem build`. The CLI pins the matching adapter version.

Use `dist/` as the staging directory for a prebuilt deployment. Its `.vercel/output/` contains Build Output API v3 configuration, static pages, assets and optional literal 301/302 redirects for GET and HEAD. The root project's Vercel settings are untouched. Only the files under `.vercel/output/static/` are public.

This alpha targets static sites. Omit enforced slash policies. Keep each escaped source pattern within 4,096 characters, including the anchors and any generated slash variant. Request routes, APIs and Kiem form actions require another adapter. Preview the build on your host to verify redirect query handling and CDN behavior before promoting it.

[Deployment guide](https://kiem.build/docs/deployment/)
