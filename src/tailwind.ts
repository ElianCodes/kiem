import { contextualize, issue } from './diagnostic.js'

// Core owns the public URL and HTML link. The integration only returns CSS.
export const tailwindPath = '/_kiem/tailwind.css'

export async function tailwind(root: string): Promise<string> {
  const { assets } = await import('@kiemlabs/tailwind').catch(error => {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !error.message.includes('@kiemlabs/tailwind')) throw error
    throw issue('MISSING_INTEGRATION', 'config', 'Tailwind requires @kiemlabs/tailwind.', {
      file: 'kiem.config.json',
      hint: 'Install @kiemlabs/tailwind at the same version as Kiem, then run "kiem add tailwind".',
    })
  })
  try {
    const { stylesheet } = await assets({ root })
    return stylesheet
  } catch (error) {
    throw contextualize(error, 'TAILWIND_FAILED', 'build', {
      file: 'src/styles/tailwind.css', hint: 'Check the stylesheet and its imports, then run kiem check again.',
    })
  }
}
