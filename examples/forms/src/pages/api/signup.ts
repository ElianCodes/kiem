import type { RequestContext } from 'kiem/types'
import { readSignup } from '../../shared/signup'

export async function POST({ request }: RequestContext) {
  const email = await readSignup(request)
  if (!email) return Response.json({ ok: false, field: 'email' }, { status: 422 })
  return Response.json({ ok: true })
}
