import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { parse } from 'yaml'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import worker from '../src/worker.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
const article = read('site/src/content/docs/build-with-ai.md')
const blocks = new Map(marked.lexer(article).filter(t => t.type === 'code').map(t => [t.lang, t.text]))
const endpoint = 'https://mcp.kiem.build/mcp'
const page = 'site/dist/client/docs/build-with-ai/index.html'

test('each setup example names the public endpoint and preserves the client format', () => {
  const http = { type: 'http', url: endpoint }
  const server = { 'kiem-docs': http }
  assert.deepEqual(JSON.parse(blocks.get('json .cursor/mcp.json')), { mcpServers: { 'kiem-docs': { url: endpoint } } })
  assert.deepEqual(JSON.parse(blocks.get('json .mcp.json')), { mcpServers: server })
  assert.deepEqual(JSON.parse(blocks.get('json .vscode/mcp.json')), { servers: server })
  assert.equal(blocks.get('toml .codex/config.toml'), '[mcp_servers.kiem-docs]\nurl = "' + endpoint + '"')
  const skill = read('skills/kiem/SKILL.md')
  const metadata = parse(skill.split('---')[1])
  assert.equal(metadata.name, 'kiem')
  assert.ok(metadata.description.includes('Kiem'))
  for (const instructions of [skill, read('templates/agents/AGENTS.md')]) {
    for (const term of ['data-if', 'data-show', 'version --json', 'check --json', '--max-js 0', '--js', 'edit.before'])
      assert.ok(instructions.includes(term), term)
    for (const [, path, anchor] of instructions.matchAll(/\(https:\/\/kiem\.build(\/docs\/[^#)]+)(?:#([\w-]+))?\)/g)) {
      const file = read('site/dist/client' + path + 'index.html')
      if (anchor) assert.ok(JSDOM.fragment(file).getElementById(anchor), path + anchor)
    }
  }
  assert.equal(JSON.parse(read('site/dist/kiem-manifest.json')).routes.find(r => r.path === '/docs/build-with-ai').jsBytes, 0)
  assert.ok(read(page).includes('kiem-docs'))
  assert.ok(read('site/dist/client/llms-full.txt').includes('kiem-docs'))
})

test('discover and replay both calls from the guide, preserving the installed revision', async t => {
  const client = new Client({ name: 'first-session', version: '1' })
  const env = { DOCS_LIMIT: { limit: async () => ({ success: true }) } }
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), {
    fetch: (input, init) => worker.fetch(new Request(input, init), env),
  }))
  t.after(() => client.close())
  const { tools } = await client.listTools()
  const call = async name => {
    assert.ok(tools.some(tool => tool.name === name))
    const result = await client.callTool({ name, arguments: JSON.parse(blocks.get('json ' + name)) })
    assert.ok(!result.isError)
    return JSON.parse(result.content[0].text)
  }
  const found = await call('search_docs')
  const section = await call('get_docs')
  assert.equal(section.id, found.results[0].id)
  assert.equal(section.version, found.version)
  assert.equal(section.revision, found.revision)
  assert.ok(section.source.includes('/' + found.revision + '/'))
  assert.match(section.markdown, /drops < 0/)
})

// Use the exact registry dependency pinned by the public snippet checker.
// Keep CLI input independent of responses from the remote server.
test('offline project instructions work with generated minimal and demo starters', t => {
  const base = mkdtempSync(join(tmpdir(), 'kiem-onboarding-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const pkg = join(root, 'apps/mcp/node_modules/kiem-snippet')
  const bin = join(pkg, 'bin/kiem.mjs')
  for (const template of ['minimal', 'demo']) {
    execFileSync(process.execPath, [bin, 'create', template, '--template', template, '--yes', '--root', base])
    const dir = join(base, template)
    const pages = join(dir, 'src/pages')
    const modules = join(dir, 'node_modules')
    mkdirSync(modules)
    symlinkSync(pkg, join(modules, 'kiem'), 'junction')
    writeFileSync(join(dir, 'AGENTS.md'), read('templates/agents/AGENTS.md'))
    function run(status, ...args) {
      const p = spawnSync(process.execPath, [join(modules, 'kiem/bin/kiem.mjs'), ...args, '--json'],
        { cwd: dir, encoding: 'utf8', timeout: 30000 })
      assert.equal(p.status, status, p.error?.message ?? p.stderr + p.stdout.slice(0, 400))
      return JSON.parse(p.stdout)
    }
    const version = run(0, 'version').version
    assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'))).devDependencies.kiem, 'npm:@kiemlabs/kiem@' + version)
    if (template === 'minimal') {
      writeFileSync(join(pages, 'water.kiem'), blocks.get('kiem src/pages/water.kiem'))
      assert.equal(run(0, 'check', '/', '--static', '--max-js', '0').routes[0].jsBytes, 0)
    }
    const [route] = run(0, 'why', template === 'minimal' ? '/water' : '/', '--js').routes
    assert.ok(route.jsBytes > 0)
    assert.ok(route.clientSources.includes(template === 'minimal' ? 'src/pages/water.kiem' : 'src/components/Counter.kiem'))
    const blog = join(pages, 'blog.kiem')
    const broken = '<article data-each="post of posts">\n  <h2>{{ posts.title }}</h2>\n</article>'
    writeFileSync(blog, broken)
    writeFileSync(join(pages, 'blog.page.ts'), "export function load() { return { posts: [{ title: 'Sow basil' }] } }")
    const [finding] = run(1, 'check').diagnostics
    assert.equal(finding.code, 'UNKNOWN_PROPERTY')
    const { line, column, endColumn, edit } = finding
    assert.equal(broken.split('\n')[line - 1].slice(column - 1, endColumn - 1), edit.before)
    assert.equal(edit.after, 'post.title')
    writeFileSync(blog, broken.replace(edit.before, edit.after))
    const result = run(0, 'check', '/blog', '--static', '--max-js', '0')
    assert.deepEqual(result.diagnostics, [])
    assert.equal(result.routes.find(r => r.path === '/blog').jsBytes, 0)
  }
})
