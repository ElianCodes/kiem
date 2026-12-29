# Kiem for Visual Studio Code

Write [Kiem](https://kiem.build/) templates with syntax highlighting, completions, diagnostics and formatting. The extension includes the language server. Open your project folder and a `.kiem` file to start.

## Try it in a new project

With Node.js 22.18 or newer, create a site. If prompted, choose the demo template and install dependencies.

```sh
npm create kiem@alpha my-site
cd my-site
code .
```

If the generator skipped installation, run `npm install` in `my-site`. If the `code` command is unavailable, choose **File → Open Folder** in VS Code and select `my-site`. Open `src/pages/index.kiem` and press **F12** on the counter component to see its implementation.

## File icons

The Explorer and editor tabs use the Kiem sprout for `.kiem` files in light and dark themes. File icon themes can override or hide language icons. If you see a generic file, check **Preferences: File Icon Theme** and reload the window after updating the extension.

## Editing templates

- Start typing `<Cou` or `data-e` and use completion.
- Cmd-click a component on macOS, Ctrl-click on Windows or Linux, or use F12. The hover also contains a clickable file link.
- In `data-each="post of posts"`, follow `post` in `{{ post.title }}` to its local declaration. Follow `posts` to the adjacent page loader. Literal fields can go straight to their key in the first array item. For computed data Kiem falls back to the closest source it can identify. Save loader changes before navigating.
- In `data-show="!open"` or `data-show="count >= 2"`, hover over the key to see its type and available comparisons. Press **F12** on the key to find its declaration in the nearest literal `data-state` object. After the key, type a space for valid operators. Quick Fix can correct a misspelled key while keeping the comparison intact.
- Inside a form, a button with `data-on-click` can also submit the form. Use **Quick Fix** to add `type="button"` for a local action. For an intentional submit, write `type="submit"`.
- Use Format Document to format a template. Set `editor.formatOnSave` for `[kiem]` to format on save.
- Try a misspelling such as `<Coutner />`. Use Quick Fix to review a suggested correction.
- Insert `kiem-toggle` for a labelled checkbox that controls a panel with local state. Rename `open` once to update the state, checkbox and panel together. Press Tab to edit the checkbox label, then Tab again to add the panel content.
- Use `kiem-details` for a native disclosure with a summary and no JavaScript.
- Type `kiem-page`, `kiem-each`, `kiem-if`, `kiem-bind`, `kiem-state`, `kiem-tag` or `kiem-slot` to insert a snippet.

The bundled language server checks open documents without running your loaders. Use **Kiem: Show Output** to inspect startup and **Kiem: Restart Language Server** to reconnect. **Kiem: Check Project** and **Kiem: Why This Route** run the locally installed CLI on saved files in a trusted workspace. These commands may execute project code, including static loaders.

## Try experimental Motion

With Kiem 0.0.1-alpha.7 or later, run `npm run kiem -- add motion` in your project. The extension picks up the saved `experimental.motion` setting in `kiem.config.json` while your template stays open.

Type `<figure data-scroll="` and choose `fade-up`. Hover over the value to see how scrolling controls the effect. Try `fdae-up` and use **Quick Fix** to correct just the preset. On an `<ol>`, the suggestions also include `stack`.

Set `experimental.motion` to `false` or remove it to turn off Motion completions, hovers and diagnostics. [Try Motion in the browser](https://kiem.build/motion/).

## Format on save

Add this entry to your VS Code settings to format only Kiem templates.

```json
{
  "[kiem]": {
    "editor.defaultFormatter": "kiem-build.kiem",
    "editor.formatOnSave": true
  }
}
```

[Getting started](https://kiem.build/docs/getting-started/) · [Guide](https://kiem.build/guide/) · [Report an issue](https://github.com/Kiemlabs/kiem/issues)

## Local development

From the framework checkout, run `npm run vscode:package` with Node and zip. Use `npm run ide -- /path/to/your-site` for an isolated VS Code installation. Reinstall after a rebuild with `npm run ide -- --install-only` and reload the editor window.

Other LSP clients can start the local executable `node_modules/.bin/kiem-lsp --stdio` from the project directory. Register it for `.kiem` files with language ID `kiem`. Diagnostics cover syntax and static template checks. Run `kiem check --json` for loader and render diagnostics.
