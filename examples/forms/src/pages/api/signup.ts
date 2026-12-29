import type { RequestContext } from 'kiem/types'
import { readSignup } from '../../shared/signup'

export async function POST({ request }: RequestContext) {
  const { valid } = await readSignup(request)
  if (!valid) return Response.json({ ok: false, field: 'email' }, { status: 422 })
  return Response.json({ ok: true })
}
