import { resolveFeature } from './feature-packages.js'
import { contextualize } from './diagnostic.js'

// Core owns the public URL and HTML link. The integration only returns CSS.
export const tailwindPath = '/_kiem/tailwind.css'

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
