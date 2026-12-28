export const pageText = page => [page.intro, ...page.sections.map(s => s.markdown)].join('\n\n')
export function exportsFor(index) {
  const identity = (index.version === 'main' ? 'Development (main)' : 'Release ' + index.version) +
    ' · source revision ' + index.revision
  const head = ['# Kiem', identity, '> Kiem renders static HTML by default. Add local interactivity or render individual routes on request.']
  const navigation = [...head, '## Start here',
    '- [Complete Markdown reference](https://kiem.build/llms-full.txt)\n- [Working examples](https://kiem.build/examples/)\n- [Playground](https://play.kiem.build/)']
  const full = [...head]
  let group
  for (const page of index.pages) {
    if (group !== page.group) {
      group = page.group
      navigation.push('## ' + group)
    }
    const description = page.description.replace(/\]\(([#/][^)]*)\)/g, (_, href) => '](' + new URL(href, page.url).href + ')')
    navigation.push(`- [${page.title}](${page.url}) — ${description}`)
    full.push(`[Read online](${page.url}) · [Source](${page.source})`, pageText(page))
  }
  return { 'llms.txt': navigation.join('\n\n') + '\n', 'llms-full.txt': full.join('\n\n') + '\n' }
}

export function checkText(response, text, revision, version) {
  const type = response.headers.get('content-type') ?? ''
  if (response.status !== 200 || !/^text\/(plain|markdown)\b/i.test(type) || !text.startsWith('# Kiem\n'))
    throw Error('Expected the plain-text Kiem reference')
  const label = version === 'main' ? 'Development (main)' : 'Release ' + version
  if (text.split('\n')[2] !== label + ' · source revision ' + revision)
    throw Error('Documentation revision mismatch. Request the exact version through MCP.')
}
