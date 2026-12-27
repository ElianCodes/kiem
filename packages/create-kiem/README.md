# create-kiem

The local Kiem 0.0.1-alpha generator. Run these commands from the framework checkout.

```sh
npm ci
npm run build
node packages/create-kiem/index.mjs my-site
cd my-site
npm install
npm run dev
```

Add `--dry-run --json` to the generator invocation to inspect the file plan. The generated project references the checkout via a local `file:` dependency. Keep the two directories together. Both packages remain private during the alpha.
