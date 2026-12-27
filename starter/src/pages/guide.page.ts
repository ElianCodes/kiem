type Command = { command: string; description: string }

export function load() {
  const commands: Command[] = [
    { command: 'kiem dev', description: 'Start a local development server.' },
    { command: 'kiem make page hello', description: 'Create a page at /hello.' },
    { command: 'kiem make component Card', description: 'Create a reusable Card component.' },
    { command: 'kiem add node', description: 'Enable request rendering for routes that opt in.' },
    { command: 'kiem add cloudflare', description: 'Build for Cloudflare Workers with static assets.' },
    { command: 'kiem add tailwind', description: 'Generate CSS from your Tailwind utility classes.' },
    { command: 'kiem check', description: 'Check the project for errors.' },
    { command: 'kiem inspect /', description: 'Inspect the home page and its components.' },
    { command: 'kiem why / --js', description: 'Trace the JavaScript on the home page.' },
    { command: 'kiem doctor', description: 'Check your development environment.' },
    { command: 'kiem build', description: 'Generate the production site.' },
    { command: 'kiem preview', description: 'Serve the production build locally.' },
  ]
  return { commands }
}
