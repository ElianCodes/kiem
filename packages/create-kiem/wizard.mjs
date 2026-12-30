import * as ui from '@clack/prompts'
import { styleText } from 'node:util'

// The CLI validates explicit flags and only loads this module for unanswered questions.
export async function wizard(
  { preset, manager, templates, integrations, agentOptions, validateName },
  terminal = { input: process.stdin, output: process.stdout },
) {
  const answers = { ...preset }
  const questions = {
    name: () => ui.text({
      ...terminal, message: 'Project name', placeholder: 'my-site', defaultValue: 'my-site', initialValue: answers.name,
      validate: value => validateName(value?.trim() || 'my-site'),
    }),
    template: () => ui.select({
      ...terminal, message: 'Choose a template', options: templates, initialValue: answers.template ?? 'minimal',
      showInstructions: true,
    }),
    features: () => ui.multiselect({
      ...terminal, message: 'Add integrations (optional)', options: integrations, initialValues: answers.features ?? [],
      required: false, showInstructions: true,
    }),
    agents: () => ui.multiselect({
      ...terminal, message: 'Project instructions and Kiem Docs MCP (optional)', options: agentOptions,
      initialValues: answers.agents ?? [], required: false, showInstructions: true,
    }),
    git: () => ui.confirm({ ...terminal, message: 'Initialize a Git repository?', initialValue: answers.git ?? true }),
    install: () => ui.confirm({
      ...terminal, message: `Install dependencies with ${manager}?`, initialValue: answers.install ?? true,
    }),
  }
  const steps = Object.keys(questions).filter(key => preset[key] === undefined)
  ui.intro(styleText(['bgGreen', 'black'], ' Kiem ') + '  Create a site', terminal)
  ui.log.info(steps.length > 1 ? 'Esc to go back · Ctrl+C to cancel' : 'Ctrl+C to cancel', terminal)
  for (let index = 0; index < steps.length;) {
    const key = steps[index]
    // Clack treats Escape, Ctrl+C and EOF as the same cancellation symbol.
    let back = false
    const onKey = (_, event) => { back = event?.name === 'escape' }
    terminal.input.on('keypress', onKey)
    let answer
    try {
      answer = await questions[key]()
    } finally {
      terminal.input.off('keypress', onKey)
    }
    if (ui.isCancel(answer)) {
      if (back && index > 0) {
        index--
        continue
      }
      ui.cancel('Setup cancelled. No files were written.', terminal)
      return
    }
    answers[key] = key === 'name' ? answer.trim() || 'my-site' : answer
    index++
  }
  if (answers.agents?.length) {
    const paths = agentOptions.filter(option => answers.agents.includes(option.value)).map(option => option.hint)
    ui.note(paths.join('\n'), 'Agent files in ' + answers.name, terminal)
    const proceed = await ui.confirm({ ...terminal, message: 'Create project with these files?', initialValue: true })
    if (ui.isCancel(proceed) || !proceed) {
      ui.cancel('Setup cancelled. No files were written.', terminal)
      return
    }
  }
  ui.outro(`Creating ${answers.name}…`, terminal)
  return answers
}
