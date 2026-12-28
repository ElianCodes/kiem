import type { RequestContext } from 'kiem/types'
import { readSignup } from '../shared/signup'

export async function POST({ request }: RequestContext) {
  const email = await readSignup(request)
  if (!email) return new Response('Enter a valid email address.', { status: 422 })

  // To persist subscriptions, await your own storage call here.
  return new Response(null, { status: 303, headers: { Location: '/thanks/' } })
}
