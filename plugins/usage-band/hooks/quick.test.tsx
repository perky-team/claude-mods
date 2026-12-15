import { expect, mock, test } from 'claude-code/testing'

import { buttonLabel, commandOf, ownWords, parseButtons, quickItems, scriptOf, withSample, withWords } from './quick'

const BAND = {
  plugin: 'usage-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

type On = Parameters<typeof mock.clock>[0]

// What sits beneath the mod: a session with a transcript, a model and a prompt.
const engine = (on: On, rows: string[] = []) => {
  const state = { asked: [] as string[], reply: '{"language": "Russian", "buttons": [{"label": "Статус", "text": "статус кратко"}, {"label": "Дальше", "text": "что дальше?"}, {"label": "Спроси", "text": "задавай мне вопросы, если есть"}, {"label": "Проще", "text": "объясни проще"}, {"label": "Релиз", "text": "сделай релиз"}]}', submitted: [] as { text: string; asUser?: true }[], noted: [] as string[], denied: false, toasts: [] as string[] }

  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }))
  on('session.usage', () => ({ value: { context: { window: 200000, percent: 42 }, rateLimits: [] } }) as never)
  on('session.messages', () => ({ value: rows.map(text => ({ role: 'user', text, toolUses: [] })) }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', (_, e) => {
    state.asked.push(e.prompt as string)

    return { value: { isAnswered: true, text: state.reply, usage: {} } } as never
  })
  on('prompt.submit', (_, e) => {
    state.submitted.push({ text: e.text, ...(e.origin.kind === 'plugin' && e.origin.asUser ? { asUser: true as const } : {}) })

    return { text: e.text }
  })
  on('session.append', (_, e, next) => {
    if (state.denied) {
      return { deny: 'no' }
    }

    state.noted.push(String(e.message.content[0]?.text))

    return next(e)
  })
  on('ui.toast', (_, e) => {
    state.toasts.push(e.text)

    return { value: undefined }
  })

  return state
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const DONE = { answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as const

test('the option is a list of names and messages; a message may stand alone', async () => {
  expect(quickItems(undefined).map(item => item.label)).toEqual(['Compact', 'Status', "What's next", 'Ask me', 'Simpler', 'Release'])
  expect(quickItems(' a ;; Run it = npm test --x=5\n-y; set x=5 ; B = a')).toEqual([{ label: 'a', text: 'a' }, { label: 'Run it', text: 'npm test --x=5 -y' }, { label: 'set x=5', text: 'set x=5' }])
  expect(quickItems('  ')).toEqual([])
  expect(quickItems('please run every test in the repository')[0]?.label).toBe('please run every test in the r…'.slice(0, 29) + '…')
  expect(commandOf('/review the diff')).toEqual({ command: 'review', args: 'the diff' })
  expect(commandOf('what is /review')).toBe(null)
})

test('a sample is the person\'s own words', async () => {
  expect(ownWords('<artifact-view-context artifact="7"> {"mode":"board"} </artifact-view-context> сделай кнопку крупнее')).toBe('сделай кнопку крупнее')
  expect(ownWords('<pasted_content id="f2"> GET /api Error </pasted_content id="f2"> что это пришло?')).toBe('что это пришло?')
  expect(ownWords('> Status every 5 minutes\n\nэто поправишь? `npm run` https://example.com/x')).toBe('это поправишь?')
  expect(ownWords('да')).toBe('')
  expect(ownWords('请修复构建')).toBe('请修复构建')
  expect(ownWords('好的')).toBe('')
  expect(ownWords('/compact the conversation')).toBe('')
  expect(ownWords('[Request interrupted by user]')).toBe('')
  // After a compaction the transcript opens with its summary, in English.
  expect(ownWords('This session is being continued from a previous conversation that ran out of context.')).toBe('')
  expect(withSample(['1', '2', '3', '4', '5'], 'что дальше делаем')).toEqual(['2', '3', '4', '5', 'что дальше делаем'])
  expect(scriptOf('Да, после Segments и ещё раз')).toBe('Cyrillic')
  expect(scriptOf('123')).toBe('')
})

test('an emoji before a name is its icon, which a translation keeps', async () => {
  const items = quickItems('📊 Status = Brief status; 🗜️Pack = pack it; 👩‍💻 Dev = be a developer; 🚀 = ship it; go 🚀')

  expect(items).toEqual([
    { icon: '📊', label: 'Status', text: 'Brief status' },
    { icon: '🗜️', label: 'Pack', text: 'pack it' },
    { icon: '👩‍💻', label: 'Dev', text: 'be a developer' },
    { label: '🚀', text: 'ship it' },
    { label: 'go 🚀', text: 'go 🚀' },
  ])
  expect(withWords(items, ['a', 'b', 'c', 'd', 'e'].map(text => ({ label: text, text })))?.map(buttonLabel)).toEqual(['📊 a', '🗜️ b', '👩‍💻 c', '🚀', 'e'])
})

test('an answer that has not one button for each message is not taken', async () => {
  const items = quickItems('Compact = /compact; Status = Brief status; go on')

  expect(withWords(items, parseButtons('```json\n{"language": "German", "buttons": [{"label": "Status", "text": "Kurzer Status"}, {"label": "Weiter", "text": "mach weiter"}]}\n```'))).toEqual([
    { label: 'Compact', text: '/compact' },
    { label: 'Status', text: 'Kurzer Status' },
    // A message that is its own name still is.
    { label: 'mach weiter', text: 'mach weiter' },
  ])
  expect(withWords(items, [{ label: 'a', text: 'b' }])).toBe(null)
  expect(withWords(items, [{ label: 'a', text: 'b' }, { label: 'c' }])).toBe(null)
  // A message never turns into a command.
  expect(withWords(items, [{ label: 'a', text: 'b' }, { label: 'c', text: '/clear' }])).toBe(null)
  expect(withWords(items, parseButtons('sorry'))).toBe(null)
})

test('the menu has the messages in the person\'s language; a pick sends one as their words', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on, ['сделай аудит сперва', 'да', 'Brief status'])

  await $.session.start(START)
  await clock.advance(10)
  expect(state.asked.length).toBe(1)
  expect(state.asked[0]).toContain('«сделай аудит сперва»')
  // What the menu itself sent says nothing of the person's language.
  expect(state.asked[0]).not.toContain('«Brief status»')

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    state.submitted.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })

    expect(await ui.find({ key: 'quick-1' })).toBeUndefined()
    await ui.press({ key: 'menu' })
    expect((await ui.find({ key: 'quick-1' }))?.props.label).toBe('📊 Статус')
    expect((await ui.find({ key: 'compact' }))?.props.label).toBe('📦 Compact')
    expect((await ui.find({ key: 'quick-4' }))?.props.label).toBe('💡 Проще')
    expect((await ui.find({ key: 'quick-5' }))?.props.label).toBe('🚀 Релиз')
    expect(state.submitted).toEqual([])
    await ui.press({ key: 'quick-2' })
    expect(state.submitted).toEqual([{ text: 'что дальше?', asUser: true }])
    expect(state.noted).toEqual([])
    expect(await ui.find({ key: 'quick-1' })).toBeUndefined()
    // Again at once is the same click twice.
    await ui.press({ key: 'menu' })
    await ui.press({ key: 'quick-2' })
    expect(state.submitted.length).toBe(1)
    await clock.advance(2000)
    await ui.unmount()
  }
})

test('while Claude works the message joins the running turn; unread at its end, it is sent', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on, ['сделай аудит сперва'])
  let said = 'two of three done'
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: said, toolUses: [], stopReason: 'end_turn' } as never
  })

  await $.session.start(START)
  await clock.advance(10)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const step = async (agentId?: string) => {
    for await (const _ of $.turn.step({ turnId: 't', index: 1, model: 'm', messageCount: 1, ...(agentId ? { agentId } : {}) })) {
      // Read to its end.
    }
  }

  // The next request of the turn answers it: nothing more is sent.
  await $.turn.start({ text: 'go', turnId: 't' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-1' })
  expect(state.noted.length).toBe(1)
  expect(state.noted[0]).toContain('«статус кратко»')
  expect(state.toasts).toEqual(['Sent: статус кратко'])
  await step()
  await $.turn.complete({ ...DONE, turnId: 't' })
  expect(state.submitted).toEqual([])

  // No request after it but a subagent's: at the turn's end it goes as the
  // person's own message.
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-1' })
  await step('a1')
  await $.turn.complete({ ...DONE, turnId: 't' })
  await clock.advance(10)
  expect(state.submitted.map(s => s.text)).toEqual(['статус кратко'])

  // Carried but answered in the thinking alone: it is sent at the end as well.
  state.submitted.length = 0
  said = ''
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-1' })
  await step()
  said = 'all done'
  await step()
  await $.turn.complete({ ...DONE, turnId: 't' })
  await clock.advance(10)
  expect(state.submitted.map(s => s.text)).toEqual(['статус кратко'])

  // A turn the person stopped is not followed by another.
  state.submitted.length = 0
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-1' })
  await $.turn.complete({ ...DONE, isAborted: true, turnId: 't' } as never)
  await clock.advance(10)
  expect(state.submitted).toEqual([])

  // Refused as a note, it waits its turn as a message.
  state.denied = true
  state.submitted.length = 0
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-1' })
  expect(state.submitted.map(s => s.text)).toEqual(['статус кратко'])
  await ui.unmount()
})

test('another language is asked for once; the last translation opens the next session', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { quick: { source: quickItems(undefined), buttons: ['статус', 'дальше?', 'вопросы?', 'проще', 'релиз'].map(text => ({ label: text, text })) } })
  const state = engine(on)

  await $.session.start(START)
  await clock.advance(10)
  expect(state.asked.length).toBe(0)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'menu' })
  const labels = async () => [(await ui.find({ key: 'quick-1' }))?.props.label, (await ui.find({ key: 'quick-2' }))?.props.label]
  const say = async (text: string) => {
    await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false } as never)
    await clock.advance(10)
  }

  expect(await labels()).toEqual(['📊 статус', '🧭 дальше?'])
  await say('почему падает сборка')
  expect(await labels()).toEqual(['📊 Статус', '🧭 Дальше'])
  await say('прогони тесты ещё раз')
  await say('ok')
  expect(state.asked.length).toBe(1)

  // A failed answer leaves the list, and the next message asks again.
  state.reply = 'sorry'
  await say('please run every test in the repository and tell me about all of them')
  await say('please run every test in the repository and tell me about all of them')
  await say('please run every test in the repository and tell me about all of them')
  expect(await labels()).toEqual(['📊 Статус', '🧭 Дальше'])
  const before = state.asked.length
  state.reply = '{"language": "English", "buttons": [{"label": "Status", "text": "brief status"}, {"label": "Next", "text": "what\'s next?"}, {"label": "Ask", "text": "any questions?"}, {"label": "Simpler", "text": "simpler"}, {"label": "Release", "text": "make the release"}]}'
  await say('please go on with the work')
  expect(state.asked.length).toBe(before + 1)
  expect(await labels()).toEqual(['📊 Status', '🧭 Next'])
  await ui.unmount()
})

test('a slash command in the list runs as typed, with its arguments', { options: { quickMessages: 'Review = /review the diff; go on' } }, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on)
  const ran: string[] = []
  on('command.run', (_, e) => {
    ran.push(`${e.command} ${e.args}`)

    return { text: '' }
  })

  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-0' })
  expect(ran).toEqual(['review the diff'])
  expect(state.submitted).toEqual([])
  // During a turn it waits for the turn's end, and says so.
  await clock.advance(2000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'quick-0' })
  expect(state.toasts).toEqual(['/review the diff will run when this turn ends'])
  // Only what the option names: no /compact here.
  await ui.press({ key: 'menu' })
  expect(await ui.find({ key: 'compact' })).toBeUndefined()
  await ui.unmount()
})

test('an empty option leaves the row without the button', { options: { quickMessages: '' } }, async ($, on) => {
  mock.clock(on)
  mock.store(on)
  const state = engine(on, ['сделай аудит сперва'])

  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  expect(state.asked).toEqual([])
  await ui.unmount()
})
