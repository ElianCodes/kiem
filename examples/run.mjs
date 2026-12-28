// An explicit checkout experiment. Nothing in the CLI imports this module.
import { spawnSync } from 'node:child_process'
import { watch } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDevServer } from '../lib/dev.js'

const examples = {
  blog: {
    inputs: /^(kiem\.config\.json|src\/(cards\.json|posts\.ts|collection\.ts|content\/[^/]+\.(md|json)))$/,
    prepare: async root => (await import('./blog/feed.mjs')).prepareFeed(root),
  },
  images: {
    inputs: /^(sources\.json|src\/[^/]+\.(png|webp|jpe?g))$/i,
    prepare: async root => (await import('./images/prepare.mjs')).prepare(root),
  },
}

export async function watchExample(name, root, port, log = console.error) {
  const { inputs, prepare } = examples[name]
  // Vite indexes public files when it creates the server.
  await prepare(root)
  const vite = await createDevServer(root, port)
  let timer, pending = Promise.resolve(), closed = false
  function schedule(path) {
    if (closed || (path && !inputs.test(path))) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      pending = pending.then(async () => {
        if (closed) return
        await prepare(root)
        if (!closed) vite.ws.send({ type: 'full-reload', path: '*' })
      }).catch(error => log('Preparation failed for ' + path + ': ' + error.message))
    }, 80)
  }
  const watchers = []
  async function close() {
    closed = true
    clearTimeout(timer)
    for (const watcher of watchers) watcher.close()
    await pending
    await vite.close()
  }
  try {
    // Watch only source directories. Exclude generated components and public files.
    for (const dir of name === 'blog' ? ['', 'src/', 'src/content/'] : ['', 'src/'])
      watchers.push(watch(resolve(root, dir), (_, file) => schedule(file && dir + file)))
    await vite.listen()
    return { vite, close }
  } catch (error) {
    await close()
    throw error
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , name, command, ...args] = process.argv
  if (!Object.hasOwn(examples, name) || !['dev', 'check', 'build', 'routes'].includes(command))
    throw Error('Usage: node examples/run.mjs <blog|images> <dev|check|build|routes>')
  const root = fileURLToPath(new URL(name + '/', import.meta.url))
  if (command === 'dev') {
    if (args.length) throw Error('Example dev uses port 5173 and takes no options')
    const { vite, close } = await watchExample(name, root, 5173)
    vite.printUrls()
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, close)
  } else {
    if (args.some(arg => arg === '--root' || arg.startsWith('--root='))) throw Error('Example root is fixed')
    await examples[name].prepare(root)
    const cli = fileURLToPath(new URL('../bin/kiem.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [cli, command, '--root', root, ...args], { stdio: 'inherit' })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  }
}
