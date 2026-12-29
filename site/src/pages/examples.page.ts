import { starters, projectGroups, counts } from '../shared/gallery'
import { meta } from '../shared/reference'
import pass from '../components/GuestPass.kiem?raw'
import schedule from '../components/Timetable.kiem?raw'
import notice from '../components/MeetupNotice.kiem?raw'

export function load() {
  const talks = [
    { at: '18:30', title: 'HTML that travels', abstract: 'View source on a static page and follow its data back to a build-time loader.' },
    { at: '19:15', title: 'State for a single button', abstract: 'Add a counter, then use kiem why to see exactly what ships.' },
  ]
  return {
    meta: meta('Starters and examples', 'Browse complete Kiem sites, try working components, and run examples for forms, Motion, multilingual routes and deployment.', '/examples/'),
    starters, projectGroups, counts,
    talks, pass, schedule, notice,
    loader: 'export function load() {\n  return { talks: ' + JSON.stringify(talks, null, 2).replaceAll('\n', '\n  ') + ' }\n}',
    list: '<Timetable data-bind-talks="talks" />',
    event: `<MeetupNotice title="The workshop has moved">
  <template slot="label">Room change</template>
  <p>Join us in the greenhouse at 18:30.</p>
</MeetupNotice>`,
  }
}
