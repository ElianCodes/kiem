// Search reorders real links.
const directory = document.querySelector('.doc-index')
if (directory) {
  const search = directory.querySelector('.doc-search')
  const input = search.querySelector('input')
  const status = search.querySelector('[role=status]')
  const groups = directory.querySelectorAll('.doc-group')
  const results = directory.querySelector('#doc-results')
  const entries = [...results.children].map(link => {
    const [tasks, terms] = link.dataset.terms.split('|')
    const title = link.querySelector('strong').textContent.toLowerCase()
    const topic = link.querySelector('span').textContent.toLowerCase()
    return { link, fields: [tasks, title, topic, terms].map(s => s.match(/\.?[\w-]+(?:\.\w+)*/g) || []) }
  })

  // Allow a swapped letter in a task word, never in a flag or directive.
  function transposed(word, tasks) {
    if (!/^[a-z]{4,}$/.test(word)) return false
    for (let i = 1; i < word.length; i++) {
      if (tasks.includes(word.slice(0, i - 1) + word[i] + word[i - 1] + word.slice(i + 1))) return true
    }
  }

  function update() {
    const query = input.value.trim().toLowerCase()
    const words = (query.match(/\.?[\w-]+(?:\.\w+)*/g) || []).filter(w =>
      !/^(a|an|the|of|to|in|into|my|how|do|i|on|is|from|put|for|with|when|it|can|and|which|see)$/.test(w))
    let hits = []
    for (const { link, fields } of entries) {
      let score = 0
      for (const word of words) {
        const exact = fields.findIndex(field => field.includes(word))
        if (exact >= 0) score += [10, 6, 3, 2][exact]
        else if (fields[0].some(term => term.startsWith(word)) || transposed(word, fields[0])) score += 4
        else if (fields.some(field => field.some(term => term.startsWith(word)))) score++
        else { score = 0; break }
      }
      if (query === (link.dataset.slug || link.pathname.split('/').at(-2))) score = 20
      if (score) hits.push({ link, score })
    }
    hits.sort((a, b) => b.score - a.score)
    hits = hits.filter(hit => hit.score >= hits[0].score / 2)
    results.replaceChildren(...hits.map(hit => hit.link))
    results.hidden = !hits.length
    for (const group of groups) group.hidden = !!query
    status.textContent = !query ? '' : !hits.length ? 'No matching sections. Try a shorter search.' :
      hits.length + (hits.length === 1 ? ' section' : ' sections')
  }
  search.hidden = false
  input.addEventListener('input', update)
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      input.value = ''
      update()
    }
    if (event.key === 'Enter') results.firstElementChild?.click()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey &&
        !event.target.closest?.('input, textarea, select, [contenteditable]') && input.getClientRects().length) {
      event.preventDefault()
      input.focus()
    }
  })
  update()
}
