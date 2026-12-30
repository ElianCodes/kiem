import * as current from 'replay/current'
import * as previous from 'replay/previous'
import { currentBuild, previousBuild } from './builds.js'
import * as motion from 'replay/motion'
import { createPreviewWorker } from './preview-worker.js'

const preview = createPreviewWorker(version =>
  version === currentBuild.version ? current : version === previousBuild.version ? previous : null, motion)

self.onmessage = ({ data }) => self.postMessage(preview(data))
