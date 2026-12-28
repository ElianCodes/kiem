# RFC · Portable HTTP redirects and canonical paths

**Draft for discussion · 28 December 2026 · baseline [alpha.6](https://github.com/Kiemlabs/kiem/tree/49ba50ab1b6c23212e185861b2ebcd516787e21f)**

**Decision requested** — Should Kiem own the public URL contract and require each deployment target to show how it will serve that contract? Adopt exact local page moves first. Keep native hosting configuration available for everything else.

A reader opens an old bookmark. The first response should send them to the published URL in one hop, with the original query intact. A developer should be able to test that promise before switching domains. An agent should be able to distinguish a compiled rule from a response observed on the network.

This RFC proposes APIs. Alpha.6 does not implement them. It complements [routing #79](https://github.com/Kiemlabs/kiem/issues/79), [loader URLs #72](https://github.com/Kiemlabs/kiem/issues/72), [sitemaps #48](https://github.com/Kiemlabs/kiem/issues/48) and [request parity #50](https://github.com/Kiemlabs/kiem/issues/50).

## What a developer writes

Proposed `kiem.config.json` for a site moving from file-style URLs to Kiem directory indexes. Keep the public URLs stable even if the files move.

```json
{
  "site": "https://www.elian.codes",
  "trailingSlash": "never",
  "redirects": [
    { "from": "/blog/tags/open%20source", "to": "/blog/tags/open-source", "status": 301 },
    { "from": "/rss.xml", "to": "/blog.xml", "status": 301 },
    { "from": "/events-old", "to": "/events", "status": 302 }
  ]
}
```

A rule requires an explicit status. A typo in a permanent redirect can outlive a rollback in browser caches. Start with 302 on a disposable preview URL, then test the intended 301 there before launch. The portable subset is same-origin, literal paths and 301 or 302. A rewrite serves content at the original address. Treat it as a separate feature.

A site with an existing `public/_redirects` can keep it unchanged by omitting Kiem rules. To adopt the example, migrate or explicitly separate the native rules first. The example alone is not a replacement for a site's existing redirect file.

## Evidence from a migration

The Astro reference used file output and no terminal slash. Eight tag slugs contained a space. The port uses hyphens and emits `index.html` inside directories. An earlier check asserted the rule text and fetched the destination. That check missed two real HTTP behaviors.

| Request | Alpha.6 local static server | Wrangler with original rules | Wrangler with both source spellings and drop-trailing-slash |
| --- | --- | --- | --- |
| `/blog/tags/open%20source` | 404 | 301 then 307 then 200 | 301 then 200 |
| `/blog/tags/open%20source/` | 404 | 404 | 301 then 200 |
| `/blog/tags/open-source` | 200 | 307 to the slash form | 200 |
| `/rss.xml` | 404 | 301 to the feed | 301 to the feed |

All eight pairs behaved alike in local Workers Static Assets tests with Wrangler 4.177.0. The canonical link and sitemap in the port both omit the slash. The local network interface list was restricted to loopback for the CLI. This evidence covers a static Worker preview. Production, Pages, mixed Worker routes, Netlify and Vercel still need independent probes.

Run [the dependency-free probe](probe.mjs) against a local copy with the eight aliases and the feed. It performs read-only GET and HEAD requests without following redirects automatically. Use a disposable deployment when testing a real CDN.

```sh
node docs/rfcs/portable-redirects/probe.mjs http://127.0.0.1:8789
```

The local baseline passed **40/104** assertions. It failed 32 requests to slash-ended aliases and 32 requests to their slashless destinations. With both fixes the same probe passed **104/104**. Each run covers 17 sources and nine distinct destinations, two methods and two query variants. The checks compare status and resolved Location, including a query with repeated keys and an escaped plus. They do not measure production caching or page content.

To reproduce without the original site, create an isolated assets directory with a `blog.xml` file and one `blog/tags/<hyphenated-tag>/index.html` per tag listed in the probe. Add a plain `_redirects` file with `/rss.xml /blog.xml 301` and the slashless encoded source for each tag. Run Wrangler locally on port 8789 with that assets directory. For the second run, add the slash-ended source of each tag as shown below, set `assets.html_handling` to `drop-trailing-slash` and restart Wrangler. The probe must exit nonzero on the first run and zero on the second.

## Observable contract

1. **Identity.** Build a table from the final published paths, including concrete generated pages, edition prefixes, request routes, reserved error documents, endpoints and public files. A redirect is a distinct source owner. Preserve loader parameters, route IDs and file locations. Paths are site-root relative. No implicit root claim or inferred production origin.
2. **Spelling.** Match case-sensitively by complete segments. Accept UTF-8 literals and valid percent escapes. Validate the original spelling before URL parsing can remove dot segments. Decode once per segment, then encode to a common URL spelling with uppercase escapes. A space becomes `%20`, a plus stays distinct from a space. Reject malformed escapes, control characters, encoded separators, backslashes, dot segments, doubled separators, ambiguous double encoding, schemes, authorities, queries and fragments in declarations. Treat pattern punctuation as data only where the adapter can escape it unambiguously. Never interpolate request data into a host or header. Invalid incoming paths must follow existing bad-request handling.
3. **Match.** Page aliases own both source slash spellings. File moves such as `/rss.xml` match exactly. Determine the kind from the resolved destination owner, never from a dot in a slug. Keep `/` a single path. Allow an explicit move from an otherwise unowned root. Match aliases before any slash redirect so the first Location already has the final spelling.
4. **Queries.** Match on the path alone. Copy the original query to the destination once, including duplicate keys, ordering, empty values and escaping. Fragments never reach the server. No query predicates or query overrides in v1. Signed URLs and cross-origin short links remain native rules. Avoid copying sensitive query values into diagnostics or logs.
5. **Methods.** GET and HEAD return the configured status and one Location, relative or absolute on the same origin. HEAD has no body. No loader runs for an alias. Kiem handlers return 405 with `Allow: GET, HEAD` for writes to an alias. Never apply page normalization to a POST action or API. A handler can still explicitly return 303 after a successful form submission or 307/308 when preserving a method is intentional. See [HTTP semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.4).
6. **Static boundary.** Static hosts may apply redirects to other methods. Only offer a static read contract on a declared read-only deployment. Report other method behavior as host-controlled. A mixed deployment requires a method-aware executor or verified routing isolation. Reject an unguarded static rule when a write could reach it. Never silently add server compute to a static project.
7. **Finality.** The selected destination must exist and must not itself redirect. Reject self-edges, cycles, chains, unpublished editions, shadowing, duplicates after normalization, and unresolved dynamic targets. Report the full chain and both owners. A request page needs a concrete route match and a deployment probe since a loader may redirect independently. For v1, exclude API endpoints and write-capable destinations. Do not fetch arbitrary URLs during a build.

### Slash policy

| Value | URL generated for a page | Alternate request |
| --- | --- | --- |
| omitted | Preserve today's output including slash-ended generated sitemap URLs | Leave existing host behavior alone |
| `ignore` | Use the slash-ended spelling for generated URLs | Accept both without a Kiem redirect. Report any host normalization |
| `always` | `/guide/` | One permanent redirect from `/guide` |
| `never` | `/guide` | One permanent redirect from `/guide/` |

An explicit page move with no slash setting uses its written destination spelling. Check it against the actual host. With an explicit policy, a contradictory destination produces a suggested correction. Under `ignore`, use the generated spelling for alias destinations. Slash-only normalization may use a host-native 301 or 308 for reads. The explicit alias status must match exactly. Leave public files, endpoints, error responses and unknown paths alone. A missing page must still return 404.

Compute generated links, loader URLs, sitemap entries, locale alternates and suggested canonicals from one function. Check authored canonicals and copied sitemaps without rewriting them. Warn when an internal link takes a redirect. Respect explicit exclusion and noindex decisions independently of routability. Aliases never become alternate pages. A future #79 alias supplies the same input after locale expansion. For example, `/home` and `/thuis` should both point straight to `/nl/thuis/`. No language detection or translation package is required.

## Compilation and ownership

Resolve `routes → published URLs → redirect graph → target plan → staged output`. Start in [project.ts](../../../src/project.ts) and [build.ts](../../../src/build.ts). Share the matcher with dev, [preview and Node](../../../src/http.ts) and [Workers](../../../src/cloudflare.ts). Keep the plan outside `dist/client`. Record a schema version in the private build manifest. Example of one proposed entry:

```json
{
  "schema": 1,
  "target": "cloudflare-workers",
  "rules": [{
    "owner": "kiem.config.json#/redirects/0",
    "sources": ["/blog/tags/open%20source", "/blog/tags/open%20source/"],
    "destination": "/blog/tags/open-source",
    "status": 301,
    "query": "preserve",
    "executor": "assets",
    "verification": "planned"
  }]
}
```

Each expanded source has one executor. An adapter must declare path matching and encoding, allowed statuses, method scope, slash controls, query behavior, ordering, output ownership and limits. Model host normalization as edges alongside authored rules. Validate again after expansion. A wildcard catch-all or platform normalization ahead of an alias can invalidate an otherwise correct graph.

Keep existing config flags. A proposed `--target` selects one packaging plan per invocation. Infer it only from an unambiguous enabled adapter. A pure planning command may describe unbound rules. A deployable build with portable rules requires an explicit or inferred executor. Reject contradictory flags. Existing builds without new options keep today's behavior. A generic static export can be requested explicitly as a handoff, with a private checklist of unserved rules and no claim that redirects work.

Never overwrite or silently concatenate user-owned `_redirects`, `netlify.toml`, `vercel.json`, Wrangler config or server rules. A collision stops emission with a suggested diff. Offer a reviewable native snippet for manual integration. Keep unsupported existing short links, host redirects and conditions in that review. The handoff stays unverified until probed. Never publish config, manifests or source locations as ordinary assets. Write only after validation, with the same rollback guarantees as the build. No API credentials, DNS changes or automatic uploads.

## Deployment targets

These are proposed mappings. Only the local Workers static case above has been exercised here. Each target must pass the same contract tests before being advertised as supported.

| Target | Execution and output | Where to stop |
| --- | --- | --- |
| Dev, preview, Node | Shared lookup before page dispatch or file resolution, after request validation. In preview load the built manifest. A Node build with only redirects needs an explicit server entry or an upstream executor. | Preview models Kiem semantics. Report native files it cannot interpret. Test the actual reverse proxy too. |
| Cloudflare Workers Static Assets | Emit `dist/client/_redirects` and configure `assets.html_handling` in the generated Wrangler config. Use `drop-trailing-slash` for never and `force-trailing-slash` for always. Expand page sources twice. | Check limits after expansion, reserved paths, and host normalization of unrelated files. No claim for requests served by Worker code. |
| Cloudflare Workers mixed | For an existing Worker, put the lookup ahead of the request handler and asset fallback. Route relevant requests through the Worker first. Reuse the current write-aware dispatch. | Verify that asset-first dispatch cannot win. Never emit the same rule twice. Report extra Worker invocations and require explicit opt-in to a changed execution model. |
| Cloudflare Pages | Static `_redirects` in the publish directory. Exclude handled paths from Pages Functions or execute in the Function. | Do not assume Workers asset options exist on Pages. Reject an unachievable slash policy. Count static and dynamic limits separately. |
| Netlify | Emit a single rule per normalized source in publish-directory `_redirects` or provide a reviewed TOML fragment. Check existing files, Pretty URLs, edge handlers and SPA fallbacks. | Netlify normalizes slash variants before rule matching. A slash-only redirect can loop or be ineffective. Never force-shadow a real file. If the requested spelling cannot be served directly, report the mismatch and require a verified alternative. |
| Vercel | For a Kiem-owned Build Output API directory, emit anchored escaped routes with explicit status and Location before filesystem and fallback handling. For existing projects offer a reviewed project config diff. | Do not equate permanent/temporary booleans with exact 301/302. Probe path encoding, query forwarding, clean URLs and global slash settings. Reject conflicting earlier rules or multiple routing owners. |
| Firebase Hosting | Offer an ordered `hosting.redirects` fragment and align `trailingSlash`. Review priority against static files, reserved paths and rewrites. | Verify query handling and exact status. No edits to existing multi-site configuration. |
| S3 with CloudFront | A viewer-request function can consult an exact table before origin lookup. Package a plan for review with that distribution. | Plain object storage and a CDN function are different targets. If the event loses original query ordering or encoding, reject strict preservation. |
| Self-managed Nginx or Apache | Supply reviewed examples for exact redirects at the public server. Include query forwarding and deliberate method handling. | Verify decoded path matching, server prefixes, directory slash behavior and reverse-proxy precedence. No server config writes. |
| GitHub Pages or unknown file host | Provide the explicit static handoff and a list of required HTTP rules. Recommend keeping old URLs or adding a redirect-capable edge. | HTML refresh, JavaScript navigation and a custom 404 cannot satisfy an HTTP redirect contract. |

### Three representations of the same move

Cloudflare Workers Static Assets with `drop-trailing-slash`:

```text
/blog/tags/open%20source  /blog/tags/open-source 301
/blog/tags/open%20source/ /blog/tags/open-source 301
```

Netlify candidate, conditional on the destination being served directly. Test encoded spaces at the edge before accepting it:

```text
/blog/tags/open%20source /blog/tags/open-source 301
```

Vercel Build Output API candidate, one route within a complete adapter output. Use the platform's observed pathname representation. This snippet alone does not establish query forwarding or configure the static destination:

```json
{
  "src": "^/blog/tags/open%20source/?$",
  "status": 301,
  "headers": { "Location": "/blog/tags/open-source" }
}
```

## Feedback for people and agents

Proposed commands, each with a distinct job:

- `kiem check --redirects --target netlify --json` resolves rules offline and reports capability gaps. Include these checks by default when configured.
- `kiem build --target cloudflare-workers` produces artifacts and lists which component serves each rule.
- `kiem preview` tests the shared matcher. Print the native preview command for the selected target and identify any unverified behavior.
- `kiem verify redirects --origin https://preview.example.org` explicitly requests network checks. Limit probes to the given origin and known read-only paths. Inspect Location manually, never forward credentials, and never follow a cross-origin response. Use bounded concurrency and synthetic queries.

Reuse the diagnostics envelope with stable codes, severity, source, related locations, an explanation and a concrete fix. Show target, executor, expansion count and evidence level (`planned`, `emitted`, `local`, `deployed`) separately. Bind observations to a build revision, host and timestamp. Never infer deployment success from emitted files.

| Diagnostic | Outcome | Example fix |
| --- | --- | --- |
| `REDIRECT_CONFLICT` | Error | Show both owners, including generated paths and normalized aliases. Remove one claim. |
| `REDIRECT_INVALID_PATH` / `REDIRECT_MISSING_TARGET` | Error | Correct the path or publish its intended destination. |
| `REDIRECT_LOOP` / `REDIRECT_CHAIN` | Error | Show the path sequence and link directly to the final page. |
| `REDIRECT_UNSUPPORTED` | Error for deployable builds | Identify the missing capability and suggest an appropriate executor. |
| `REDIRECT_OUTPUT_CONFLICT` / `REDIRECT_LIMIT` | Error | Preserve existing files. Show expanded count, applicable limit and alternative. |
| `REDIRECT_LINK` | Warning | Replace an internal link, canonical or sitemap entry with the destination. |
| `REDIRECT_MISMATCH` | Verification failure | Print expected and actual status and redacted Location for each hop. |

## Acceptance and rollout

1. **Core and Node.** Test development, production Node, preview and clean rebuilds. Include nested indexes, generated routes, a missing route, a real file, 404/500, alias removal, duplicate encoded paths, Unicode, encoded slashes, loops, an alias colliding with an API and a POST action that must still return its own 303. Assert zero added client JS and unchanged output on projects without rules.
2. **Workers.** Run the eight-tag probe on static and mixed fixtures in Wrangler and an isolated preview deployment. Check GET, HEAD, duplicate queries, direct 200s, method isolation, a custom 404, and no chains. Test over-limit expansion and user-file collisions. Preserve all existing short links during a migration.
3. **Netlify, Vercel and Pages.** Use the same input on disposable native deployments. Include a conflicting normalization policy as a negative case. Require a reproducible adapter error if a guarantee cannot be met. No platform badge based on local emulation alone.
4. **Further adapters.** Publish the manifest schema and conformance fixtures first. Add Firebase, CloudFront and self-hosted examples only with maintainers and repeatable evidence. Keep the existing native-file workflow available.

For every target, compare sitemap, canonical link, navigation and actual final URL. Test removal of an edition and all aliases from #79. Prove a failed compile preserves the previous build. Keep production credentials and live migrations outside pull-request CI. Roll back by restoring the prior whole artifact and hosting configuration together. Already cached permanent responses can survive that rollback.

**Alternatives considered.** A universal `_redirects` file fails on hosts that ignore it. A universal Worker or function changes cost and deployability for static sites. Per-provider config alone cannot check a route move against the page graph. The shared graph with narrow adapters costs more test infrastructure but keeps these failures visible.

**Open decisions.** Should strict query preservation remain mandatory for all adapters? Should external short links get a later opt-in with a default of dropping query data? Should the first release include a reviewed native-file import tool? Recommended defaults are yes, defer, and defer. No regex, splats, cookies, geolocation, domain migration or general rewrite language in the first release.

## Primary references

- [Workers redirects](https://developers.cloudflare.com/workers/static-assets/redirects/), [HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/), [Pages redirects](https://developers.cloudflare.com/pages/configuration/redirects/)
- [Netlify options](https://docs.netlify.com/manage/routing/redirects/redirect-options/) and [configuration](https://docs.netlify.com/manage/routing/redirects/overview/)
- [Vercel redirects](https://vercel.com/docs/routing/redirects) and [Build Output API](https://vercel.com/docs/build-output-api/configuration)
- [Firebase Hosting](https://firebase.google.com/docs/hosting/full-config), [CloudFront Functions](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/functions-event-structure.html), [Nginx return](https://nginx.org/en/docs/http/ngx_http_rewrite_module.html#return), [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
