// Fresh process for post-install verification. Resolve official package metadata
// from the consumer without evaluating any project or integration modules.
import { resolveFeature } from './feature-packages.js'

const [root, ...features] = process.argv.slice(2)
for (const feature of features) resolveFeature(root, feature)
