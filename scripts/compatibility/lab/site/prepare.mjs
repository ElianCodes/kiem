import { readFileSync, writeFileSync } from 'node:fs'

const entries = JSON.parse(readFileSync('entries.json', 'utf8'))
const published = entries.filter(entry => !entry.draft).map(({ title }) => ({ title }))
writeFileSync('src/published.json', JSON.stringify(published))
for (const width of [400, 800]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width / 4}" viewBox="0 0 400 100">
  <path fill="#9ad7d8" d="M0 0H400V100H0Z"/>
  <circle fill="#fff6dd" cx="289" cy="48" r="31"/>
  <path fill="#204853" d="M0 65Q100 30 200 65T400 65V100H0Z"/>
</svg>`
  writeFileSync('public/coast-' + width + '.svg', svg)
}
