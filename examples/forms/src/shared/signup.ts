export async function readSignup(request: Request) {
  const data = await request.formData().catch(() => null)
  const values = data?.getAll('email')
  const value = values?.length === 1 && typeof values[0] === 'string' ? values[0].trim() : ''
  const email = value.length <= 254 && !/[\r\n]/.test(value) ? value : ''
  return { email, valid: /^[^\s@"<>]+@[^\s@"<>]+\.[^\s@"<>]+$/.test(email) }
}
