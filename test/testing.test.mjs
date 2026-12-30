import assert from 'node:assert/strict'
import test from 'node:test'
import { renderComponent, renderRoute } from '../lib/testing.js'

const components = {
  Label: '<strong>{{ props.title }}</strong>',
  Card: '<article><Label data-bind-title="props.title"/><slot/><slot name="footer"><em>Fallback</em></slot></article>',
}

test('nested components bind real props and project trusted slot templates in caller scope', () => {
  const title = '<A & "B">'
  const result = renderComponent('Card', {
    components, props: { title }, data: { note: 'One & two' },
    slots: { default: '<p>{{ note }}</p>', footer: '<small>Next</small>' },
  })
  assert.match(result, /^<article><strong>&lt;A &amp; .*B.*&gt;<\/strong><p>One &amp; two<\/p><small>Next<\/small><\/article>$/)
  assert.ok(renderComponent('Card', { components, props: { title } }).includes('<em>Fallback</em>'))
  assert.equal(renderComponent('Flag', { components: { Flag: '<i data-if="props.active">Flag</i>' }, props: { active: false } }), '')
  assert.throws(() => renderComponent('Card', { components, props: { title }, slots: { bad: 'No' } }),
    e => e.diagnostic.code === 'UNKNOWN_SLOT' && e.diagnostic.related[0].file.endsWith('/Card.kiem'))
  assert.throws(() => renderComponent('Card', { components: { Card: '<Card/>' } }),
    e => e.diagnostic.code === 'COMPONENT_CYCLE')
  assert.throws(() => renderComponent('Bad/>', { components }), TypeError)
  assert.throws(() => renderComponent('Card', { components, props: { 'bad"': 1 } }), TypeError)
  assert.throws(() => renderComponent('Card', { components, slots: { 'bad"': 'oops' } }), TypeError)
})

const request = (path, init) => new Request('https://test.example' + path, init)
test('a real request loader sees URL parameters, response headers, bindings and waitUntil', async () => {
  const deferred = []
  const fixture = {
    page: 'notes/[slug]', layouts: { Shell: '<!doctype html><html><head><title>Notes</title></head><body><slot/></body></html>' },
    template: '<Shell><Card data-bind-title="title" /></Shell>', components,
    env: { label: 'Topic' },
    executionContext: { waitUntil(task) { deferred.push(task) } },
    loader: { async load({ env, executionContext, request, params, headers }) {
      headers.set('x-test', new URL(request.url).searchParams.get('id'))
      executionContext.waitUntil(Promise.resolve(params.slug))
      return { title: env.label + ' ' + params.slug }
    } },
  }
  const response = await renderRoute(request('/notes/open%20source/?id=12'), fixture)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-test'), '12')
  assert.match(await response.text(), /<body><article><strong>Topic open source<\/strong>/)
  assert.deepEqual(await Promise.all(deferred), ['open source'])
  assert.equal((await renderRoute(request('/wrong'), fixture)).status, 404)
  assert.equal((await renderRoute(request('/notes/a%2Fb'), fixture)).status, 400)
  assert.equal((await renderRoute(request('/notes/two', { method: 'HEAD' }), fixture)).body, null)
  const redirect = await renderRoute(request('/'), {
    page: 'index', template: '<p>Hello</p>', loader: { load: () => Response.redirect('https://test.example/home', 302) },
  })
  assert.equal(redirect.status, 302)
})

test('form actions preserve server responses, origin checks, method checks and the per-action limit', async () => {
  let calls = 0
  const fixture = {
    page: 'subscribe', template: '<form method="post"></form>',
    loader: { bodyLimit: 80, async POST({ request, env }) {
      calls++
      const data = await request.formData()
      return data.get('email') ? new Response('OK') : new Response(env.error, { status: 422 })
    } },
    env: { error: 'Email is required' },
  }
  const post = (email, origin = 'https://test.example') => renderRoute(request('/subscribe', {
    method: 'POST', body: new URLSearchParams({ email }), headers: { origin },
  }), fixture)
  const error = await post('')
  assert.equal(error.status, 422)
  assert.equal(await error.text(), 'Email is required')
  assert.equal((await post('a@example.org')).status, 200)
  assert.equal((await post('', 'https://another.example')).status, 403)
  assert.equal((await post('a'.repeat(90))).status, 413)
  assert.equal((await renderRoute(request('/subscribe', { method: 'DELETE' }), fixture)).status, 405)
  assert.equal(calls, 2)
  await assert.rejects(postWithFailure(), e => e.diagnostic.code === 'HANDLER_FAILED' && e.diagnostic.file.endsWith('subscribe.page.ts'))
  function postWithFailure() {
    return renderRoute(request('/subscribe', { method: 'POST' }), { ...fixture, loader: { POST() { throw Error('offline') } } })
  }
})

test('report the same compiler, loader and rendered document diagnostics without a generic 500', async () => {
  const route = (template, loader) => renderRoute(request('/'), { page: 'index', template, loader })
  await assert.rejects(route('<Cadr />'), e => e.diagnostic.code === 'UNKNOWN_COMPONENT' && e.diagnostic.line === 1)
  await assert.rejects(route('<p>foo</p>', { load: () => [] }), e => e.diagnostic.code === 'INVALID_LOADER_RESULT')
  await assert.rejects(route('<p>{{ titel }}</p>', { load: () => ({ title: 'Hi' }) }),
    e => e.diagnostic.code === 'UNKNOWN_PROPERTY' && e.diagnostic.file === 'src/pages/index.kiem' && e.diagnostic.edit.after === 'title')
  await assert.rejects(route('<p id="a"></p><div id="a"></div>'), e => e.diagnostic.code === 'DUPLICATE_ID')
})

test('validate the full loader and nested templates before executing a request', async () => {
  const fixture = { page: 'hello', template: '<p>Hello</p>' }
  const get = loader => renderRoute(request('/hello//'), { ...fixture, loader })
  assert.equal((await get({})).status, 200)
  await assert.rejects(get({ load: false }), e => e.diagnostic.code === 'INVALID_LOAD')
  await assert.rejects(get({ render: 'invalid' }), e => e.diagnostic.code === 'INVALID_RENDER_MODE')
  await assert.rejects(get({ render: 'static' }), /Use a site build/)
  await assert.rejects(renderRoute(request('/500'), { ...fixture, page: '500' }), e => e.diagnostic.code === 'STATIC_ERROR_PAGE')
  await assert.rejects(renderRoute(request('/hello'), {
    ...fixture, template: '<Card data-if="ok"/>', components: { Card: '<div data-markdown="content"></div>' },
    loader: { load: () => ({ ok: false }) },
  }), e => e.diagnostic.code === 'STATIC_MARKDOWN' && e.diagnostic.file.endsWith('/Card.kiem'))
  const post = await renderRoute(request('/hello', { method: 'POST' }), {
    ...fixture, loader: { render: 'static', POST: () => new Response(null, { status: 201 }) },
  })
  assert.equal(post.status, 201)
})

test('props do not introduce names in the caller’s slot scope', () => {
  const fixture = { components: { Card: '<slot/>' }, props: { title: 'Card' }, slots: { default: '<p>{{ _prop1 }}</p>' } }
  assert.throws(() => renderComponent('Card', fixture), e => e.diagnostic.code === 'UNKNOWN_PROPERTY')
  assert.equal(renderComponent('Card', { ...fixture, data: { _prop1: 'Caller' } }), '<p>Caller</p>')
})
