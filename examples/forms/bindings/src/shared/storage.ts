import type { RequestContext } from 'kiem/types'

export interface SignupStore {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
}

export type SignupRequest = RequestContext<{ SIGNUPS?: SignupStore }>
export const sample = 'reader@example.test'
export const unavailable = 'Bind SIGNUPS to a local KV namespace.'

export async function register({ request, env, executionContext }: SignupRequest) {
  const values = (await request.formData().catch(() => null))?.getAll('email')
  if (values?.length !== 1 || values[0] !== sample)
    return { status: 422, message: 'Use reader@example.test in this demo.' }
  const store = env.SIGNUPS
  if (!store) return { status: 503, message: unavailable }

  // This local demo writes only fixed test values. The response depends on
  // the subscription write. The separate receipt can finish afterwards.
  if (await store.get(sample) === null) {
    await store.put(sample, 'pending')
    executionContext?.waitUntil(store.put('demo-receipt', 'recorded'))
  }
}
