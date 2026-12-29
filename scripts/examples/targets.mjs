// Keep the app installation limited to this same list. Each repo gets its own token.
export const targets = [
  'examples',
  'starter-blog',
  'starter-business',
  'starter-docs',
  'starter-i18n',
  'starter-lichtlijn',
  'starter-nachtlijn',
  'starter-portfolio',
  'starter-saas',
  'starter-shop',
]

if (import.meta.main) console.log(JSON.stringify(targets))
