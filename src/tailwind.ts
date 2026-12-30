import { createHash } from 'node:crypto'
import { resolveFeature } from './feature-packages.js'
import { contextualize } from './diagnostic.js'

// Dev regenerates this URL on demand. Builds name the final bytes instead.
export const tailwindPath = '/_kiem/tailwind.css'

export function isTailwindPath(path: string) {
  return path === tailwindPath || /^\/_kiem\/tailwind-[a-f0-9]{12}\.css$/.test(path)
}

export async function tailwindAsset(root: string) {
  const bytes = Buffer.from(await tailwind(root))
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  return { source: `/_kiem/tailwind-${hash}.css`, bytes }
}

export async function tailwind(root: string): Promise<string> {
  const entry = resolveFeature(root, 'tailwind') ?? '@kiemlabs/tailwind'
  const { assets }: typeof import('@kiemlabs/tailwind') = await import(entry)
  try {
    const { stylesheet } = await assets({ root })
    return stylesheet
  } catch (error) {
    throw contextualize(error, 'TAILWIND_FAILED', 'build', {
      file: 'src/styles/tailwind.css', hint: 'Check the stylesheet and its imports, then run kiem check again.',
    })
  }
}
