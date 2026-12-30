// These local names are inputs to the experiment only.
type Note = { title: string; url?: string }
type Metadata = { title: string; url?: string; noindex: boolean }
type Notes = { title: string; items: Note[] }
type Page = { heading: string; draft: boolean; items: Note[]; extra: unknown }

export function load(): Page {
  const options: { draft?: boolean } = {}
  return {
    heading: 'Garden',
    draft: options.draft ?? false,
    items: [{ title: 'Basil' }],
    extra: {},
  }
}
