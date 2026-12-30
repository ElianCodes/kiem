# Diagnostic codes

Look up a code from `kiem check --json` or the browser. Choose the reported phase when a code has several meanings. For example, [INVALID_COMPONENT_NAME](#invalid_component_name) can come from scaffolding or project discovery.

Each heading covers `main`. Phase links open the framework source. **Remedy** links lead to guidance for the four codes with worked examples in Docs MCP. **Registered** codes have source locations only. A code missing from the selected version is **unknown**. Check the exact release before applying a fix.

For exact file and line links, use `explain_error` with the code, version and phase. CLI summaries such as `CONSTRAINT`, `LINT_WARNINGS` and `SEO_WARNINGS` use the `cli` category. Read `diagnostics[]` for the individual failures. Oxlint supplies its own rule names at runtime. Only Kiem’s fallback `OXLINT_PARSE_ERROR` is listed.

| Version | Codes | Code and phase pairs |
| --- | ---: | ---: |
| 0.0.1-alpha.4 | 118 | 140 |
| 0.0.1-alpha.5 | 119 | 142 |
| 0.0.1-alpha.6 | 136 | 159 |
| 0.0.1-alpha.7 | 137 | 160 |
| 0.0.1-alpha.8 | 151 | 176 |
| 0.0.1-alpha.9 | 164 | 189 |
| 0.0.1-alpha.10 | 209 | 236 |
| 0.0.1-alpha.11 | 210 | 238 |
| 0.0.1-alpha.12 | 229 | 257 |
| main | 229 | 257 |

The original alpha.4 directory found 4 of the 83 distinct literal first arguments to `issue`. The inventory also follows conditional codes, CLI summaries, browser state checks, warnings and adapters. Regenerate after `npm run build` with `node scripts/docs/diagnostics.mjs --write` in a checkout with all release tags.

## ACCESS_DENIED

Registered · [server](../src/reporter.ts)

## ALREADY_EXISTS

Registered · [scaffold](../src/scaffold.ts)

## AMBIGUOUS_FLAG

Registered · [lint](../src/lint.ts)

## ASSET_CONFLICT

Registered · [build](../src/build.ts)

## BLOG_CONFIG

Registered · [config](../src/blog-provider.ts)

## BLOG_DATE

Registered · [project](../src/blog-provider.ts)

## BLOG_GUID

Registered · [project](../src/blog-provider.ts)

## BLOG_SOCIAL_IMAGE

Registered · [project](../src/blog-provider.ts)

## BLOG_TAG

Registered · [project](../src/blog-provider.ts)

## BROKEN_LINK

Registered · [check](../src/cli.ts)

## BUILD_MISSING

Registered · [server](../src/build.ts)

## CANCELLED

Registered · [cli](../src/create-site.ts)

## CLIENT_BUILD

Registered · [build](../src/build.ts)

## COMPONENT_CYCLE

Registered · [compile](../src/project.ts) · [render](../src/template.ts)

## COMPONENT_SHELL

Registered · [compile](../src/template.ts)

## CONFIG_CHANGED

Registered · [scaffold](../src/scaffold.ts)

## CONFLICTING_ADAPTERS

Registered · [config](../src/adapter-packages.ts)

## CONFLICTING_PACKAGE_MANAGERS

Registered · [scaffold](../src/feature-packages.ts)

## CONSTRAINT

Registered · [cli](../src/cli.ts)

## CONTENT_ARTIFACT_CONFLICT

Registered · [project](../src/content-providers.ts)

## CONTENT_ARTIFACT_EDITION

Registered · [project](../src/content-providers.ts)

## CONTENT_ARTIFACT_PATH

Registered · [config](../src/content-providers.ts)

## CONTENT_CONFIG

Registered · [config](../src/content-providers.ts)

## CONTENT_DATA_CONFLICT

Registered · [loader](../src/route.ts)

## CONTENT_DUPLICATE_EDITION

Registered · [project](../src/content-files.ts)

## CONTENT_LINK

Registered · [project](../src/content-files.ts)

## CONTENT_OWNER

Registered · [config](../src/project.ts) · [project](../src/project.ts) · [scaffold](../src/scaffold.ts)

## CONTENT_PATH

Registered · [project](../src/content-files.ts)

## CONTENT_SOURCE

Registered · [config](../src/content-files.ts)

## CONTENT_TEMPLATE

Registered · [project](../src/project.ts)

## CONTENT_TRANSLATION_UNAVAILABLE

Registered · [project](../src/content-inspection.ts)

## CONTENT_VERSION_UNAVAILABLE

Registered · [project](../src/cli.ts)

## DIST_NOT_OWNED

Registered · [build](../src/build.ts)

## DOCS_UNPLACED_TOPIC

Registered · [project](../src/docs-provider.ts)

## DOCUMENT_CLIENT

Registered · [client](../src/document.ts)

## DOCUMENT_FRONTMATTER

Registered · [parse](../src/document.ts)

## DOCUMENT_HEADING

Registered · [parse](../src/headings.ts)

## DOCUMENT_METADATA

Registered · [parse](../src/document.ts)

## DOCUMENT_SNIPPET

Registered · [parse](../src/document.ts)

## DOCUMENT_SOURCE

Registered · [project](../src/document.ts)

## DOCUMENT_TITLE

Registered · [parse](../src/document.ts)

## DUPLICATE_ATTRIBUTE

Registered · [parse](../src/template.ts) · [validate](../src/template.ts)

## DUPLICATE_COMPONENT

Registered · [project](../src/project.ts) · [scaffold](../src/scaffold.ts)

## DUPLICATE_DATA_ID

Registered · [project](../src/data.ts)

## DUPLICATE_DATA_KEY

Registered · [project](../src/data.ts)

## DUPLICATE_DOCUMENT_FIELD

Registered · [parse](../src/document.ts)

## DUPLICATE_ID

Registered · [lint](../src/lint.ts) · [render](../src/template.ts) · [validate](../src/template.ts)

## DUPLICATE_OUTPUT

Registered · [project](../src/localized-content.ts)

## DUPLICATE_ROUTE

Registered · [project](../src/project.ts) · [scaffold](../src/scaffold.ts)

## DUPLICATE_SLOT

Registered · [compile](../src/template.ts)

## EXPECTED_ARRAY

Registered · [render](../src/template.ts)

## FORMAT_REQUIRED

Registered · [format](../src/oxc.ts)

## GIT_INIT_FAILED

Registered · [scaffold](../src/create-site.ts)

## HANDLER_FAILED

Registered · [loader](../src/endpoint.ts)

## HTML_PARSE_ERROR

Registered · [parse](../src/template.ts) · [validate](../src/template.ts)

## I18N_CATALOG

Registered · [project](../src/messages.ts)

## I18N_CHANGED

Registered · [project](../src/messages.ts)

## I18N_CONFIG

Registered · [config](../src/locales.ts)

## I18N_CONFLICT

Registered · [compile](../src/messages.ts)

## I18N_FILE

Registered · [project](../src/messages.ts)

## I18N_KEY

Registered · [compile](../src/messages.ts)

## I18N_LOCALE

Registered · [project](../src/document.ts)

## I18N_MISSING

Registered · [check](../src/i18n-cli.ts)

## I18N_PATH

Registered · [project](../src/locales.ts)

## I18N_REVIEW

Registered · [project](../src/messages.ts)

## I18N_STALE

Registered · [check](../src/i18n-cli.ts)

## I18N_TEXT

Registered · [compile](../src/messages.ts)

## I18N_UNKNOWN

Registered · [check](../src/i18n-cli.ts)

## I18N_WRAPPER

Registered · [render](../src/localized-content.ts)

## IMPLICIT_FORM_SUBMIT

Registered · [check](../src/lint.ts) · [lint](../src/lint.ts)

## INCOMPATIBLE_INTEGRATION

Registered · [config](../src/document.ts)

## INSTALL_FAILED

Registered · [scaffold](../src/create-site.ts)

## INTEGRATION_INSTALL_FAILED

Registered · [scaffold](../src/install-features.ts)

## INTEGRATION_IN_USE

Registered · [scaffold](../src/scaffold.ts)

## INTEGRATION_VERSION_CONFLICT

Registered · [scaffold](../src/install-features.ts)

## INVALID_ACTION

Registered · [client](../src/client.ts) · [validate](../src/template.ts)

## INVALID_BINDING

Registered · [compile](../src/template.ts)

## INVALID_BODY_LIMIT

Registered · [loader](../src/endpoint.ts)

## INVALID_CLOUDFLARE_BINDINGS

Registered · [config](../src/scaffold.ts)

## INVALID_COMPONENT_NAME

Registered · [project](../src/project.ts) · [scaffold](../src/scaffold.ts)

## INVALID_CONFIG

Registered · [config](../src/scaffold.ts)

## INVALID_CONFIG_JSON

Registered · [config](../src/scaffold.ts)

## INVALID_DATA_CONFIG

Registered · [config](../src/data.ts)

## INVALID_DATA_ID

Registered · [project](../src/data.ts)

## INVALID_DATA_JSON

Registered · [project](../src/data.ts)

## INVALID_DATA_RECORD

Registered · [project](../src/data.ts)

## INVALID_DATA_SOURCE

Registered · [project](../src/data.ts)

## INVALID_DATA_YAML

Registered · [project](../src/data.ts)

## INVALID_DOCS_CONFIG

Registered · [config](../src/docs-provider.ts)

## INVALID_DOMAIN

Registered · [config](../src/scaffold.ts)

## INVALID_EACH

Registered · [compile](../src/template.ts)

## INVALID_EXPRESSION

Registered · [compile](../src/template.ts)

## INVALID_FEATURE_FLAG

Registered · [config](../src/scaffold.ts)

## INVALID_GENERATOR

Registered · [config](../src/scaffold.ts)

## INVALID_HANDLER

Registered · [loader](../src/endpoint.ts)

## INVALID_HANDLER_RESULT

Registered · [loader](../src/endpoint.ts)

## INVALID_HOST_ACTIONS

Registered · [config](../src/scaffold.ts)

## INVALID_ID

Registered · [validate](../src/template.ts)

## INVALID_JSON_SCRIPT

Registered · [compile](../src/template.ts)

## INVALID_JSON_VALUE

Registered · [render](../src/template.ts)

## INVALID_LAYOUT

Registered · [compile](../src/template.ts)

## INVALID_LOAD

Registered · [loader](../src/project.ts)

## INVALID_LOADER_RESULT

Registered · [loader](../src/route.ts)

## INVALID_MARKDOWN_CONTENT

Registered · [render](../src/template.ts)

## INVALID_MARKDOWN_TARGET

Registered · [compile](../src/template.ts)

## INVALID_MODEL

Registered · [client](../src/client.ts) · [validate](../src/template.ts)

## INVALID_MOTION

Registered · [compile](../src/motion.ts)

## INVALID_PACKAGE_JSON

Registered · [config](../packages/cloudflare/index.mjs)

## INVALID_PATHS

Registered · [loader](../src/project.ts)

## INVALID_PATH_PARAMS

Registered · [loader](../src/project.ts)

## INVALID_PROJECT_MANIFEST

Registered · [scaffold](../src/feature-packages.ts)

## INVALID_PROJECT_NAME

Registered · [scaffold](../src/scaffold.ts)

## INVALID_RENDER_MODE

Registered · [loader](../src/project.ts)

## INVALID_ROUTE

Registered · [project](../src/project.ts) · [scaffold](../src/scaffold.ts)

## INVALID_SHOW

[Remedy](https://kiem.build/docs/troubleshooting/#property) · [client](../src/client.ts) · [compile](../src/template.ts) · [validate](../src/template.ts)

## INVALID_SITE

Registered · [config](../src/scaffold.ts)

## INVALID_SLOT

Registered · [compile](../src/template.ts)

## INVALID_STATE

Registered · [client](../src/client.ts) · [validate](../src/template.ts)

## INVALID_STATE_BINDING

Registered · [client](../src/client.ts) · [validate](../src/template.ts)

## INVALID_TEXT_TARGET

Registered · [compile](../src/template.ts)

## JSON_SCRIPT_BODY

Registered · [compile](../src/template.ts)

## JSON_SCRIPT_INTERPOLATION

Registered · [compile](../src/template.ts)

## JS_BUDGET

Registered · [check](../src/cli.ts)

## KIEM_ERROR

Registered · [build](../src/reporter.ts)

## LAYOUT_ROOT

Registered · [compile](../src/template.ts)

## LAYOUT_SHELL

Registered · [compile](../src/template.ts)

## LAYOUT_SLOT

Registered · [compile](../src/template.ts)

## LINT_WARNINGS

Registered · [cli](../src/cli.ts)

## LOADER_FAILED

Registered · [loader](../src/route.ts)

## LOADER_IMPORT

Registered · [loader](../src/project.ts)

## MARKDOWN_DISABLED

Registered · [config](../src/project.ts)

## MISMATCHED_TAG

Registered · [parse](../src/template.ts)

## MISSING_ADAPTER

Registered · [config](../src/cli.ts)

## MISSING_ALT

Registered · [lint](../src/lint.ts)

## MISSING_DATA_YAML

Registered · [config](../src/data.ts)

## MISSING_FILE

Registered · [server](../src/reporter.ts)

## MISSING_HANDLER

Registered · [loader](../src/endpoint.ts)

## MISSING_INTEGRATION

Registered · [config](../src/feature-packages.ts)

## MISSING_PAGE

Registered · [scaffold](../src/scaffold.ts)

## MISSING_PATHS

Registered · [loader](../src/project.ts)

## MISSING_STATE

[Remedy](https://kiem.build/docs/state/#scope) · [validate](../src/template.ts)

## MODULE_NOT_FOUND

Registered · [build](../src/reporter.ts) · [loader](../src/reporter.ts)

## MODULE_SYNTAX

Registered · [parse](../src/reporter.ts)

## MULTIPLE_LOADERS

Registered · [project](../src/project.ts)

## NESTED_CONTROL

Registered · [validate](../src/template.ts)

## NETWORK_INTERFACES

Registered · [server](../src/local-host.ts)

## NODE_VERSION

Registered · [cli](../src/cli.ts)

## NO_PAGES

Registered · [cli](../src/cli.ts) · [project](../src/project.ts)

## NO_SPACE

Registered · [server](../src/reporter.ts)

## NO_STATIC_HTML

Registered · [check](../src/cli.ts)

## OPERATION_DENIED

Registered · [server](../src/reporter.ts)

## OXC_FAILED

Registered · [format](../src/oxc.ts) · [lint](../src/oxc.ts)

## OXC_NOT_INSTALLED

Registered · [format](../src/oxc.ts) · [lint](../src/oxc.ts)

## OXLINT_PARSE_ERROR

Registered · [lint](../src/oxc.ts)

## PATHS_FAILED

Registered · [loader](../src/project.ts)

## PORT_IN_USE

Registered · [server](../src/reporter.ts)

## PUBLIC_SYMLINK

Registered · [build](../src/build.ts)

## REDIRECT_CHAIN

Registered · [config](../src/redirects.ts)

## REDIRECT_CONFLICT

Registered · [config](../src/redirects.ts)

## REDIRECT_INVALID_PATH

Registered · [config](../src/redirects.ts)

## REDIRECT_INVALID_POLICY

Registered · [config](../src/redirects.ts)

## REDIRECT_INVALID_RULE

Registered · [config](../src/redirects.ts)

## REDIRECT_LIMIT

Registered · [config](../packages/vercel/index.mjs)

## REDIRECT_LOOP

Registered · [config](../src/redirects.ts)

## REDIRECT_MISSING_TARGET

Registered · [config](../src/redirects.ts)

## REDIRECT_OUTPUT_CONFLICT

Registered · [config](../src/redirects.ts)

## REDIRECT_SERVER

Registered · [check](../src/cli.ts)

## REDIRECT_UNSUPPORTED

Registered · [config](../src/adapter-packages.ts)

## REDUNDANT_ROLE

Registered · [lint](../src/lint.ts)

## RENDER_FAILED

Registered · [render](../src/route.ts)

## REQUEST_ROUTE

Registered · [check](../src/cli.ts)

## RESERVED_ASSET_PATH

Registered · [build](../src/build.ts)

## RESERVED_DATA_FIELD

Registered · [project](../src/data.ts)

## ROOT

Registered · [cli](../src/cli.ts)

## ROUTE_NOT_FOUND

Registered · [cli](../src/cli.ts)

## SEO_DUPLICATE_CANONICAL

Registered · [check](../src/seo.ts)

## SEO_DUPLICATE_TITLE

Registered · [check](../src/seo.ts)

## SEO_INVALID_CANONICAL

Registered · [check](../src/seo.ts)

## SEO_INVALID_JSON_LD

Registered · [check](../src/seo.ts)

## SEO_INVALID_OG_IMAGE

Registered · [check](../src/seo.ts)

## SEO_INVALID_OG_URL

Registered · [check](../src/seo.ts)

## SEO_MISSING_CANONICAL

Registered · [check](../src/seo.ts)

## SEO_MISSING_DESCRIPTION

Registered · [check](../src/seo.ts)

## SEO_MISSING_OG

Registered · [check](../src/seo.ts)

## SEO_MISSING_TITLE

Registered · [check](../src/seo.ts)

## SEO_MULTIPLE_CANONICAL

Registered · [check](../src/seo.ts)

## SEO_MULTIPLE_TITLES

Registered · [check](../src/seo.ts)

## SEO_OG_URL_MISMATCH

Registered · [check](../src/seo.ts)

## SEO_WARNINGS

Registered · [cli](../src/cli.ts)

## SERVER_BUILD

Registered · [build](../packages/node/index.mjs)

## SOURCE_CHANGED

Registered · [cli](../src/source-tools.ts)

## SOURCE_PATH

Registered · [cli](../src/source-tools.ts) · [format](../src/oxc.ts) · [lint](../src/oxc.ts)

## STATIC_ERROR_PAGE

Registered · [loader](../src/project.ts)

## STATIC_MARKDOWN

Registered · [compile](../src/project.ts)

## STATIC_RESPONSE

Registered · [loader](../src/route.ts)

## SYMLINK

Registered · [scaffold](../src/scaffold.ts)

## TAILWIND_FAILED

Registered · [build](../src/tailwind.ts)

## TEMPLATE_ERROR

Registered · [compile](../src/project.ts)

## TEMPLATE_FETCH_FAILED

Registered · [scaffold](../src/github-template.ts)

## TEMPLATE_TOO_LARGE

Registered · [scaffold](../src/github-template.ts)

## UNCLOSED_CONTROL

Registered · [validate](../src/template.ts)

## UNCLOSED_TAG

Registered · [parse](../src/template.ts)

## UNDERSCORE_ROUTE

Registered · [project](../src/cli.ts)

## UNEXPECTED_CLOSING_TAG

Registered · [parse](../src/template.ts)

## UNKNOWN_COMPONENT

Registered · [compile](../src/template.ts) · [render](../src/template.ts)

## UNKNOWN_DATA_REFERENCE

Registered · [project](../src/data.ts)

## UNKNOWN_FEATURE

Registered · [scaffold](../src/feature-packages.ts)

## UNKNOWN_GENERATOR

Registered · [scaffold](../src/scaffold.ts)

## UNKNOWN_PACKAGE_MANAGER

Registered · [scaffold](../src/feature-packages.ts)

## UNKNOWN_PROPERTY

[Remedy](https://kiem.build/docs/diagnostics/#scope) · [compile](../src/content-bindings.ts) · [render](../src/template.ts)

## UNKNOWN_SLOT

Registered · [render](../src/template.ts)

## UNKNOWN_STATE_KEY

[Remedy](https://kiem.build/docs/troubleshooting/#property) · [client](../src/client.ts) · [validate](../src/template.ts)

## UNKNOWN_TEMPLATE

Registered · [scaffold](../src/github-template.ts)

## UNMATCHED_SELECT_VALUE

Registered · [check](../src/lint.ts)

## UNMEASURED_JS

Registered · [check](../src/cli.ts)

## UNSAFE_ATTRIBUTE

Registered · [render](../src/template.ts)

## UNSAFE_INSTALL_TARGET

Registered · [scaffold](../src/install-features.ts)

## UNSAFE_TEMPLATE

Registered · [scaffold](../src/github-template.ts)

## UNSAFE_URL

Registered · [render](../src/template.ts)

## UNSUPPORTED_ELSE_DIRECTIVE

Registered · [lint](../src/lint.ts)

## UNSUPPORTED_EVENT_DIRECTIVE

Registered · [lint](../src/lint.ts)

## UNSUPPORTED_FILE

Registered · [project](../src/route-files.ts)

## UNSUPPORTED_TEMPLATE

Registered · [scaffold](../src/scaffold.ts)

## UNTERMINATED_INTERPOLATION

Registered · [parse](../src/template.ts)

## USAGE

Registered · [cli](../src/cli.ts) · [scaffold](../src/scaffold.ts)

## VERCEL_ROUTE_LIMIT

Registered · [build](../packages/vercel/index.mjs)

## WORKER_BUILD

Registered · [build](../packages/cloudflare/index.mjs)

## WORKER_NODE_IMPORT

Registered · [build](../packages/cloudflare/index.mjs)

## WORKSPACE_INSTALL

Registered · [scaffold](../src/install-features.ts)
