import { register, sample, type SignupRequest, unavailable } from '../../shared/storage'

export async function POST(context: SignupRequest) {
  const error = await register(context)
  if (error) return Response.json({ error: error.message }, { status: error.status })
  return Response.json({ ok: true })
}

export async function GET({ env }: SignupRequest) {
  const store = env.SIGNUPS
  if (!store) return Response.json({ error: unavailable }, { status: 503 })
  return Response.json({
    pending: await store.get(sample) === 'pending',
    recorded: await store.get('demo-receipt') === 'recorded',
  })
}
