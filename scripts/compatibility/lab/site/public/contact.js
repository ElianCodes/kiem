const email = document.querySelector('#email')
const error = document.querySelector('#error')
const status = document.querySelector('[role=status]')
document.querySelector('form').addEventListener('submit', event => {
  event.preventDefault()
  const valid = email.validity.valid
  email.setAttribute('aria-invalid', String(!valid))
  error.textContent = valid ? '' : 'Reply email: Enter a complete email address.'
  status.textContent = valid ? 'Address checked.' : ''
  if (!valid) email.focus()
})
