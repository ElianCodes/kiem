import assert from 'node:assert/strict'
import { deflateSync, inflateSync } from 'node:zlib'
import test from 'node:test'
import { examples } from '../browser/examples.js'
import { decodeShare, encodeShare, readShare, sourceBytes } from '../browser/share.js'
import { defaults, previousBuild } from '../browser/builds.js'

const legacy = draft => '#code=1.' + Buffer.from(JSON.stringify(draft)).toString('base64url')
const zipped = data => '#code=2.' + deflateSync(data).toString('base64url')

test('the codec emits v2 only for shorter URLs and reads old links without guessing their versions', () => {
  const tiny = { template: '<hr>', data: '{}', css: '' }
  assert.deepEqual(readShare(legacy(tiny)), { inputs: tiny, requested: null })
  assert.deepEqual(readShare(zipped(JSON.stringify(tiny))), { inputs: tiny, requested: null })
  for (const { template, data, css, motion } of examples) {
    const draft = { template, data, css, ...(motion ? { motion: true } : {}) }
    const hash = encodeShare(draft)
    assert.match(hash, /^#code=2\.[\w-]+$/)
    assert.ok(hash.length < legacy({ ...draft, ...defaults }).length)
    assert.deepEqual(decodeShare(legacy(draft)), draft)
    assert.deepEqual(decodeShare(hash), draft)
    // An independent zlib implementation must see the same UTF-8 envelope.
    assert.deepEqual(JSON.parse(inflateSync(Buffer.from(hash.slice(8), 'base64url'))), { ...draft, ...defaults })
  }
})

test('release identities are separate from compression and cannot point to code URLs', () => {
  const inputs = { template: '<hr>', data: '{}', css: '' }
  const requested = { compiler: previousBuild.version, previewRuntime: defaults.previewRuntime }
  for (const hash of [legacy({ ...inputs, ...requested }), encodeShare(inputs, requested)])
    assert.deepEqual(readShare(hash), { inputs, requested })
  for (const invalid of [{ compiler: '1.0.0' }, { ...requested, compiler: 'https://other.invalid/app.js' },
    { ...requested, previewRuntime: '../other.js' }, { ...requested, compiler: '1.2.3-' + 'x'.repeat(48) }])
    assert.throws(() => readShare(legacy({ ...inputs, ...invalid })), /Invalid release/)
})

test('compressed drafts preserve broken JSON, literal line endings, Unicode and Motion', () => {
  const draft = {
    template: '<p>café & 🌱</div>\r\n',
    data: ' \t{"é":"森💧", }\n',
    css: 'p { color: teal }\n'.repeat(100),
    motion: true,
  }
  const hash = encodeShare(draft)
  assert.match(hash, /^#code=2\./)
  for (const candidate of [hash, legacy(draft), zipped(JSON.stringify(draft))])
    assert.deepEqual(decodeShare(candidate), draft)
})

test('both formats honor the source limit, including escaped controls and split surrogates', () => {
  const escaped = { template: '\0'.repeat(39998), data: '{}', css: '', motion: true }
  assert.ok(legacy(escaped).length > 320000)
  const boundary = { template: '🌱'.repeat(9999), data: '{}', css: 'é' }
  for (const draft of [escaped, boundary]) {
    assert.equal(sourceBytes(draft), 40000)
    assert.deepEqual(decodeShare(legacy(draft)), draft)
    assert.deepEqual(decodeShare(encodeShare(draft)), draft)
    const over = { ...draft, css: draft.css + '!' }
    assert.throws(() => encodeShare(over), /Project too large/)
    assert.throws(() => decodeShare(legacy(over)), /Project too large/)
    assert.throws(() => decodeShare(zipped(JSON.stringify(over))), /Project too large/)
  }
  // An isolated surrogate in one file cannot be paired with another file.
  const split = { template: 'x'.repeat(39996) + '\ud83c', data: '\udf31', css: '' }
  assert.equal(sourceBytes(split), 40002)
  assert.throws(() => encodeShare(split), /Project too large/)
})

test('damaged, truncated, unsupported and excessively expanding fragments fail closed', () => {
  const good = encodeShare(examples[0])
  const corrupt = Buffer.from(good.slice(8), 'base64url')
  corrupt[corrupt.length - 1] ^= 1
  // Valid JSON padded with whitespace would decode if the output were silently clipped.
  const padded = JSON.stringify({ template: '', data: '{}', css: '' }) + ' '.repeat(500000)
  assert.throws(() => decodeShare(zipped(padded)), /Project too large/)
  assert.throws(() => decodeShare('#code=2.' + Buffer.alloc(50001).toString('base64url')), /Invalid compressed link/)
  for (const hash of [
    '#code=3.' + good.slice(8), '#code=2.', '#code=2.a', good + '=', good.slice(0, -6),
    '#code=2.' + corrupt.toString('base64url'), zipped('not json'), zipped('{"data":"{}"}'),
    zipped(Buffer.from([0xc3, 0x28])),
  ]) assert.throws(() => decodeShare(hash))
})
