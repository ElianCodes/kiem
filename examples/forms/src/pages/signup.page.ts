import type { RequestContext } from 'kiem/types'
import { readSignup } from '../shared/signup'

export async function POST({ request }: RequestContext) {
  const { email, valid } = await readSignup(request)
  if (!valid) return invalidSignup(email)

  // To persist subscriptions, await your own storage call here.
  return new Response(null, { status: 303, headers: { Location: '/thanks/' } })
}

function invalidSignup(email: string) {
  // Escape for the double-quoted value attribute in this HTML response.
  const value = email.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Check your email address</title>
</head>
<body>
  <main>
    <h1>Check your email address</h1>
    <p id="email-error"><a href="#email">Enter one address like sam@example.org.</a></p>
    <form method="post" action="/signup/">
      <label for="email">Email address</label>
      <input id="email" name="email" type="email" autocomplete="email" maxlength="254" required
        aria-invalid="true" aria-describedby="email-error" value="${value}">
      <button type="submit">Check address</button>
    </form>
  </main>
</body>
</html>`, { status: 422, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}
