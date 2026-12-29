import next from '../content/next.md?raw'
import { load as loadGuide } from '../shared/guide'

export function load(context: Parameters<typeof loadGuide>[0]) {
  return {
    ...loadGuide(context),
    motion: null,
    home: null,
    guide: 'page',
    docs: null,
    examplesPage: null,
    next: context.markdown(next),
  }
}
