const form = document.getElementById('contact')
const send = form.querySelector('button')
const fields = form.querySelectorAll('input, textarea')
function pending(busy) {
  send.setAttribute('aria-disabled', String(busy))
  for (const field of fields) field.readOnly = busy
}
const status = form.querySelector('[role=status]')
form.addEventListener('submit', async event => {
  event.preventDefault()
  if (send.getAttribute('aria-disabled') === 'true') return
  const data = new FormData(form)
  const body = {
    firstName: data.get('first-name'),
    lastName: data.get('last-name'),
    email: data.get('email'),
    phone: data.get('phone'),
    subject: data.get('subject'),
    message: data.get('message')
  }
  pending(true)
  status.textContent = 'Sending…'
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    if (!response.ok) throw new Error('Rejected')
    form.reset()
    status.textContent = 'Message sent.'
  } catch {
    status.textContent = 'Could not confirm delivery. Check your details or contact us by email.'
  } finally {
    pending(false)
  }
})
form.hidden = false
