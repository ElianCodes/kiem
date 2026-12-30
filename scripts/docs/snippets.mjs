const formFiles = ['pages/signup.kiem', 'shared/signup.ts', 'pages/signup.page.ts', 'pages/thanks.kiem', 'pages/api/signup.ts']

const contactFiles = ['kiem.config.json', 'src/layouts/Shell.kiem', 'src/pages/contact.kiem', 'public/shared.js', 'public/contact.js']

// Release snapshots read the docs and examples from their own revision.
// Older releases have an inline contact form and no contact directory.
export function formSources(source) {
  const snippets = {}
  for (const file of formFiles) snippets['src/' + file] = 'examples/forms/src/' + file
  for (const file of contactFiles) {
    if (source.includes('@' + file)) snippets[file] = 'examples/contact/' + file
  }
  return snippets
}

export function formSnippets(read, source) {
  return Object.fromEntries(Object.entries(formSources(source)).map(([name, file]) => [name, read(file).trimEnd()]))
}
