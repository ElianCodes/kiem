# create-kiem

Create a Kiem project with a static guide and an interactive counter. Use **Node.js 22.18+** and npm. Choose a new directory name such as `my-site`.

## Node and npm

Check `npm view create-kiem@alpha version` first. If it prints a version, run the commands below. Before the first npm release, or if the tag is missing, use the [source checkout](#run-from-a-source-checkout).

```sh
npm create kiem@alpha my-site
cd my-site
npm install
npm run dev
```

The generator pins the matching version of `@eliancodes/kiem` under the local name `kiem`. This keeps the CLI and `kiem/types` imports consistent with the guide. To preview the files without creating a directory, run `npm create kiem@alpha my-site -- --dry-run --json`.

## Bun (experimental)

```sh
npm create kiem@alpha my-site
cd my-site
bun install
bun --bun run dev
```

Use `--bun` to keep the CLI on Bun when Node is installed. If an offline Bun cache lacks package metadata, try `npm install` in the generated directory, then run `bun --bun run dev`.

## Deno (experimental)

```sh
deno run --allow-read --allow-write npm:create-kiem@alpha my-site
cd my-site
deno install
deno task dev
```

Run the generator with Deno to get native tasks in `deno.json`. These call the local CLI directly. Review project code before running tasks with file, environment and native module permissions.

## Check your project

Open the address printed by Vite. Try the counter at `/` and the meetup walkthrough at `/guide/`. Run these commands in a second terminal inside `my-site`.

| Action | Node | Bun | Deno |
| --- | --- | --- | --- |
| Verify the runtime | `npm run kiem -- doctor` | `bun --bun run kiem doctor` | `deno task kiem doctor` |
| Explain the counter | `npm run kiem -- why / --js` | `bun --bun run kiem why / --js` | `deno task kiem why / --js` |
| Validate routes | `npm run check` | `bun --bun run check` | `deno task check` |
| Build the site | `npm run build` | `bun --bun run build` | `deno task build` |
| Serve the build | `npm run preview` | `bun --bun run preview` | `deno task preview` |

Edit `src/pages/index.kiem` to change the homepage. For layouts, typed loaders, form bindings and deployment options, see the [documentation](https://kiem.build/docs/).

## Run from a source checkout

Start at the Kiem repository root. This version of the generator links your project's `kiem` dependency to the checkout with a relative `file:` path. Keep the two directories together.

```sh
npm ci
npm run build
node packages/create-kiem/index.mjs my-site
cd my-site
npm install
npm run dev
```

To generate Deno tasks locally, replace the generator line with `deno run --allow-read --allow-write packages/create-kiem/index.mjs my-site`, then use `deno install` and `deno task dev` inside the generated project.
