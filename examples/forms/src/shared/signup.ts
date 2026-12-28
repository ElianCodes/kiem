export async function readSignup(request: Request) {
  const data = await request.formData().catch(() => null)
  const values = data?.getAll('email')
  if (values?.length !== 1 || typeof values[0] !== 'string') return null

  const email = values[0].trim()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  return email
}
