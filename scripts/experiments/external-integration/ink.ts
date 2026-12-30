import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Diagnostic } from '@kiemlabs/kiem/types'
import type { assets as tailwind } from '@kiemlabs/tailwind'

// The published CSS signature carries no URL, watched inputs or diagnostic channel.
export const assets: typeof tailwind = async ({ root }) => {
  const ink = (await readFile(join(root, 'ink.txt'), 'utf8')).trimEnd()
  if (!/^#[a-f0-9]{6}$/i.test(ink)) {
    const diagnostic: Diagnostic = {
      code: 'TRIAL_INK', phase: 'build', severity: 'error',
      file: 'ink.txt', line: 1, column: 1, endColumn: 1 + ink.split('\n')[0].length,
      message: 'Expected one six-digit hex color.', hint: 'Use a color such as #164832.',
    }
    throw Object.assign(new Error(diagnostic.message), { diagnostic })
  }
  return { stylesheet: 'body{color:' + ink + '}' }
}
