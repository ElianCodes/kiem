import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile, optimize } from '@tailwindcss/node'
import { Scanner } from '@tailwindcss/oxide'

// Keep the source list explicit. Neither a previous build nor the caller's working
// directory should contribute utilities to this site.
export async function assets({ root }) {
  const src = join(root, 'src')
  const base = join(src, 'styles')
  const from = join(base, 'tailwind.css')
  const theme = existsSync(from) ? await readFile(from, 'utf8') : ''
  const compiler = await compile('@import "tailwindcss" source(none);\n' + theme, {
    base,
    from,
    // A linked Kiem checkout may live outside the site's node_modules tree.
    customCssResolver: async (id) =>
      id === 'tailwindcss' ? fileURLToPath(import.meta.resolve('tailwindcss/index.css')) : undefined,
    onDependency() {}, // Each compilation starts fresh, including during development.
  })
  const scanner = new Scanner({
    sources: [{ base: src, pattern: '**/*.{kiem,md,html,ts,js,mjs}', negated: false }],
  })
  const { code } = optimize(compiler.build(scanner.scan()), { minify: true })
  return { stylesheet: code }
}
