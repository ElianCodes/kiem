// The full directory stays readable if scripting is unavailable.
const directory = document.querySelector('.doc-index')
if (directory) {
  const search = directory.querySelector('.doc-search')
  const input = search.querySelector('input')
  const status = search.querySelector('[role=status]')
  const groups = [...directory.querySelectorAll('.doc-group')]
  const items = [...directory.querySelectorAll('li[data-terms]')]
  function update() {
    const words = input.value.toLowerCase().trim().split(/\s+/)
    let count = 0
    for (const item of items) {
      item.hidden = !words.every((word) => item.dataset.terms.includes(word))
      if (!item.hidden) count++
    }
    for (const group of groups) group.hidden = !group.querySelector('li:not([hidden])')
    status.textContent = !input.value.trim() ? '' : count === 0 ? 'No entries found. Try a shorter search.' :
      count + (count === 1 ? ' topic' : ' topics')
  }
  search.hidden = false
  input.addEventListener('input', update)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      input.value = ''
      update()
    }
    if (event.key === 'Enter') directory.querySelector('li:not([hidden]) a')?.click()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey &&
        !event.target.matches('input, textarea, select, [contenteditable]') && input.getClientRects().length) {
      event.preventDefault()
      input.focus()
    }
  })
  update()
}
