/// <reference types="kiem/documents" />
import type article from './article.md'
import type { DiagnosticReport, LoadContext, MarkdownDocument } from 'kiem/types'
import { main } from 'kiem/cli'
import { mount } from 'kiem/client'
import schema from 'kiem/diagnostics.schema.json' with { type: 'json' }
import { tokenize } from 'kiem/highlight'
import { compile, render } from 'kiem/template'
import { renderComponent, renderRoute } from 'kiem/testing'

export function load({ params }: LoadContext, document: typeof article): MarkdownDocument {
  if (params.slug !== document.slug) throw Error('Wrong article')
  return document
}

const version: DiagnosticReport['diagnosticsVersion'] = 1
if (schema.properties.diagnosticsVersion.const !== version) throw Error('Unexpected diagnostics version')
if (typeof main !== 'function' || typeof mount !== 'function') throw Error('Missing entry point')
const source = '<p>{{ title }}</p>'
if (tokenize(source, 'kiem').map(t => t.text).join('') !== source) throw Error('Lost token text')
if (render(compile(source, 'example.kiem'), { title: 'A & B' }) !== '<p>A &amp; B</p>') throw Error('Unexpected HTML')
const card = renderComponent('Card', { components: { Card: '<p>{{ props.title }}</p>' }, props: { title: 'One' } })
if (card !== '<p>One</p>') throw Error('Component test failed')
const response = await renderRoute(new Request('https://example.test/'), {
  page: 'index', template: source, env: { title: 'One' }, loader: { load: ({ env }) => ({ title: env?.title }) },
})
if (!(await response.text()).includes(card)) throw Error('Route test failed')
