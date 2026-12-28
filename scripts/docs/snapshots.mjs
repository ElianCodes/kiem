import { createHash } from 'node:crypto'
import vocabulary from './alpha4-5.json' with { type: 'json' }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { buildIndex, git, root } from './index.mjs'
import releases from './releases.json' with { type: 'json' }

const dir = root + '.kiem/docs/'
mkdirSync(dir, { recursive: true })
const indexes = []
for (const [version, { revision, sha256 }] of Object.entries(releases)) {
  const tag = 'v' + version
  if (git('rev-parse', tag + '^{commit}').trim() !== revision ||
      JSON.parse(git('show', revision + ':package.json')).version !== version)
    throw Error('Release identity mismatch for ' + tag)
  const index = buildIndex({ version, revision, vocabulary })
  const file = dir + version + '.json'
  const output = JSON.stringify(index) + '\n'
  if (createHash('sha256').update(output).digest('hex') !== sha256)
    throw Error('Snapshot drift for ' + version)
  if (existsSync(file)) {
    if (readFileSync(file, 'utf8') !== output) throw Error('Refusing to overwrite ' + version)
  } else writeFileSync(file, output, { flag: 'wx' })
  indexes.push(index)
}
indexes.push(buildIndex())
writeFileSync(root + 'apps/mcp/src/indexes.json', JSON.stringify(indexes) + '\n')
