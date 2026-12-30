# @kiemlabs/tailwind

Use Tailwind CSS v4 in a Kiem project. The add command installs the matching
version of `@kiemlabs/tailwind` as a development dependency. From the project root, run

```sh
npm run kiem -- add tailwind
npm run dev
```

Use complete utility names in your pages and components. The integration scans
`.kiem`, `.md`, `.html`, `.ts`, `.js` and `.mjs` files under `src/`. Files in
`public/` and previous builds do not supply utilities.

To add a theme, create `src/styles/tailwind.css`. Kiem already imports Tailwind.

```css
@theme {
  --color-sprout: #bada55;
}
```

```html
<p class="text-sprout font-bold">First shoots</p>
```

Kiem links the generated stylesheet and adds no browser JavaScript. Builds
use `/_kiem/tailwind-<hash>.css` so the URL changes with the compiled CSS.
Run `npm run kiem -- why / --css` to see the URL and size.
Disabling Tailwind removes the generated stylesheet on the next build and
keeps your theme file.
