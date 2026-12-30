import { readFileSync } from 'node:fs'
import { issue } from './diagnostic.js'

export const docsEndpoint = 'https://mcp.kiem.build/mcp'
export const agentOptions = [
  { value: 'instructions', label: 'Project instructions', hint: 'AGENTS.md' },
  { value: 'cursor', label: 'Cursor', hint: '.cursor/mcp.json' },
  { value: 'claude', label: 'Claude Code', hint: '.mcp.json' },
  { value: 'vscode', label: 'VS Code', hint: '.vscode/mcp.json' },
  { value: 'codex', label: 'Codex', hint: '.codex/config.toml' },
]

export function agentSelection(values: string[]) {
  const names = values.flatMap(value => value.split(',').map(part => part.trim()))
  if (names.length === 1 && names[0] === 'none') return []
  if (names.some(name => !agentOptions.some(option => option.value === name)))
    throw issue('USAGE', 'cli', 'Choose --agents instructions,cursor,claude,vscode,codex or use --agents none on its own.')
  if (new Set(names).size !== names.length)
    throw issue('USAGE', 'cli', 'Choose each --agents option once.')
  return names
}

function configuration(client: string) {
  if (client === 'instructions') return readFileSync(new URL('../templates/agents/AGENTS.md', import.meta.url), 'utf8')
  if (client === 'codex') return '[mcp_servers.kiem-docs]\nurl = "' + docsEndpoint + '"\n'
  const group = client === 'vscode' ? 'servers' : 'mcpServers'
  const server = client === 'cursor' ? { url: docsEndpoint } : { type: 'http', url: docsEndpoint }
  return JSON.stringify({ [group]: { 'kiem-docs': server } }, null, 2) + '\n'
}

// Treat the project as an in-memory plan. Never read or edit user configuration.
export function agentFiles(name: string, selected: string[]) {
  const clients = agentSelection(selected)
  return agentOptions.filter(option => clients.includes(option.value)).map(({ value, hint }) => ({
    client: value, file: name + '/' + hint, content: configuration(value),
  }))
}
