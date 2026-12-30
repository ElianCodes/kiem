const topics: Record<string, string> = {
  mcp: `kiem mcp [--root <dir>] [--trust-workspace]

Serve one installed Kiem project over standard input and output on Node.
By default only discovery and project_info are available. Nothing is installed.

  --root             Use this project directory (default: current directory)
  --trust-workspace  Allow the installed CLI to run. Check and route tools run
                     project code and can write caches or perform loader effects.

  kiem mcp --root ./my-site
  kiem mcp --root ./my-site --trust-workspace

Use only with projects, dependencies and clients you trust. Close stdin to stop.`,
  lsp: 'kiem lsp [--stdio] [--root <dir>]\nStart the Kiem language server over stdio. Configure your editor to launch this command.\nUse kiem check --json for a single report.',
  version: 'kiem version\nPrint the installed Kiem version. Equivalent to kiem --version.',
  help: 'kiem help [command]\nList commands or show help for a single command, e.g. kiem help make.',

  why: `kiem why [route] [--js] [--css] [--server] [--links] [--motion] [--source] [--root <dir>] [--json]

Explain what a route ships and when Kiem renders it. Omit the route to
see every page. Defaults to --js, --css and --server. Add --links for destinations.

  --js       Trace bindings, runtime features and authored scripts
  --css      Trace direct stylesheet links, inline <style> blocks and Tailwind
  --motion   Explain experimental motion, preset counts and template locations
  --source   Include the generated CSS with --motion
  --links    Trace local links, anchors and assets in generated HTML
  --server   Identify the page or loader that determines when HTML is generated
  --root     Choose a project directory
  --json     Return route reports and a "reasons" object keyed by route path

  kiem why                     What does each route ship?
  kiem why /                   How does the home page work?
  kiem why / --js --css        Which scripts and styles reach the browser?
  kiem why / --motion --source  How does the browser animate this page?
  kiem why src/content/blog/first.md    Which outputs use this source?
  kiem why /guide --server     Does the guide need a server?
  kiem why /guide --links      Where do links and assets resolve?
  kiem why --css --json        Which stylesheets does each page reference?

JS counts direct, uncompressed bytes. Imports and scripts added at runtime
are excluded. Run only on trusted projects. Static loaders run during analysis.
Request pages report possible output without calling load().

Use kiem inspect to list source files and components. Use kiem check to
enforce a rule, e.g. kiem check /guide --static --max-js 0.`,

  list: `kiem list [--root <dir>] [--json]

Show version, source, compatibility and enabled state for official features.
Read the project manifest and configuration without running loaders or installing packages.
Use kiem doctor --json for project checks alongside this inventory.`,

  update: `kiem update <feature> [...] [--dry-run] [--root <dir>] [--json]

Align the named packages with the installed Kiem version. Repair missing
packages for enabled integrations. Use --dry-run to preview without installing.
This command never updates Kiem itself or enables a disabled feature.
  kiem update markdown tailwind --dry-run`,

  remove: `kiem remove <feature> [...] [--dry-run] [--root <dir>] [--json]

Disable selected features and remove unused exact development pins.
Check source files without running loaders. Preserve user CSS and content.
Use --dry-run to inspect dependencies and blockers without writing files.
Move preset templates or supply their own page loaders before disabling a preset.
  kiem remove cloudflare --dry-run`,

  add: `kiem add <feature> [...] [--dry-run] [--root <dir>] [--json]

Enable one or more features in kiem.config.json. Separate names with spaces.
Published builds install matching packages for adapters, Tailwind and Markdown.
Existing settings are preserved. Repeat calls skip compatible packages.

  markdown    Render Markdown pages and trusted fragments
  blog        Add editable article templates and the Markdown reader
  docs        Add an ordered reference and the Markdown reader
  tailwind    Generate the Tailwind stylesheet
  motion      Enable experimental.motion for native CSS effects and placement
  node        Enable the Node server adapter
  cloudflare  Generate a Wrangler configuration and a Worker when needed
  netlify     Generate a static publish directory with optional _redirects
  vercel      Generate a static Build Output API bundle in dist/.vercel/output

  --dry-run   Preview providers and packages without writing files or installing
  --root      Choose a project directory
  --json      Report added features, providers and affected files

  kiem add blog docs --dry-run
  kiem add markdown tailwind --dry-run
  kiem add node
  kiem add motion

Try <figure data-scroll="fade-up">…</figure> below the fold.
Run kiem why / --motion --source to see the generated CSS.

No page loaders run. Use kiem doctor to review the enabled features.`,

  make: `kiem make <kind> <name> [--dry-run] [--root <dir>] [--json]

Create source files without overwriting existing files or running loaders.
Use a relative route name for a page, loader, API endpoint or form action.

  kiem make page about           Create src/pages/about.kiem
  kiem make loader about         Add src/pages/about.page.ts
  kiem make page 'notes/[slug]'  Create a page and a paths() loader
  kiem make component Card       Create src/components/Card.kiem
  kiem make layout Shell         Create src/layouts/Shell.kiem
  kiem make api signup           Add a GET handler at /api/signup
  kiem make action signup        Add POST to an existing page without a loader

  --dry-run   List planned files without writing them
  --root      Choose a project directory
  --json      Return the file list and dry-run status

For the action example, run kiem make page signup first. API endpoints and
form actions need a server adapter. Use kiem add node or kiem add cloudflare.`,

  dev: `kiem dev [--host [address]] [--port <number>] [--root <dir>]

Start Vite on 127.0.0.1 by default. Open the printed URL and edit src/pages/index.kiem.
Kiem runs loaders as it serves pages and reloads the browser on template edits.

  --host       Listen on all IPv4 interfaces or one local IP. Use a trusted network.
  -p, --port   Choose a local port (default 5173)
  --root       Choose a project directory

  kiem dev --port 5174
  kiem dev --host 192.168.1.20
  kiem dev --root ./my-site

Use kiem build followed by kiem preview to test production output.`,

  build: `kiem build [--root <dir>] [--json]

Run static loaders and replace the previous Kiem build in dist/. Kiem writes
HTML and public assets to dist/client/ and bundles request handlers for the
enabled adapters. Serve only dist/client/ as public files.

  --root   Choose a project directory
  --json   Return route reports and diagnostics

  kiem build
  kiem build --root ./my-site --json

Use kiem check to validate without replacing dist/. Run kiem preview to
serve the finished build locally.`,

  preview: `kiem preview [--host [address]] [--port <number>] [--root <dir>]

Serve dist/ on 127.0.0.1 by default. Static pages use the generated
HTML. Request routes run the bundled handlers. Rebuild after source edits.

  --host       Listen on all IPv4 interfaces or one local IP. Use a trusted network.
  -p, --port   Choose a local port (default 4173)
  --root       Choose a project directory

  kiem build
  kiem preview --port 4174
  kiem preview --host

Use kiem dev for live updates while editing.`,

  routes: `kiem routes [--root <dir>] [--json]

List generated paths and request patterns with their rendering modes,
HTTP methods where applicable and direct, uncompressed JavaScript sizes.
Kiem runs static loaders without replacing dist/ or simulating requests.
Review underscore paths before deployment. An underscore does not hide a route.

  --root   Choose a project directory
  --json   Return the full route reports

  kiem routes
  kiem routes --root ./my-site --json

Use kiem inspect / to find the source files for the home page.`,

  inspect: `kiem inspect [route] [--bindings] [--locale <tag>] [--docs-version <id>] [--js] [--css] [--server] [--links] [--root <dir>] [--json]

Find the page, loader, components or endpoint behind a URL path. Omit the
route to see the whole site. Combine flags to add details to the report.

  --bindings List static provider declarations without running project code
  --locale   Select a published sibling for this exact locale, without fallback
  --docs-version  Require a matching fixed documentation version
  --js       Trace client bindings and scripts
  --css      List stylesheet links, inline styles and Tailwind output
  --server   Explain the rendering mode and request handlers
  --links    Trace local links and assets in generated HTML
  --root     Choose a project directory
  --json     Return route reports and any selected explanations

  kiem inspect --bindings --json
  kiem inspect src/content/blog/first.md
  kiem inspect /
  kiem inspect / --js --css
  kiem inspect --server --json

Except with --bindings, use only on trusted projects. Kiem runs static
loaders across the site before filtering by URL or project-relative source.
Request pages show possible dependencies without calling load().`,

  i18n: `kiem i18n <command> [--root <dir>] [--json]

  init --locales en,nl,fr   Preview suffix changes. The first locale is the default.
  preview                    List filenames reclassified by the current settings.
  extract                    Preview catalog additions and source ranges.
  status | missing | stale   Inspect translations and document editions. Filter with --locale.
  review --locale nl --key nav.home   Accept one reviewed translation.

Only init, extract and review accept --write. Without it no files change.
Run kiem check --i18n for strict translation diagnostics.`,
  check: `kiem check [route] [--i18n] [--static] [--links] [--seo] [--deny-warnings] [--max-js <bytes>] [--root <dir>] [--json]

Validate the project without replacing dist/. Kiem runs static loaders across
the site. Supply a route to limit the rules below to one path.

  --static   Reject request rendering, API endpoints and form actions
  --links    Check local links, anchors, assets and form actions in generated HTML
  --seo      Warn about titles, descriptions, canonicals, Open Graph and JSON-LD
  --deny-warnings  Exit with 1 on SEO warnings (requires --seo)
  --max-js   Limit direct, uncompressed JavaScript bytes per route
             Kiem skips imports and scripts added at runtime.
             Use bytes, kb, kib, mb or mib. Unknown script sizes fail.
  --root     Choose a project directory
  --json     Return route reports and structured diagnostics

  kiem check / --static --max-js 0
  kiem check --links
  kiem check / --seo
  kiem check --seo --deny-warnings --json
  kiem check / --max-js 5kb --json

SEO checks skip request routes, error pages and pages marked noindex.
Even for one route, Kiem compares titles and canonicals across the site.
Site-wide link checks skip request bodies. A request route selected with
--links fails because it has no static HTML. External URLs are never fetched.
Exact POST paths in hostActions are reported separately. Verify those rewrites on your host.
Checks exit with 1 on failure. Use kiem why / --js to trace a budget failure.`,

  doctor: `kiem doctor [--root <dir>] [--json]

Check the runtime, build tools, configuration and page exports without
running page loaders. See which adapters and integrations are enabled.

  --root   Choose a project directory
  --json   Return versions, configuration, routes and server requirements

  kiem doctor
  kiem doctor --root ./my-site --json

Use kiem check to run static loaders and validate the generated pages.`,
}

export async function commandHelp(topic: string): Promise<string | undefined> {
  if (topic === 'create') return (await import('./create-site.js')).createHelp
  if (topic === 'fmt' || topic === 'lint') {
    const flags = topic === 'fmt' ? '[--check]' : '[--fix] [--deny-warnings]'
    return [
      `kiem ${topic} [src/path ...] ${flags} [--scripts] [--root <dir>] [--json]`,
      'Defaults to all .kiem files in src/. No page loaders are executed.',
      topic === 'fmt' ? 'Writes formatted templates. --check reports differences without writing.' :
        'Use --fix for safe edits. --deny-warnings fails CI on warnings as well as errors.',
      'Include --scripts to run the project’s local ' + (topic === 'fmt' ? 'oxfmt' : 'oxlint') + ' on .ts, .js and .mjs files.',
    ].join('\n')
  }
  return Object.hasOwn(topics, topic) ? topics[topic] : undefined
}
