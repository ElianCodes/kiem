// Local host rewrite for the static example. Nothing is sent or saved.
import { fileURLToPath } from 'node:url'
import { serve } from '../../lib/http.js'

export async function mock(request) {
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/api/contact/') return
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
    return new Response(null, { status: 415 })
  const data = await request.json().catch(() => null)
  const fields = ['firstName', 'lastName', 'email', 'phone', 'subject', 'message']
  const valid = fields.every(key => typeof data?.[key] === 'string' && (key === 'phone' || data[key].trim()))
  return new Response(null, { status: valid && data.email === 'reader@example.test' ? 204 : 422 })
}
mock.acceptsWrites = true

if (import.meta.main) {
  await serve(fileURLToPath(new URL('./dist/client/', import.meta.url)), mock, 4174)
  console.log('Open http://127.0.0.1:4174/contact/ and use reader@example.test')
}
