import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { buttonLabel, commandOf, parseButtons, quickItems, withWords } from './quick'
import { scriptOf } from './language'
import { NAME_SYSTEM } from './speech'
import { ENGLISH, wordsOf } from './words'

const BAND = {
  plugin: 'message-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// A list of the person's own, which the small model translates.
const LIST = "📦 Compact = /compact; 📊 Status = Brief status; 🧭 What's next = What's next?; ❓ Ask me = Ask me questions if you have any; 💡 Simpler = Explain it more simply; 🚀 Release = Make the release"
const OWN_LIST = { options: { quickMessages: LIST } }

type On = Parameters<typeof mock.clock>[0]

// What sits beneath the mod: a session with a transcript, a model and a prompt.
const engine = (on: On, rows: string[] = []) => {
  const state = { asked: [] as string[], systems: [] as string[], named: [] as string[], reply: '{"language": "Russian", "buttons": [{"label": "Статус", "text": "статус кратко"}, {"label": "Дальше", "text": "что дальше?"}, {"label": "Спроси", "text": "задавай мне вопросы, если есть"}, {"label": "Проще", "text": "объясни проще"}, {"label": "Релиз", "text": "сделай релиз"}]}', submitted: [] as { text: string; asUser?: true }[], noted: [] as string[], denied: false, refused: false, broken: false, whileAsked: undefined as (() => Promise<void>) | undefined, toasts: [] as string[] }

  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }))
  on('session.usage', () => ({ value: { context: { window: 200000, percent: 42 }, rateLimits: [] } }) as never)
  on('session.info', () => ({ value: { transcriptPath: '/none' } }) as never)
  on('session.id', () => ({ value: 's1' }) as never)
  on('fs.stat', () => {
    throw new Error('ENOENT')
  })
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }) as never)
  on('fs.list', () => ({ value: [] }) as never)
  on('session.messages', () => ({ value: rows.map(text => ({ role: 'user', text, toolUses: [] })) }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', async (_, e) => {
    // The mod's own words follow the language by requests of their own.
    const own = haiku(e)

    if (own !== null) {
      if (e.system === NAME_SYSTEM) {
        state.named.push(e.prompt as string)
      }

      return { value: { isAnswered: true, text: own, usage: {} } } as never
    }

    state.asked.push(e.prompt as string)
    state.systems.push(e.system as string)

    const act = state.whileAsked

    state.whileAsked = undefined
    await act?.()

    return { value: { isAnswered: true, text: state.reply, usage: {} } } as never
  })
  on('prompt.submit', (_, e) => {
    if (state.broken) {
      throw new Error('broken')
    }

    if (state.refused) {
      return { drop: 'a hook said no' }
    }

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

// The small model as the mods ask it about language: a language named by the
// alphabet of most messages, and a translation that marks each text with its code.
const marked = (code: string, text: string): string => `[${code}] ${text}`

const haiku = (e: { system?: unknown; prompt?: unknown }): string | null => {
  const system = String(e.system ?? '')
  const prompt = String(e.prompt ?? '')

  // By most of the messages, as the model is asked to; a tie by the latest.
  if (system === NAME_SYSTEM) {
    const lines = prompt.split('\n')
    const cyrillic = lines.filter(line => /\p{Script=Cyrillic}/u.test(line)).length
    const isLatin = cyrillic * 2 < lines.length || (cyrillic * 2 === lines.length && !/\p{Script=Cyrillic}/u.test(lines.at(-1)!))

    return JSON.stringify(isLatin ? { code: 'en', name: 'English' } : /[іїєґ]/i.test(prompt) ? { code: 'uk', name: 'Ukrainian' } : { code: 'ru', name: 'Russian' })
  }

  const into = /^You translate the texts a plugin for Claude Code shows into (\w+)\./.exec(system)?.[1]

  if (into) {
    const code = into === 'Ukrainian' ? 'uk' : into === 'Russian' ? 'ru' : into.slice(0, 2).toLowerCase()

    return JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(prompt) as Record<string, string>).map(([key, text]) => [key, marked(code, text)])))
  }

  return null
}

// The words a language gets from that translation.
const wordsIn = (code: string) => wordsOf(Object.fromEntries(Object.entries(ENGLISH).map(([key, text]) => [key, marked(code, text)])))

// A quick message goes with the second press.
const twice = async (ui: { press: (at: { key: string }) => Promise<unknown> }, key: string) => {
  await ui.press({ key })
  await ui.press({ key })
}

// What the mark's tooltip says of each button, as a desktop shows it.
const tips = async ($: Engine): Promise<string[]> => {
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const source = String((await ui.find({ type: 'Svg' }))?.props.source)

  await ui.unmount()

  const said = /<title>(.*?)<\/title>/
    .exec(source)![1]!
    .replace(/[\u2007\u2800\u202F]/g, '')
    .replaceAll('\u2011', '-')
    .replaceAll('\u00A0', ' ')

  return [...said.matchAll(/“([^”]*)”/g)].map(found => found[1]!)
}

test('the option is a list of names and messages; a message may stand alone', async () => {
  expect(quickItems(undefined).map(item => [item.icon, item.label])).toEqual([['📊', 'Status'], ['💡', 'Simpler'], ['▶️', 'Go']])
  expect(quickItems(' a ;; Run it = npm test --x=5\n-y; set x=5 ; B = a')).toEqual([{ label: 'a', text: 'a' }, { label: 'Run it', text: 'npm test --x=5 -y' }, { label: 'set x=5', text: 'set x=5' }])
  expect(quickItems('  ')).toEqual([])
  expect(quickItems('please run every test in the repository')[0]?.label).toBe('please run every test in the…')
  expect(commandOf('/review the diff')).toEqual({ command: 'review', args: 'the diff' })
  expect(commandOf('what is /review')).toBe(null)
})

test('the alphabet most of a text is in', () => {
  expect(scriptOf('Да, после Segments и ещё раз')).toBe('Cyrillic')
  expect(scriptOf('123')).toBe('')
})

test('an emoji before a name is its icon, which a translation keeps and the button shows alone', async () => {
  const items = quickItems('📊 Status = Brief status; 🗜️Pack = pack it; 👩‍💻 Dev = be a developer; 🚀 = ship it; go 🚀')

  expect(items).toEqual([
    { icon: '📊', label: 'Status', text: 'Brief status' },
    { icon: '🗜️', label: 'Pack', text: 'pack it' },
    { icon: '👩‍💻', label: 'Dev', text: 'be a developer' },
    { label: '🚀', text: 'ship it' },
    { label: 'go 🚀', text: 'go 🚀' },
  ])
  expect(withWords(items, ['a', 'b', 'c', 'd', 'e'].map(text => ({ label: text, text })))?.map(buttonLabel)).toEqual(['📊', '🗜️', '👩‍💻', '🚀', 'e'])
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

test('the row has the messages in the person\'s language; two presses send one as their words', OWN_LIST, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on, ['сделай аудит сперва', 'да', 'Brief status'])

  await $.session.start(START)
  await clock.advance(10)
  // The menu goes into the language the mod's words are named in, with no
  // messages of the person's to name it by again.
  expect(state.asked.length).toBe(1)
  expect(state.systems[0]).toContain('into Russian.')
  expect(state.asked[0]).not.toContain('сделай')
  expect(state.named[0]).toContain('«сделай аудит сперва»')
  // What the menu itself sent says nothing of the person's language.
  expect(state.named[0]).not.toContain('«Brief status»')

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    state.submitted.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })

    expect((await ui.find({ key: 'quick-1' }))?.props.label).toBe('📊')
    expect((await ui.find({ key: 'compact' }))?.props.label).toBe('📦')
    expect((await ui.find({ key: 'quick-5' }))?.props.label).toBe('🚀')
    expect(state.submitted).toEqual([])
    await twice(ui, 'quick-2')
    expect(state.submitted).toEqual([{ text: 'что дальше?', asUser: true }])
    expect(state.noted).toEqual([])
    // It stands in the row as the person's last message.
    await clock.advance(10)
    expect(await ui.find({ type: 'Text', text: /^\d\d:\d\d · что дальше\?$/ })).toBeTruthy()
    // Again at once is the same click twice.
    await twice(ui, 'quick-2')
    expect(state.submitted.length).toBe(1)
    await clock.advance(2000)
    await ui.unmount()
  }
})

test('the three messages out of the box are in Russian and in English with no request; two presses send one', async ($, on) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()

  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => (store.set(e.key, (e as { value: unknown }).value), { value: undefined }) as never)

  const state = engine(on)
  const russian = ['Краткий статус. Задай вопросы, если они есть, и предложи, что делать дальше', 'Объясни кратко и проще', 'Делай']
  const english = ['Brief status. Ask me your questions if you have any, and suggest what to do next', 'Explain it briefly and more simply', 'Do it']
  const say = async (text: string) => {
    await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false } as never)
    await clock.advance(10)
  }

  await $.session.start(START)
  await clock.advance(10)
  expect(await tips($)).toEqual(english)
  await say('почему падает сборка')
  expect(await tips($)).toEqual(russian)
  // The next session opens with them.
  expect(store.get('quick')).toMatchObject({ code: 'ru', buttons: russian.map(text => ({ text })) })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  for (const [i, text] of russian.entries()) {
    state.submitted.length = 0
    await clock.advance(2000)
    await twice(ui, `quick-${i}`)
    expect(state.submitted).toEqual([{ text, asUser: true }])
  }

  await ui.unmount()

  for (const text of ['please run every test in the repository', 'and tell me about all of them, one by one', 'then go on with the work you had planned', 'and write the changelog for the release', 'and check the README once more as well']) {
    await say(text)
  }

  expect(await tips($)).toEqual(english)
  expect(state.asked).toEqual([])
})

test('any other language is asked of the small model', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on, ['чому падає збірка', 'і запусти тести ще раз'])

  state.reply = JSON.stringify({ buttons: ['Роби', 'Поясни простіше', 'Статус'].map(text => ({ label: text, text })) })
  await $.session.start(START)
  await clock.advance(10)
  expect(state.asked).toHaveLength(1)
  expect(state.systems[0]).toContain('into Ukrainian.')
  expect(await tips($)).toEqual(['Роби', 'Поясни простіше', 'Статус'])
})

test('while Claude works the message joins the running turn; unread at its end, it is sent', OWN_LIST, async ($, on) => {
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
  await twice(ui, 'quick-1')
  expect(state.noted.length).toBe(1)
  expect(state.noted[0]).toContain('«статус кратко»')
  expect(state.toasts).toEqual([wordsIn('ru').sent('статус кратко')])
  // It stands in the row at once, before the turn ends.
  expect(await ui.find({ type: 'Text', text: /^\d\d:\d\d · статус кратко$/ })).toBeTruthy()
  await step()
  await $.turn.complete({ ...DONE, turnId: 't' })
  await clock.advance(10)
  expect(state.submitted).toEqual([])

  // No request after it but a subagent's: at the turn's end it goes as the
  // person's own message.
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await twice(ui, 'quick-1')
  await step('a1')
  await $.turn.complete({ ...DONE, turnId: 't' })
  await clock.advance(10)
  expect(state.submitted.map(s => s.text)).toEqual(['статус кратко'])

  // Sent twice, it stands once among the last messages.
  await ui.press({ key: 'toggle' })
  expect((await ui.findAll({ type: 'Text', text: /^\d\d:\d\d · статус кратко$/ })).length).toBe(1)
  await ui.press({ key: 'toggle' })

  // Carried but answered in the thinking alone: it is sent at the end as well.
  state.submitted.length = 0
  said = ''
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await twice(ui, 'quick-1')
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
  await twice(ui, 'quick-1')
  await $.turn.complete({ ...DONE, isAborted: true, turnId: 't' } as never)
  await clock.advance(10)
  expect(state.submitted).toEqual([])

  // Refused as a note, it waits its turn as a message.
  state.denied = true
  state.submitted.length = 0
  await clock.advance(5000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await twice(ui, 'quick-1')
  expect(state.submitted.map(s => s.text)).toEqual(['статус кратко'])
  await ui.unmount()
})

test('a quick message that is refused says so, and is not shown as sent', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on)

  await $.session.start(START)
  state.refused = true

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await twice(ui, 'quick-1')
  await clock.advance(10)
  expect(state.toasts).toEqual(['Not sent: a hook said no'])
  expect(await ui.find({ key: 'toggle' })).toBeUndefined()
  await ui.unmount()
})

test('what is written over Remote Control tells the language too', OWN_LIST, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on)

  await $.session.start(START)
  await $.prompt.submit({ text: 'почему падает сборка', origin: { kind: 'bridge' }, wait: false } as never)
  await clock.advance(10)
  expect(state.asked.length).toBe(1)
})

test('another language is asked for once; the last translation opens the next session', OWN_LIST, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { quick: { source: quickItems(LIST), buttons: ['статус', 'дальше?', 'вопросы?', 'проще', 'релиз'].map(text => ({ label: text, text })) } })
  const state = engine(on)

  await $.session.start(START)
  await clock.advance(10)
  expect(state.asked.length).toBe(0)
  const labels = async () => (await tips($)).slice(0, 2)
  const say = async (text: string) => {
    await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false } as never)
    await clock.advance(10)
  }

  expect(await labels()).toEqual(['статус', 'дальше?'])
  await say('почему падает сборка')
  expect(await labels()).toEqual(['статус кратко', 'что дальше?'])
  await say('прогони тесты ещё раз')
  await say('ok')
  expect(state.asked.length).toBe(1)

  // A list of the person's own is asked for in English too: it may be in any language.
  const russian = state.reply

  state.reply = JSON.stringify({ buttons: ['Status', 'Next', 'Ask', 'Simpler', 'Release'].map(text => ({ label: text, text })) })
  for (const text of ['please run every test in the repository', 'and tell me about all of them, one by one', 'then go on with the work you had planned', 'and write the changelog for the release', 'and check the README once more as well']) {
    await say(text)
  }

  expect(await labels()).toEqual(['Status', 'Next'])
  expect(state.asked.length).toBe(2)

  // The store keeps the last language alone, so Russian is asked for again.
  state.reply = russian

  for (const text of ['теперь снова по-русски, пожалуйста', 'и проверь ещё раз все тесты', 'потом обнови журнал изменений', 'и посмотри README ещё раз', 'и выпусти новую версию']) {
    await say(text)
  }

  expect(await labels()).toEqual(['статус кратко', 'что дальше?'])
  expect(state.asked.length).toBe(3)
})

test('a failed translation leaves the messages, and the next message asks again; one done is not asked again', { options: { quickMessages: 'Go on = go on please; Check = check it' } }, async ($, on) => {
  const clock = mock.clock(on)
  // With no store to keep it in, this session's own translation stands.
  on('store.get', () => {
    throw new Error('no store')
  })
  on('store.set', () => {
    throw new Error('no store')
  })
  const state = engine(on, ['почини сборку'])

  state.reply = 'sorry'
  await $.session.start(START)
  await clock.advance(10)
  expect(state.asked.length).toBe(1)
  expect(await tips($)).toEqual(['go on please', 'check it'])
  state.reply = '{"buttons": [{"label": "Дальше", "text": "продолжай"}, {"label": "Проверь", "text": "проверь это"}]}'
  await $.prompt.submit({ text: 'и прогони тесты', origin: { kind: 'composer' }, wait: false } as never)
  await clock.advance(10)
  expect(state.asked.length).toBe(2)
  expect(await tips($)).toEqual(['продолжай', 'проверь это'])
  await $.prompt.submit({ text: 'и собери релиз', origin: { kind: 'composer' }, wait: false } as never)
  await clock.advance(10)
  expect(state.asked.length).toBe(2)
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
  await twice(ui, 'quick-0')
  expect(ran).toEqual(['review the diff'])
  expect(state.submitted).toEqual([])
  // During a turn it waits for the turn's end, and says so.
  await clock.advance(2000)
  await $.turn.start({ text: 'go', turnId: 't' })
  await twice(ui, 'quick-0')
  expect(state.toasts).toEqual(['/review the diff will run when this turn ends'])
  // Only what the option names: no /compact here. An item with no icon shows its name.
  expect((await ui.find({ key: 'quick-0' }))?.props.label).toBe('Review')
  expect(await ui.find({ key: 'compact' })).toBeUndefined()
  await ui.unmount()
})

test('an empty option leaves the row without the buttons', { options: { quickMessages: '' } }, async ($, on) => {
  mock.clock(on)
  mock.store(on)
  const state = engine(on, ['сделай аудит сперва'])

  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'quick-0' })).toBeUndefined()
  expect(state.asked).toEqual([])
  // Nothing sent and nothing set aside: no row at all.
  expect(await ui.find({ key: 'stash' })).toBeUndefined()
  await ui.unmount()
})

test('a language named while the model is asked is taken up once it answers', OWN_LIST, async ($, on) => {
  const clock = mock.clock(on)
  const stored = new Map<string, unknown>()

  on('store.get', (_, e) => ({ value: stored.get(e.key) }) as never)
  on('store.set', (_, e) => (stored.set(e.key, (e as { value: unknown }).value), { value: undefined }) as never)

  const state = engine(on, ['почини тест'])
  let answer = () => {}

  state.whileAsked = () => new Promise<void>(resolve => (answer = resolve))
  await $.session.start(START)
  await clock.advance(10)
  expect(state.asked).toHaveLength(1)
  // A command of the list is no text to translate.
  expect(state.asked[0]).toContain('Brief status')
  expect(state.asked[0]).not.toContain('/compact')

  for (const text of ['please run every test', 'and tell me about all of them', 'then go on with the work']) {
    await $.prompt.submit({ text, origin: { kind: 'composer' }, wait: false } as never)
    await clock.advance(10)
  }

  // One question at a time; the language named meanwhile is taken up once
  // it ends.
  expect(state.asked).toHaveLength(1)
  state.reply = JSON.stringify({ buttons: ['a', 'b', 'c', 'd', 'e'].map(text => ({ label: text, text })) })
  const kept = () => (stored.get('quick') as { code: string; buttons: { text: string }[] })

  answer()
  await clock.advance(10)
  expect(state.asked).toHaveLength(2)
  expect(state.systems[1]).toContain('into English.')
  expect(await tips($)).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(kept().code).toBe('en')
  expect(kept().buttons.map(button => button.text)).toEqual(['a', 'b', 'c', 'd', 'e'])
})

test('the language of another session comes with its messages from the store; a word of no language asks nothing', OWN_LIST, async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on, { samples: ['почини тест'], quick: { source: quickItems(LIST), code: 'ru', buttons: ['статус', 'дальше?', 'вопросы?', 'проще', 'релиз'].map(text => ({ label: text, text })) } })
  const state = engine(on)

  await $.session.start(START)
  await clock.advance(10)
  await $.prompt.submit({ text: 'ok', origin: { kind: 'composer' }, wait: false } as never)
  await clock.advance(10)
  expect(state.asked).toEqual([])
  expect((await tips($))[0]).toBe('статус')
})

test('a quick message that fails says why', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on)

  await $.session.start(START)
  state.broken = true

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await twice(ui, 'quick-1')
  await clock.advance(10)
  expect(state.toasts).toHaveLength(1)
  expect(state.toasts[0]).toMatch(/^Not sent: /)
  await ui.unmount()
})

test('the first press changes the icon and sends nothing; it waits three seconds, and one button at a time', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const state = engine(on)

  await $.session.start(START)

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    state.submitted.length = 0
    await clock.advance(5000)

    const ui = await $.ui.mount({ ...BAND, surface })
    const icons = async () => (await ui.findAll({ type: 'Button' })).slice(0, 3).map(button => button.props.label)
    const words = async () => (await ui.findAll({ type: 'Text' })).map(text => text.text)
    const atRest = await words()

    expect(await icons()).toEqual(['📊', '💡', '▶️'])
    await ui.press({ key: 'quick-2' })
    expect(await icons()).toEqual(['📊', '💡', '✅'])
    // Nothing in words asks for the second press.
    expect(await words()).toEqual(atRest)
    await clock.advance(3000)
    expect(await icons()).toEqual(['📊', '💡', '▶️'])
    expect(state.submitted).toEqual([])

    // Too late for the second: it is a first one again.
    await ui.press({ key: 'quick-2' })
    expect(state.submitted).toEqual([])
    // Another button is armed instead, for three seconds of its own.
    await clock.advance(2000)
    await ui.press({ key: 'quick-1' })
    expect(await icons()).toEqual(['📊', '✅', '▶️'])
    await clock.advance(2000)
    expect(await icons()).toEqual(['📊', '✅', '▶️'])
    await ui.press({ key: 'quick-1' })
    expect(state.submitted.map(sent => sent.text)).toEqual(['Explain it briefly and more simply'])
    expect(await icons()).toEqual(['📊', '💡', '▶️'])
    // A press too many of a fast hand arms nothing.
    await ui.press({ key: 'quick-1' })
    expect(await icons()).toEqual(['📊', '💡', '▶️'])
    await ui.unmount()
  }
})

const CARDS: Record<string, string[]> = {
  'quick-0': ['"Brief status. Ask me your questions if you have any, and suggest what to do next"', 'Press twice to send'],
  'quick-1': ['"Explain it briefly and more simply"', 'Press twice to send'],
  'quick-2': ['"Do it"', 'Press twice to send'],
  stash: ['sets the text of the prompt box aside, and puts it back'],
  toggle: ['your last messages in full'],
}

test('the card of a command says that it runs', { options: { quickMessages: 'Compact = /compact; Cost = /cost' } }, async ($, on) => {
  mock.clock(on)
  mock.store(on)
  engine(on)
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const lines = async () => (await ui.findAll({ type: 'Text', text: /^(\/|Press )/ })).map(text => text.text)

  expect(await lines()).toEqual(['/compact', 'Press twice to run', '/cost', 'Press twice to run'])
  await ui.press({ key: 'quick-1' })
  // A button with no icon keeps its name.
  expect((await ui.find({ key: 'quick-1' }))?.props.label).toBe('✅ Cost')
  await ui.unmount()
})

test('each button has a hint of its own, hidden until the pointer is on it', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  engine(on)
  await $.session.start(START)
  await $.prompt.submit({ text: 'please fix the build', origin: { kind: 'composer' }, wait: false } as never)
  await clock.advance(10)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    // A drawn element holds its hover beside its props.
    type Drawn = { type?: string; props?: Record<string, unknown>; hover?: Record<string, unknown>; children?: Drawn[] }
    const all = (drawn: Drawn): Drawn[] => [drawn, ...(drawn.children ?? []).flatMap(all)]
    const elements = all((await ui.find({ type: 'Box' })) as unknown as Drawn)
    const buttons = elements.filter(element => element.type === 'Button')

    expect(buttons.map(button => button.props!.key)).toEqual(['quick-0', 'quick-1', 'quick-2', 'stash', 'toggle'])

    for (const button of buttons) {
      if (surface === 'desktop') {
        // The app floats a card with no scope, in the keyed Box of its button.
        const own = elements.filter(element => element.type === 'Box' && element.props?.key === `tip-${button.props!.key}`)

        expect(own).toHaveLength(1)
        expect(own[0]!.children).toHaveLength(2)
        expect(own[0]!.children![0]).toEqual(button)

        const card = own[0]!.children![1]!

        expect(card).toMatchObject({ type: 'Box', props: { display: 'none', position: 'absolute' }, hover: { display: 'flex' } })
        expect(card.hover?.scope).toBe(undefined)
        expect(card.props?.flexDirection).toBe('column')
        expect(card.children!.map(line => line.children)).toEqual(CARDS[String(button.props!.key)]!.map(line => [line]))
        continue
      }

      const lit = elements.filter(element => element.type === 'Box' && element.hover?.scope === button.props!.key)

      expect(button.hover?.scope).toBe(button.props!.key)
      expect(lit).toHaveLength(1)
      // Nothing moves as it shows.
      expect(lit[0]).toMatchObject({ props: { display: 'none', position: 'absolute' }, hover: { display: 'flex' } })
      expect(JSON.stringify(lit[0])).toContain(String(button.props!.label))
    }

    await ui.unmount()
  }
})
