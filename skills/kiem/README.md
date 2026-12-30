# Kiem project instructions

Both files are optional and work offline in an installed project. Neither one connects a client, installs a package or grants permission to run loaders.

| File | When to use it | Where it goes |
| --- | --- | --- |
| [Project template](../../templates/agents/AGENTS.md) | Give every contributor the same short checklist. | Merge the relevant lines into the site's `AGENTS.md`. Keep existing instructions, project-specific scripts and conventions. |
| [Kiem skill](SKILL.md) | Give a compatible agent a workflow for templates, render data, browser state and JavaScript budgets. | Copy `SKILL.md` into a project skill folder. For [Codex](https://developers.openai.com/codex/skills/), use `.agents/skills/kiem/SKILL.md` and check that the client discovers `kiem`. |

Review the files at a specific Kiem tag or commit before copying. Keep that revision in your change history. For updates, compare your copy with the next reviewed revision, merge just the changes you want and repeat the [water counter check](https://kiem.build/docs/build-with-ai/#verify). To remove the skill, remove only the copy you installed. To remove the checklist, revert only the lines you added. Reload your client after a change.

[Editor setup](https://kiem.build/docs/build-with-ai/#connect) is separate. If the docs server is unavailable, use the installed CLI and a matching cached reference. In a project with other build steps, keep the full project check in the checklist.
