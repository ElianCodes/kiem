# Node, Bun & Deno

Run Kiem under a specific executable and distinguish runtime compatibility from package installation.

## [Node and npm](#node)

Use Node.js 22.18 or newer and npm. In your generated project, check which runtime the CLI is using and verify the production output.

```shell Terminal · generated project
npm run kiem -- doctor
npm run check
npm run build
npm run preview
```

## [pnpm and Yarn Classic](#scripts)

Run `npm install` in a generated project. These script runners use that existing installation. The pnpm 12 option prevents a second dependency installation.

```shell Terminal · generated project
pnpm --config.verifyDepsBeforeRun=false run build
pnpm --config.verifyDepsBeforeRun=false run check
yarn run build
yarn run check
```

> Choose one script runner.

## [Bun (experimental)](#bun)

Run these commands in the generated project after installing dependencies. Use `--bun` to ensure that the CLI runs on Bun, even when Node is installed.

```shell Terminal · generated project
bun --bun run kiem doctor
bun --bun run check
bun --bun run build
bun --bun run dev
```

> A fresh `bun install` needs access to registry package metadata. You can also use `npm install` and run the scripts with Bun.

## [Deno (experimental)](#deno)

Run the generator under Deno to get native tasks in `deno.json`. If prompted, skip Git and dependency installation to avoid granting subprocess permissions. Review loader code and dependencies before granting file, environment or native module access.

```shell Terminal · parent directory
deno run --allow-read --allow-write npm:create-kiem@alpha my-site
cd my-site
deno install
deno task kiem doctor
deno task build
deno task check
```

## [Test a framework checkout](#checkout)

Contributors can compare the same source tree under each runtime. Use `npm ci` at the repository root first. Deno 2.9.10 failed to import a bundled dependency from the root npm lockfile during a clean `deno install`.

```shell Terminal · repository root
npm ci
npm run build
node scripts/runtime-smoke.mjs node
bun scripts/runtime-smoke.mjs bun
deno run --allow-read --allow-write --allow-env --allow-ffi scripts/runtime-smoke.mjs deno
```

## [Choose a deployment target separately](#output)

Your build tool runs on your machine. Static pages can be served by a file host. For request rendering, form actions and API routes, the Node adapter emits a server and the Cloudflare adapter emits a Worker.

```shell Terminal · inspect a generated site
kiem routes
kiem check --static
kiem why / --server
```
