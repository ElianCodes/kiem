import { html, Tokenizer, TokenizerMode, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import type { Diagnostic, Location } from './diagnostic.js'

const implicitSubmit = {
  code: 'IMPLICIT_FORM_SUBMIT',
  message: 'This button can submit the form after running data-on-click.',
  hint: 'Use type="button" for a local action or type="submit" to submit the form.',
}

// A form attribute overrides ancestry even when empty. Resolve explicit IDs
// after the walk so later forms count without reordering diagnostics.
function formOwners() {
  const ids = new Set<string>()
  const explicit = new Map<Diagnostic, string>()
  function owned(d: Diagnostic) {
    const id = explicit.get(d)
    return id === undefined || ids.has(id)
  }
  return { ids, explicit, owned }
}

// The renderer marks a matching option as selected. Without one, only a
// single-row dropdown with an enabled option makes a choice before mount.
function implicitSelection(select: DOM.Element) {
  const size = select.attrs.find(a => a.name === 'size')?.value
  if (Number.parseInt(size ?? '', 10) > 1 || select.attrs.some(a => a.name === 'multiple')) return false
  let enabled = false
  for (const child of select.childNodes) {
    if (!('tagName' in child)) continue
    const group = child.tagName === 'optgroup'
    const disabled = group && child.attrs.some(a => a.name === 'disabled')
    for (const option of group ? child.childNodes : [child]) {
      if (!('tagName' in option) || option.tagName !== 'option') continue
      if (option.attrs.some(a => a.name === 'selected')) return false
      if (!disabled && !option.attrs.some(a => a.name === 'disabled')) enabled = true
    }
  }
  return enabled
}

// Only the rendered tree knows the final form owners and option lists.
// Point to the generated attribute without suggesting an edit to the caller.
export function checkFormControls(doc: DOM.Document, file: string, route: string): Diagnostic[] {
  const warnings: Diagnostic[] = []
  const forms = formOwners()
  function visit(parent: DOM.ParentNode, inForm: boolean) {
    for (const el of parent.childNodes) {
      if (!('tagName' in el)) continue
      const native = el.namespaceURI === html.NS.HTML
      if (native && el.tagName === 'form') {
        const id = el.attrs.find(a => a.name === 'id')?.value
        if (id) forms.ids.add(id)
      } else if (native && el.tagName === 'select') {
        const model = el.sourceCodeLocation?.attrs?.['data-model']
        if (model && implicitSelection(el)) warnings.push({
          code: 'UNMATCHED_SELECT_VALUE', phase: 'check', severity: 'warning', origin: 'generated',
          file, route, line: model.startLine, column: model.startCol, endColumn: model.startCol + 'data-model'.length,
          message: 'No option matches the initial data-model value. The browser selects an option that Kiem clears on mount.',
          hint: 'Match the initial state to an option or add an option with value="" for an empty string.',
        })
      } else if (native && el.tagName === 'button' && !el.attrs.some(a => a.name === 'type')) {
        const click = el.sourceCodeLocation?.attrs?.['data-on-click']
        const owner = el.attrs.find(a => a.name === 'form')?.value ?? inForm
        if (click && owner) {
          const d: Diagnostic = {
            ...implicitSubmit, file, route, line: click.startLine, column: click.startCol,
            phase: 'check', severity: 'warning', origin: 'generated',
          }
          warnings.push(d)
          if (typeof owner === 'string') forms.explicit.set(d, owner)
        }
      }
      visit(el, inForm || (native && el.tagName === 'form'))
    }
  }
  visit(doc, false)
  return warnings.filter(forms.owned)
}

// Inspect source tokens before HTML tree repair. A browser treats <Form />
// as an unclosed native form and silently drops a following <form> tag.
export function lintTemplate(text: string, file: string, condition?: (tag: string, prop: string) => Location | undefined): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  const forms = formOwners()
  let inForm = false
  const ids = new Map<string, { line: number; column: number }>()
  const starts = [0]
  for (const match of text.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length)
  function warn(line: number, start: number, width: number, code: string, message: string, hint: string) {
    const column = start - starts[line - 1] + 1
    const d: Diagnostic = { file, line, column, endColumn: column + width, code, message, hint,
      severity: 'warning', phase: 'lint', origin: 'source' }
    diagnostics.push(d)
    return d
  }
  const tokenizer = new Tokenizer({ sourceCodeLocationInfo: true }, {
    onCharacter() {},
    onNullCharacter() {},
    onWhitespaceCharacter() {},
    onComment() {},
    onDoctype() {},
    onEndTag(token) {
      if (token.tagName === 'form' && text[token.location!.startOffset + 2] === 'f') inForm = false
    },
    onEof() {},
    onStartTag(token) {
      const { tagName: tag, attrs, selfClosing } = token
      const loc = token.location!
      if (/^[A-Z]/.test(text[loc.startOffset + 1])) {
        if (!condition) return
        const name = text.slice(loc.startOffset + 1, loc.startOffset + 1 + tag.length)
        for (const { name: key, value } of attrs) {
          if (value !== '' && value !== 'false') continue
          const at = loc.attrs?.[key]
          if (!at || key.startsWith('data-bind-') || attrs.some(a => a.name === 'data-bind-' + key)) continue
          const prop = text.slice(at.startOffset, at.startOffset + key.length)
          if (value === '' && at.endOffset !== at.startOffset + key.length) continue
          const target = condition(name, prop)
          if (!target) continue
          const result = value === '' ? 'an empty string, which is falsy' : 'the string "false", which is truthy'
          const d = warn(at.startLine, at.startOffset, key.length, 'AMBIGUOUS_FLAG',
            `<${name}> receives ${prop} as ${result}.`,
            `To pass a boolean, use data-bind-${prop}="active" with a boolean from your loader.`)
          d.related = [{ ...target, message: `data-if reads props.${prop} here` }]
        }
        return
      }
      if (!selfClosing) {
        if (tag === 'form') inForm = true
        if (tag === 'script') tokenizer.state = TokenizerMode.SCRIPT_DATA
        else if (tag === 'title' || tag === 'textarea') tokenizer.state = TokenizerMode.RCDATA
        else if (tag === 'plaintext') tokenizer.state = TokenizerMode.PLAINTEXT
        else if (html.hasUnescapedText(tag, true)) tokenizer.state = TokenizerMode.RAWTEXT
      }
      if (attrs.length || tag === 'img') {
        const attr = (name: string) => attrs.find(a => a.name === name)
        const has = (name: string) => attr(name) || attr('data-bind-' + name)
        // A bare marker looks like a branch even without a preceding data-if.
        // Leave named values, explicit bindings and custom element APIs alone.
        const otherwise = loc.attrs?.['data-else']
        if (otherwise && tag !== 'slot' && !tag.includes('-') && attr('data-else')?.value === '' && !attr('data-bind-data-else'))
          warn(otherwise.startLine, otherwise.startOffset, 'data-else'.length, 'UNSUPPORTED_ELSE_DIRECTIVE',
            'Kiem does not use data-else to choose a branch. The attribute cannot hide this element.',
            'Return a boolean such as empty from the loader and use data-if="empty" on the fallback.')
        const click = loc.attrs?.['data-on-click']
        const owner = tag === 'button' && !attr('data-bind-form') && (attr('form')?.value ?? inForm)
        if (owner && click && !has('type')) {
          const before = text.slice(click.startOffset, click.startOffset + 'data-on-click'.length)
          const { code, message, hint } = implicitSubmit
          const d = warn(click.startLine, click.startOffset, before.length, code, message, hint)
          d.edit = { before, after: 'type="button" ' + before }
          if (typeof owner === 'string') forms.explicit.set(d, owner)
        }
        if (tag === 'img' && !has('alt'))
          warn(loc.startLine, loc.startOffset + 1, 3, 'MISSING_ALT', 'This image has no alt text.',
            'Describe the image with alt or data-bind-alt. For a decorative image use alt="".')
        // Other data-on-* attributes can belong to application code or libraries.
        const submit = loc.attrs?.['data-on-submit']
        if (tag === 'form' && submit)
          warn(submit.startLine, submit.startOffset, 'data-on-submit'.length, 'UNSUPPORTED_EVENT_DIRECTIVE',
            'Kiem does not register a submit handler for data-on-submit.',
            'Use a native form action or a module with a submit listener. The attribute stays in the HTML.')
        const id = attr('id')?.value
        const point = loc.attrs?.id
        if (id && !id.includes('{{') && point) {
          const first = ids.get(id)
          if (!first && tag === 'form' && !attr('data-bind-id')) forms.ids.add(id)
          if (first) {
            const d = warn(point.startLine, point.startOffset, 2, 'DUPLICATE_ID', 'This id already appears in the template.',
              'Choose a unique id or bind it to a unique value for each item.')
            d.related = [{ file, line: first.line, column: first.column, message: 'First id here' }]
          } else ids.set(id, { line: point.startLine, column: point.startOffset - starts[point.startLine - 1] + 1 })
        }
        const role = loc.attrs?.role
        const implicit = tag === 'button' ? 'button' : tag === 'nav' ? 'navigation' : tag === 'main' ? 'main' :
          tag === 'a' && attr('href') ? 'link' : undefined
        if (role && implicit && attr('role')?.value === implicit && !attr('data-bind-role')) {
          const from = role.startOffset - (text[role.startOffset - 1] === ' ' ? 1 : 0)
          const before = text.slice(from, role.endOffset)
          const d = warn(role.startLine, from, before.split(/[\n\r]/)[0].length, 'REDUNDANT_ROLE',
            'This element already has the role "' + implicit + '".', 'Remove the redundant role attribute.')
          if (!/[\r\n]/.test(before)) d.edit = { before, after: '' }
        }
      }
    },
  })
  tokenizer.write(text, true)
  return diagnostics.filter(forms.owned)
}
