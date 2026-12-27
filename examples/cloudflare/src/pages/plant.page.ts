export const render = 'request'

export function load({ request }: { request: Request }) {
  const seed = new URL(request.url).searchParams.get('seed')?.trim().slice(0, 40)
  return { seed: seed || 'Basil', now: new Date().toISOString() }
}
