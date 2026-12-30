# GitHub language recognition

Kiem templates use the `.kiem` extension, markup and the TextMate scope
`text.html.kiem`. GitHub Linguist tracks a language separately from editor
support. There is no upstream submission yet.

## Public usage on 30 December 2026

[Upstream requirements](https://github.com/github-linguist/linguist/blob/ebda35ed17a8c60935e25f0a9845507b1417e479/CONTRIBUTING.md#language-extension-and-filename-usage-requirements)
call for at least 2,000 files for an extension used many times in one
project. Look at files indexed during the preceding year across different
owners and repositories. Exclude forks, unrelated formats and private code.

The [REST code search](https://api.github.com/search/code?q=extension%3Akiem&per_page=100)
returned 70 results in one complete page. All repositories were public
and non-forks. There were 68 templates in Kiemlabs/kiem and two unrelated
dotfiles with the entire name `.kiem`. None of the returned template
paths demonstrated independent adoption. This is a snapshot of a search
index. It omits even some known starters and has no per-file indexing dates.

Before proposing a change, repeat the [public code search](https://github.com/search?q=path%3A%2F%5C.kiem%24%2F+NOT+is%3Afork&type=code).
Record the date, totals, distinct owners, a sample of genuine applications
and the applicable policy. Check the mix manually. Repeated fixtures and
starter copies do not establish adoption.

## Import and samples

The [import job](../.github/workflows/linguist-check.yml) archives this
checkout under the path Linguist would assign to this repository. It
runs the upstream grammar compiler in a disposable checkout, with the
original nested VS Code path. The manifest and repository are MIT licensed.
The check resolves local references, verifies `text.html.basic` in the
upstream registry and checks the generated scope. This does not register
a language on GitHub.

Representative MIT sources from kiem.build are
[Timetable](../site/src/components/Timetable.kiem) for a loop over props,
[GuestPass](../site/src/components/GuestPass.kiem) for native controls with
local state and [SiteHeader](../site/src/components/SiteHeader.kiem) for
ARIA bindings. Keep the attribution in [LICENSE](../LICENSE). The proposed
graph swatch, `#357455`, matches the light-theme editor icon. Its relative
luminance yields 5.55:1 on white and 3.41:1 against `#0d1117`. Keep a text
label with the swatch.

When adoption qualifies, repeat the full upstream submodule and license
workflow, create a markup entry, generate the ID with the upstream tool,
run the classifier and tests, and request maintainer review before submission.
Track upstream acceptance and the subsequent GitHub rollout separately in
[#176](https://github.com/Kiemlabs/kiem/issues/176).
