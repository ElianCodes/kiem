/// <reference types="kiem/documents" />
import type article from './article.md'
import type { DiagnosticReport, LoadContext, MarkdownDocument } from 'kiem/types'
import { main } from 'kiem/cli'
import { mount } from 'kiem/client'
import schema from 'kiem/diagnostics.schema.json' with { type: 'json' }
import { tokenize } from 'kiem/highlight'
import { compile, render } from 'kiem/template'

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
