# create-kiem

Start a Kiem site with **Node.js 22.18+** and npm. Run this in a parent directory where `my-site` does not exist yet.

```sh
npm create kiem my-site
```

To select the release channel explicitly, run `npm create kiem@alpha my-site`.

Omit `my-site` to choose a project name in the terminal. Press Enter at each prompt to accept the minimal template, skip integrations, initialize Git and install dependencies.

1. Choose **minimal** for one static homepage or **demo** for a working `Counter.kiem`.
2. Enter integration names or numbers separated by commas, for example `tailwind,markdown`. Node and Cloudflare enable server features. You can also add integrations later with `npm run kiem -- add tailwind`.
3. Choose whether to initialize a local Git repository.
4. Choose whether to install dependencies. If you skip this step or your version has no prompts, run `npm install` inside `my-site` before starting the dev server.

```sh
cd my-site
npm run dev
```

Edit `src/pages/index.kiem` and open the URL Vite prints. Follow the [meetup guide](https://kiem.build/guide/) or browse the [CLI reference](https://kiem.build/docs/cli/).

The generator pins its matching version of `@kiemlabs/kiem` under the local name `kiem`. If npm cannot find the generator, check `npm view create-kiem@alpha version` or use the [source checkout](#run-from-a-source-checkout).

## Choose options up front

Pass generator options after npm’s `--`. If `npm create kiem -- --help` does not list `--template`, use the [source checkout](#run-from-a-source-checkout) to try these options. Use the first command to preview the files and the second to create a demo project with Tailwind and Markdown.

```sh
npm create kiem my-site -- --template demo --add tailwind,markdown --dry-run --json
npm create kiem my-site -- --template demo --add tailwind,markdown --git --install
```

| Option | Effect |
| --- | --- |
| `--template minimal` or `--template demo` | Choose the starting page. |
| `--add tailwind,markdown` | Choose from `tailwind`, `markdown`, `node` and `cloudflare`. Repeat `--add` or separate names with commas. Use `--add none` to skip integrations. |
| `--git` or `--no-git` | Initialize a local repository or skip Git. |
| `--install` or `--no-install` | Install dependencies now or leave installation to you. |
| `--yes` or `-y` | Use defaults for unanswered questions. |
| `--dry-run` | Preview the plan without writing files or running Git or installation. |
| `--json` | Print a machine-readable result. |
| `--root <dir>` | Use a different parent directory. |

In CI, outside an interactive terminal or with `--yes`, `--dry-run` or `--json`, Kiem skips questions. Unspecified options default to the minimal template, no integrations, no Git and no installation. In `npm create --yes kiem my-site -- --yes --install` the first `--yes` lets npm fetch the generator and the second skips Kiem’s questions.

## Bun (experimental)

If prompted, skip dependency installation so Bun can install the packages.

```sh
npm create kiem my-site
cd my-site
bun install
bun --bun run dev
```

Use `--bun` to keep the CLI on Bun when Node is installed. If an offline Bun cache lacks package metadata, try `npm install` in the generated directory, then run `bun --bun run dev`.

## Deno (experimental)

If prompted, skip Git and dependency installation to keep subprocess permissions off.

```sh
deno run --allow-read --allow-write npm:create-kiem@alpha my-site
cd my-site
deno install
deno task dev
```

Run the generator with Deno to get native tasks in `deno.json`. These call the local CLI directly. Review project code before running tasks with file, environment and native module permissions.

## Check your project

Run these commands in a second terminal inside `my-site`. The minimal homepage sends 0 B of JavaScript. In the demo, use `why` to trace the browser module to the counter.

| Action | Node | Bun | Deno |
| --- | --- | --- | --- |
| Verify the runtime | `npm run kiem -- doctor` | `bun --bun run kiem doctor` | `deno task kiem doctor` |
| Trace browser JS | `npm run kiem -- why / --js` | `bun --bun run kiem why / --js` | `deno task kiem why / --js` |
| Validate routes | `npm run check` | `bun --bun run check` | `deno task check` |
| Build the site | `npm run build` | `bun --bun run build` | `deno task build` |
| Serve the build | `npm run preview` | `bun --bun run preview` | `deno task preview` |

For layouts, typed loaders, form bindings and deployment options, see the [documentation](https://kiem.build/docs/).

## Run from a source checkout

Start at the Kiem repository root. This version of the generator links your project's `kiem` dependency to the checkout with a relative `file:` path. Keep the two directories together.

```sh
npm ci
npm run build
node packages/create-kiem/index.mjs my-site --yes --install
cd my-site
npm run dev
```

To generate Deno tasks locally, replace the generator line with `deno run --allow-read --allow-write packages/create-kiem/index.mjs my-site --yes`, then use `deno install` and `deno task dev` inside the generated project.

## License

[MIT](LICENSE)
