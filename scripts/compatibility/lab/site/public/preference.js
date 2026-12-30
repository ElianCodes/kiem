const theme = document.querySelector('#theme')
function apply(dark) {
  document.documentElement.classList.toggle('dark', dark)
  theme.setAttribute('aria-pressed', String(dark))
}
apply(localStorage.getItem('dark') === 'true')
theme.addEventListener('click', () => {
  const dark = theme.getAttribute('aria-pressed') !== 'true'
  localStorage.setItem('dark', String(dark))
  apply(dark)
})
