import { register, type SignupRequest } from '../shared/storage'

export async function POST(context: SignupRequest) {
  const error = await register(context)
  if (error) return new Response(error.message, { status: error.status })
  return new Response(null, { status: 303, headers: { Location: '/thanks/' } })
}
