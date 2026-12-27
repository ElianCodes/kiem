export const render = 'request'

export function load({ request }: { request: Request }) {
  const name = new URL(request.url).searchParams.get('name')?.trim().slice(0, 60)
  return { name: name || 'world', now: new Date().toISOString() }
}
