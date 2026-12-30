// The same navigation disclosure, native form and no-script fallback in each build.
export function menu(live) {
  const only = text => live ? text : ''
  const close = live ? 'toggle.click()' : 'setOpen(false)'
  return `<!doctype html>
<html lang="en"><head><title>Updates</title>
<style>.is-paused { font-weight: bold }</style></head>
<body><main${only(' data-state=\'{"open":true,"paused":false}\'')}>
  <div id="menu">
    <button id="toggle" type="button" aria-controls="links" aria-expanded="true" hidden${only(' data-on-click="open = !open" data-live-aria-expanded="open"')}>Menu</button>
    <nav id="links" aria-label="Main"${only(' data-show="open"')}><a id="home" href="/">Home</a></nav>
  </div>
  <form method="get" action="/">
    <button id="pause" class="control" type="button" aria-pressed="false" hidden${only(' data-on-click="paused = !paused" data-live-aria-pressed="paused" data-live-class="is-paused:paused"')}>Pause updates</button>
    <button id="refresh" type="submit" name="refresh" value="once"${only(' data-live-disabled="paused"')}>Refresh</button>
  </form>
  <a id="help" href="#menu">Back to navigation</a>
</main>
<script type="module">
const menu = document.getElementById('menu')
const toggle = document.getElementById('toggle')
const links = document.getElementById('links')
const pause = document.getElementById('pause')
${live ? '' : moduleBehavior}
document.addEventListener('DOMContentLoaded', () => {
  ${close}
  if (!links.hidden) return
  toggle.hidden = pause.hidden = false
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || links.hidden) return
    ${close}
    toggle.focus()
  })
})
</script>
</body></html>`
}

const moduleBehavior = `const refresh = document.getElementById('refresh')
function setOpen(open) {
  links.hidden = !open
  toggle.setAttribute('aria-expanded', String(open))
}
toggle.addEventListener('click', () => setOpen(links.hidden))
pause.addEventListener('click', () => {
  const paused = !refresh.disabled
  pause.setAttribute('aria-pressed', String(paused))
  pause.classList.toggle('is-paused', paused)
  refresh.disabled = paused
})`
