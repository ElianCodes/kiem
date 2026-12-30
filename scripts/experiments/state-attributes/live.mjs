// Experimental code for insertion only in a disposable browser module.
// Restrict the four outputs, the element type and the input type independently.
export function bindLive(node, state, effects) {
  for (const { name, value } of node.attributes) {
    if (!name.startsWith('data-live-')) continue
    const target = name.slice(10)
    if (node.localName !== 'button' || !['aria-expanded', 'aria-pressed', 'disabled', 'class'].includes(target))
      throw Error('Unsupported live binding ' + name)
    const token = target === 'class' ? /^([a-z][a-z0-9-]*):([\w$]+)$/.exec(value) : null
    if (target === 'class' && !token) throw Error('Expected one class token and key')
    const key = token ? token[2] : value
    if (!Object.hasOwn(state, key) || typeof state[key] !== 'boolean')
      throw Error('Expected a local boolean ' + key)
    effects.push(() => {
      if (token) node.classList.toggle(token[1], state[key])
      else if (target === 'disabled') node.disabled = state[key]
      else node.setAttribute(target, String(state[key]))
    })
  }
}
