// Vite 8.4 bundles is-wsl 3.1.1 for its optional browser launcher. On import
// it probes /proc/sys/fs/binfmt_misc/WSLInterop, which Deno protects even
// with --allow-read. Kiem never auto-opens a browser. Defer that probe on
// Deno/Linux and restore the environment before loading any project code.
async function loadVite() {
  if (!process.versions.deno || process.platform !== 'linux') return import('vite')
  const key = '__IS_WSL_TEST__'
  const previous = process.env[key]
  try {
    process.env[key] = '1'
    return await import('vite')
  } finally {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
  }
}

export const { build, createServer, version, rolldownVersion } = await loadVite()
export type { InlineConfig, ViteDevServer } from 'vite'
