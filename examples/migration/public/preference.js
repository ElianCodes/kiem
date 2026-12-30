const form = document.querySelector('#width')
const input = form.elements.measure
const output = form.querySelector('output')
const apply = () => document.body.style.setProperty('--measure', input.valueAsNumber + 'ch')

try {
  const saved = Number(localStorage.getItem('measure'))
  if (Number.isInteger(saved) && saved >= 35 && saved <= 75) {
    input.value = String(saved)
    apply()
  }
} catch { /* The form still works for the current page. */ }

form.addEventListener('submit', event => {
  event.preventDefault()
  apply()
  try {
    localStorage.setItem('measure', input.value)
    output.textContent = 'Saved for your next visit.'
  } catch {
    output.textContent = 'Applied for this visit.'
  }
})
form.hidden = false
