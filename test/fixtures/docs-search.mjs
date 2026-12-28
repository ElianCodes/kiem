// Shared by the directory and future retrieval checks. IDs are independent
// of the site's URL format. A null result means no documented match.
export const queries = [
  ['--max-js', 'cli#check'],
  ['JS', 'cli#check'],
  ['zero JS', 'cli#check'],
  ['model', 'state#model'],
  ['Content-Type', 'error-pages#response'],
  ['data-show', 'state#visibility'],
  ['data-on-submit', 'forms#form'],
  ['UNSUPPORTED_EVENT_DIRECTIVE', 'forms#form'],
  ['INVALID_SHOW', 'troubleshooting#property'],
  ['UNKNOWN_PROPERTY', 'diagnostics#scope'],
  ['conditional visibility', 'state#visibility'],
  ['two way binding', 'state#model'],
  ['put metadata in head', 'layouts#fill'],
  ['show a warning below zero', 'state#visibility'],
  ['meetup schedule', 'guide#data'],
  ['submit JSON', 'forms#api', /form fields.*returns JSON.*send a JSON body/],
  ['exclude a page from the sitemap', 'deployment#site', /automatic exclusions.*No per-page setting/],
  ['JSON-LD', 'cli#check', /byte budgets/],
  ['data-fabricated', null],
  ['--max-jss', null],
  ['draft content collections', null],
]

export const paraphrases = [
  ['sync a checkbox', 'state#model'],
  ['how do I add a meta description', 'layouts#fill'],
  ['hide a negative value', 'state#visibility'],
  ['conditional visibiltiy', 'state#visibility'],
  ['send a JSON request body', 'forms#api', /form fields/],
  ['omit a URL from sitemap', 'deployment#site', /No per-page setting/],
  ['activate a feature', 'cli#extend'],
  ['dynamic URLs', 'routing#generate'],
  ['keyboard menu', 'state#disclosure'],
  ['see which scripts a component added', 'guide#why'],
]
