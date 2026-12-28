// Produce an offline VSIX using the same Vite bundler as the framework.
// The only external modules at runtime are Node built-ins and VS Code itself.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = join(root, 'packages/vscode')
const marketplace = process.argv.includes('--marketplace')
const dist = join(source, 'dist', marketplace ? 'marketplace' : '')
mkdirSync(dist, { recursive: true })
const stage = mkdtempSync(join(dist, 'stage-'))
const out = join(stage, 'extension')
const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
const { name, version, publisher, displayName } = manifest
const { light, dark } = manifest.contributes.languages.find(language => language.id === 'kiem').icon
const languageIcons = [light, dark].map(path => path.replace(/^\.\//, ''))
const filename = name + '-' + version + '.vsix'

async function bundle(input, file, format) {
  const result = await build({
    root, configFile: false, publicDir: false, envDir: false, logLevel: 'error',
    ssr: { noExternal: true },
    build: {
      ssr: true, write: false, minify: false, target: 'node20',
      rolldownOptions: {
        input: join(source, input), external: ['vscode', 'typescript', /^node:/],
        output: { format, entryFileNames: file, codeSplitting: false },
      },
    },
  })
  const [{ output }] = Array.isArray(result) ? result : [result]
  if (output.length !== 1 || output[0].type !== 'chunk' ||
    output[0].imports.some(id => id !== 'vscode' && id !== 'typescript' && !id.startsWith('node:')))
    throw new Error('Expected a self-contained bundle for ' + file)
  writeFileSync(join(out, file), output[0].code)
}

try {
  mkdirSync(join(out, 'syntaxes'), { recursive: true })
  mkdirSync(join(out, 'snippets'))
  for (const file of ['package.json', 'language-configuration.json', 'syntaxes/kiem.tmLanguage.json', 'snippets/kiem.json', 'README.md', 'icon.png', ...languageIcons])
    copyFileSync(join(source, file), join(out, file))
  await bundle('extension.mjs', 'extension.cjs', 'cjs')
  await bundle('server.mjs', 'server.mjs', 'es')
  // Use the same parser as the CLI, never one from the open workspace.
  const ts = join(out, 'node_modules/typescript')
  mkdirSync(join(ts, 'lib'), { recursive: true })
  for (const file of ['package.json', 'LICENSE.txt', 'ThirdPartyNoticeText.txt', 'lib/typescript.js'])
    copyFileSync(join(root, 'node_modules/typescript', file), join(ts, file))
  const license = join(root, 'LICENSE')
  copyFileSync(license, join(out, 'LICENSE.txt'))
  const notices = ['parse5', 'entities'].map(dep =>
    dep + '\n' + readFileSync(join(root, 'node_modules', dep, 'LICENSE'), 'utf8'))
  writeFileSync(join(out, 'ThirdPartyNotices.txt'), notices.join('\n\n'))
  if (marketplace) {
    // Let vsce generate gallery metadata and scan the staged bundle. Dependency
    // discovery is required to include the TypeScript parser and its notices.
    const pkg = join(stage, filename)
    writeFileSync(join(out, '.vscodeignore'), '**/*.map\n**/*.log\n**/.env*\n')
    execFileSync('vsce', ['package', '--out', pkg], { cwd: out, stdio: 'inherit' })
    const entries = execFileSync('unzip', ['-Z1', pkg], { encoding: 'utf8' }).trim().split('\n')
    for (const file of ['extension.cjs', 'server.mjs', 'icon.png', ...languageIcons, 'ThirdPartyNotices.txt',
      'node_modules/typescript/lib/typescript.js', 'node_modules/typescript/LICENSE.txt',
      'node_modules/typescript/ThirdPartyNoticeText.txt'])
      assert.ok(entries.includes('extension/' + file), 'Missing ' + file + ' in Marketplace package')
  } else {
    packageOffline()
  }
  const archive = join(stage, filename)
  assert.deepEqual(execFileSync('unzip', ['-p', archive, 'extension/LICENSE.txt']), readFileSync(license),
    'VSIX license differs from the repository license')
  renameSync(archive, join(dist, filename))
  console.log('Packaged ' + join(dist, filename))
} finally {
  rmSync(stage, { recursive: true, force: true })
}

function packageOffline() {
  writeFileSync(join(stage, 'extension.vsixmanifest'), `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${name}" Version="${version}" Publisher="${publisher}"/>
    <DisplayName>${displayName}</DisplayName>
    <Description xml:space="preserve">${manifest.description}</Description>
    <License>extension/LICENSE.txt</License>
    <Categories>${manifest.categories.join(',')}</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${manifest.engines.vscode}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
  </Assets>
</PackageManifest>`)
  writeFileSync(join(stage, '[Content_Types].xml'), `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Default Extension="js" ContentType="application/javascript"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="mjs" ContentType="application/javascript"/>
  <Default Extension="md" ContentType="text/markdown"/>
  <Default Extension="txt" ContentType="text/plain"/>
</Types>`)
  execFileSync('zip', ['-Xqr', filename, 'extension.vsixmanifest', '[Content_Types].xml', 'extension'], { cwd: stage })
}
