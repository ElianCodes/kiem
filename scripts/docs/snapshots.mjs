import { createHash } from 'node:crypto'
import alpha12 from './alpha12.json' with { type: 'json' }
import alpha11 from './alpha11.json' with { type: 'json' }
import alpha10 from './alpha10.json' with { type: 'json' }
import alpha9 from './alpha9.json' with { type: 'json' }
import alpha8 from './alpha8.json' with { type: 'json' }
import alpha7 from './alpha7.json' with { type: 'json' }
import alpha6 from './alpha6.json' with { type: 'json' }
import alpha45 from './alpha4-5.json' with { type: 'json' }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { exampleSet } from './examples.mjs'
import { registry } from './diagnostics.mjs'
import { buildIndex, git, root } from './index.mjs'
import releases from './releases.json' with { type: 'json' }

const dir = root + '.kiem/docs/'
mkdirSync(dir, { recursive: true })
const vocabularies = {
  '0.0.1-alpha.4': alpha45,
  '0.0.1-alpha.5': alpha45,
  '0.0.1-alpha.6': alpha6,
  '0.0.1-alpha.7': alpha7,
  '0.0.1-alpha.8': alpha8,
  '0.0.1-alpha.9': alpha9,
  '0.0.1-alpha.10': alpha10,
  '0.0.1-alpha.11': alpha11,
  '0.0.1-alpha.12': alpha12,
}
const indexes = []
for (const [version, { revision, sha256 }] of Object.entries(releases)) {
  const tag = 'v' + version
  if (git('rev-parse', tag + '^{commit}').trim() !== revision ||
      JSON.parse(git('show', revision + ':package.json')).version !== version)
    throw Error('Release identity mismatch for ' + tag)
  const vocabulary = vocabularies[version]
  if (!vocabulary) throw Error('Missing frozen search vocabulary for ' + version)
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
writeFileSync(root + 'apps/mcp/src/diagnostics.json', JSON.stringify(registry(indexes)) + '\n')
const examples = Object.fromEntries(indexes.map(index => [index.version, exampleSet(index)]))
writeFileSync(root + 'apps/mcp/src/examples.json', JSON.stringify(examples) + '\n')
