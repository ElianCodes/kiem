# create-kiem

Start a Kiem site with **Node.js 22.18+** and npm. Run this in a parent directory where `my-site` does not exist yet.

```sh
npm create kiem my-site
```

To select the release channel explicitly, run `npm create kiem@alpha my-site`.

Omit `my-site` to choose a project name in the terminal. Use **↑ / ↓** to move, **Space** to toggle integrations and **Enter** to confirm. **Esc** returns to the previous question and **Ctrl+C** cancels. Kiem waits for your final answer before writing files or running commands.

1. Choose **Minimal** for one static homepage or **Demo** for a working `Counter.kiem`.
2. Select integrations with **Space**. Choose from Tailwind CSS, Markdown, Node.js, Cloudflare, Netlify, Vercel and experimental Motion. Select one host. Netlify and Vercel support static sites. Press **Enter** with nothing selected to skip integrations. You can add them later with `npm run kiem -- add tailwind`.
3. Optionally select project instructions and any clients that should use the public Kiem Docs MCP server. Press **Enter** without selecting anything to skip this step.
4. Choose whether to initialize a local Git repository and install dependencies. Both default to **Yes** in the terminal. If you skip installation, run `npm install` in your new project before starting the dev server.

```sh
cd my-site
npm run dev
```

Edit `src/pages/index.kiem` and open the URL Vite prints. Follow the [meetup guide](https://kiem.build/guide/) or browse the [CLI reference](https://kiem.build/docs/cli/).

The generator pins its matching version of `@kiemlabs/kiem` under the local name `kiem`. If npm cannot find the generator, check `npm view create-kiem@alpha version` or use the [source checkout](#run-from-a-source-checkout).

When you select Tailwind or Markdown, the generator pins the matching optional packages in `devDependencies`. With `--no-install` those pins go into the manifest and the directory stays free of installed dependencies. Motion only needs a configuration flag.

## Choose options up front

Pass generator options after npm’s `--`. Each option skips its corresponding question. See `npm create kiem -- --help` for the full list. Use the first command to preview the files and the second to create a demo project with Tailwind and Markdown.

```sh
npm create kiem my-site -- --template demo --add tailwind,markdown --dry-run --json
npm create kiem my-site -- --template demo --add tailwind,markdown --git --install
```

| Option | Effect |
| --- | --- |
| `--template minimal` or `--template demo` | Choose the starting page. |
| `--add tailwind,markdown` | Choose from `tailwind`, `markdown`, `node`, `cloudflare`, `netlify`, `vercel` and `motion`. Repeat `--add` or separate names with commas. Use `--add none` to skip integrations. |
| `--agents instructions,cursor` | Select `instructions`, `cursor`, `claude`, `vscode` or `codex`. Repeat the flag or separate choices with commas. Use `--agents none` to skip this step. |
| `--git` or `--no-git` | Initialize a local repository or skip Git. |
| `--install` or `--no-install` | Install dependencies now or leave installation to you. |
| `--yes` or `-y` | Use defaults for unanswered questions. |
| `--dry-run` | Preview the plan without writing files or running Git or installation. |
| `--json` | Print a machine-readable result. |
| `--root <dir>` | Use a different parent directory. |

In CI, outside an interactive terminal or with `--yes`, `--dry-run` or `--json`, Kiem skips questions. Unspecified options default to the minimal template, no integrations, no agent files, no Git and no installation. In `npm create --yes kiem my-site -- --yes --install` the first `--yes` lets npm fetch the generator and the second skips Kiem’s questions.

## Optional project instructions and Docs MCP

Preview the exact file names and contents under `agents` in the JSON report. After reviewing them, create the same project with the second command. Drop any clients you do not use.

```sh
npm create kiem my-site -- --agents instructions,cursor,claude,vscode,codex --dry-run --json
npm create kiem my-site -- --agents instructions,cursor,claude,vscode,codex --yes
```

| Choice | File in the new site | What it adds |
| --- | --- | --- |
| `instructions` | `AGENTS.md` | A local workflow for checking versions, diagnostics and JavaScript budgets. Works offline. |
| `cursor` | `.cursor/mcp.json` | A [Cursor](https://cursor.com/guides/coding-agent-mcp) server in `mcpServers`. |
| `claude` | `.mcp.json` | A [Claude Code](https://code.claude.com/docs/en/mcp) project HTTP server in `mcpServers`. Other clients can discover this shared file. |
| `vscode` | `.vscode/mcp.json` | A [VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) editor-managed HTTP server in `servers`. |
| `codex` | `.codex/config.toml` | A [Codex](https://developers.openai.com/codex/mcp/) project server under `mcp_servers`. Codex loads it only after you [trust the project](https://developers.openai.com/codex/config-basic/). |

The wizard lists the selected files before writing. Decline the final confirmation or press **Ctrl+C** to cancel. The generator leaves user settings, permissions and workspace trust alone. Selecting a client adds no dependencies and starts no processes. Git and dependency installation remain separate choices.

Each client entry points `kiem-docs` at `https://mcp.kiem.build/mcp`. Review the settings before connecting. Tool arguments go to a public service. Keep private code and data local. To disconnect, remove just the `kiem-docs` entry in each selected client. You can edit or remove `AGENTS.md` independently.

Kiem rejects duplicate choices, conflicting template files and existing project directories before writing. It leaves even malformed settings untouched. In an existing site, inspect the preview in a fresh directory, validate your configuration and merge only the missing entry by hand. Preserve unrelated servers and your own instructions. A GitHub starter can include its own instructions. Review them before opening it in an agent.

## Start from a public GitHub repository

Preview a starter first. GitHub templates require network access even with `--dry-run`. Replace the repository name with one you trust.

```sh
npm create kiem my-site -- --template Kiemlabs/starter-lichtlijn --dry-run --json
npm create kiem my-site -- --template Kiemlabs/starter-lichtlijn
```

The report includes `source.repository` and `source.revision`. To reproduce the preview, append `#` and the full commit ID to the repository name. You can also use a tag or branch, for example `--template 'owner/repo#v1'`. A moving branch may resolve to a different commit on a later run.

Use a single Kiem site with a page in `src/pages/`. Kiem reads `kiem.config.json`, combines its flags with any explicit `--add` options and generates a new private manifest with the CLI’s matching package versions. It replaces the starter’s scripts and ignores lockfiles, dependencies, dotfiles such as `.env` and `.github`, and build output. Public `.well-known` files are supported. Clone the repository yourself if it requires other dependencies, custom scripts or a workspace.

The CLI contacts GitHub anonymously and reads every file at the resolved commit. It accepts up to 200 files, 2 MiB per file and 10 MiB in total. Links and submodules are rejected. No checkout or project code runs during creation. Git is opt-in with `--git`. Omit `--install` and review the downloaded source before installing or running it. Page loaders and endpoints can execute code when you use Kiem.

## Try Motion (experimental)

[Open a working example](https://play.kiem.build/#motion) and scroll the preview. Switch **Settings → Motion** off to compare. For a new project with `create-kiem` version `0.0.1-alpha.7` or later, select **Motion (experimental)** in the wizard or run the following command.

```sh
npm create kiem my-site -- --add motion --install
```

In an [existing project](https://kiem.build/docs/cli/#motion), run `npm run kiem -- add motion`. Both paths set `experimental.motion` to `true` in `kiem.config.json`. Add `data-scroll="fade-up"` to an element below the first screen of the homepage. Run `npm run kiem -- why / --motion --source` to see the generated CSS. [Browse all presets](https://kiem.build/motion/).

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

Deno uses text prompts and asks about each integration separately. Skip Git and dependency installation to keep subprocess permissions off.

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
node packages/create-kiem/index.mjs my-site
cd my-site
npm run dev
```

To exercise the keyboard prompts and unattended paths, run `node --test test/create-site.test.mjs` after the build. Run `npm run release:check` to verify the packed generator, including the generated site's dependencies.

To generate Deno tasks locally, replace the generator line with `deno run --allow-read --allow-write packages/create-kiem/index.mjs my-site --yes`, then use `deno install` and `deno task dev` inside the generated project.

## License

[MIT](LICENSE)
