import * as current from 'replay/current'
import * as legacy from 'replay/alpha11'
import * as earlier from 'replay/alpha9'
import { alpha9, alpha10, currentBuild, previousBuild } from './builds.js'
import * as motion from 'replay/motion'
import { createPreviewWorker } from './preview-worker.js'

// bundle.mjs verifies that alpha.10 and alpha.11 emit identical worker code.
const compilers = new Map([
  [currentBuild.version, current],
  [previousBuild.version, legacy],
  [alpha10.version, legacy],
  [alpha9.version, earlier],
])
// State serialization follows the selected compiler, independently of the preview runtime.
const preview = createPreviewWorker(version => compilers.get(version), motion, [legacy, earlier])

self.onmessage = ({ data }) => self.postMessage(preview(data))
