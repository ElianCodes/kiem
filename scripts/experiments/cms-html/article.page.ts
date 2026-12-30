import articles from './fixtures.json'

export function load({ params }: { params: { slug: string } }) {
  const article = articles.find(item => item.slug === params.slug)
  if (!article) throw new Error('Missing fixture')
  // Only the template supplies markup. The original source is for display as text.
  const { title, plant, advice, html: sourceText } = article
  return { title, plant, advice, sourceText }
}
