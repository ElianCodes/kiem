# @kiemlabs/node

Build a standalone Node.js server for Kiem request pages, API routes, form
actions and redirects. In a Kiem project, run

```sh
npm run kiem -- add node
npm run build
node dist/server.mjs
```

A plain static site needs only `dist/client/`. When a server is required, copy
the whole `dist/` directory, including `server/` and `client/`. The generated
entry bundles the handler and runs without the build tooling installed.

The default address is `127.0.0.1:3000`. Set `HOST` and `PORT` to change it.
Behind a proxy, set `KIEM_ORIGIN` to the external origin, or configure the
project's `site`. On SIGTERM or SIGINT the server drains active requests for
up to `KIEM_SHUTDOWN_TIMEOUT_MS` milliseconds (default 10000).
