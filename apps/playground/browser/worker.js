import * as current from 'replay/current'
import * as earlier from 'replay/alpha9'
import { alpha9, currentBuild, previousBuild } from './builds.js'
import * as motion from 'replay/motion'
import { createPreviewWorker } from './preview-worker.js'

// bundle.mjs verifies that alpha.10 and alpha.11 emit identical worker code.
const compilers = new Map([
  [currentBuild.version, current],
  [previousBuild.version, current],
  [alpha9.version, earlier],
])
const preview = createPreviewWorker(version => compilers.get(version), motion)

self.onmessage = ({ data }) => self.postMessage(preview(data))
