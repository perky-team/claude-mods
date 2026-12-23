import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { ENGLISH, wordsOf } from './words'
import { NAME_SYSTEM } from './speech'
import type { Draft } from '../types'
import { draftLabel, draftOf, goneAfter, textOf, wholeOf } from './stash'
import { askText, byteLength, noteOf, oneLine, plain, readBack, readLine, whenOf } from './logic'

const BAND = {
  plugin: 'message-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const NOW = new Date(2026, 11, 16, 15, 0).getTime()
const HUMAN = { kind: 'human' }

const said = (text: string, at: number, more: object = {}) =>
  JSON.stringify({ type: 'user', origin: HUMAN, timestamp: new Date(at).toISOString(), message: { role: 'user', content: text }, ...more })
const answered = (text: string) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })

const partsOf = (file: string) => {
  const bytes = new TextEncoder().encode(file)

  return { size: bytes.length, part: async (offset: number, length: number) => new TextDecoder().decode(bytes.slice(offset, offset + length)) }
}

test('the words of the person, without what the app wraps around them', () => {
  expect(askText('<system-reminder>\nnot yours\n</system-reminder>\nпочини тест')).toBe('почини тест')
  expect(askText('<!-- reply 1 -->\n> a quoted answer\n\nнет, иначе')).toBe('нет, иначе')
  expect(askText('> only a quote')).toBe('> only a quote')
  expect(askText('look: <div>code</div> stays')).toBe('look: <div>code</div> stays')
  expect(askText('<pasted_content id="1">a log</pasted_content id="1">')).toBe('a log')
  expect(askText('what is it', true)).toBe('🖼 what is it')
  expect(askText('', true)).toBe('🖼')
})

test('a command or an event of the app is no message', () => {
  expect(askText('/compact')).toBe('')
  expect(askText('<command-message>x</command-message>\n<command-name>/x</command-name>')).toBe('')
  expect(askText('<side-sessions-event>done</side-sessions-event>')).toBe('')
  expect(askText('/home/me/a.txt what is it')).toBe('/home/me/a.txt what is it')
})

test('a transcript line: own, queued, sent by a button, or not own', () => {
  expect(readLine(said('привет', NOW))).toEqual({ text: 'привет', at: NOW })
  expect(
    readLine(JSON.stringify({ type: 'attachment', timestamp: new Date(NOW).toISOString(), attachment: { type: 'queued_command', prompt: 'и ещё', origin: HUMAN } })),
  ).toEqual({ text: 'и ещё', at: NOW })
  expect(readLine(said('статус', NOW, { origin: { kind: 'plugin', name: 'usage-band', asUser: true } }))).not.toBe(null)
  expect(readLine(said('alarm', NOW, { origin: { kind: 'plugin', name: 'task-watch' } }))).toBe(null)
  expect(readLine(said('done', NOW, { origin: { kind: 'task-notification' } }))).toBe(null)
  expect(readLine(said('x', NOW, { isSidechain: true }))).toBe(null)
  expect(readLine('{"origin": broken')).toBe(null)
})

test('a quick message sent into a running turn is found again, once', async () => {
  const note = (text: string, plugin = 'message-band') =>
    JSON.stringify({ type: 'attachment', timestamp: new Date(NOW).toISOString(), attachment: { type: 'plugin_note', plugin, content: [noteOf(text)] } })

  expect(readLine(note('статус кратко'))).toEqual({ text: 'статус кратко', at: NOW })
  expect(readLine(note('статус кратко', 'another'))).toBe(null)

  // Sent again as a message after the turn: one entry, of the later time.
  const { size, part } = partsOf([said('начни', NOW - 2), note('дальше?'), said('дальше?', NOW + 5)].join('\n') + '\n')

  expect(await readBack(size, part)).toEqual([{ text: 'начни', at: NOW - 2 }, { text: 'дальше?', at: NOW + 5 }])
})

test('a long file is read from its end, across parts cut inside a letter', async () => {
  const noise = JSON.stringify({ type: 'user', note: 'ы'.repeat(700_001) })
  const lines = [said('первое', 1), said('второе', 2), noise, said('третье', 3), noise, answered('old'), said('четвёртое', 4), noise, noise, answered('начало'), answered('итог'), noise]
  const { size, part } = partsOf(`${lines.join('\n')}\n`)
  const found = await readBack(size, part)

  expect(found.map(ask => ask.text)).toEqual(['второе', 'третье', 'четвёртое'])
  expect(byteLength('ы🖼')).toBe(6)
})

test('a line longer than any part is passed over', async () => {
  const { size, part } = partsOf([said('до', 1), JSON.stringify({ note: 'a'.repeat(9 * 1024 * 1024) }), answered('после')].join('\n'))

  expect(await readBack(size, part)).toEqual([{ text: 'до', at: 1 }])
})

test('the time today, the day before that', () => {
  expect(whenOf(new Date(2026, 11, 16, 9, 5).getTime(), NOW, 'en')).toBe('09:05')
  expect(whenOf(new Date(2026, 11, 15, 14, 32).getTime(), NOW, 'ru')).toBe('15 дек, 14:32')
  expect(whenOf(new Date(2026, 11, 15, 14, 32).getTime(), NOW, 'es')).toBe('15 dic, 14:32')
  // A code the runtime cannot read: the computer's own way.
  expect(whenOf(new Date(2026, 11, 15, 14, 32).getTime(), NOW, 'xx-1')).toMatch(/15.*14:32/)
})

test('a message that ends in one backslash is a draft', () => {
  expect(draftOf('почини загрузку \\')).toBe('почини загрузку')
  expect(draftOf('почини загрузку\\')).toBe('почини загрузку')
  expect(draftOf('две\nстроки\n\\')).toBe('две\nстроки')
  expect(draftOf('\\')).toBe('')
  expect(draftOf('<system-reminder>x</system-reminder>\nтекст \\')).toBe('текст')
  expect(draftOf('<pasted_content id="1">log</pasted_content id="1"> \\')).toBe('<pasted_content id="1">log</pasted_content id="1">')
})

test('code of the person\'s in a draft stays, its custom elements too', () => {
  expect(draftOf('почини <el-button type="x">Да</el-button> \\')).toBe('почини <el-button type="x">Да</el-button>')
})

test('a cut line does not end in half a sign', () => {
  expect(/\p{Surrogate}/u.test(oneLine(`${'а'.repeat(298)}😀😀`))).toBe(false)
})

test('any other message goes to Claude', () => {
  for (const text of ['почини \\ загрузку', 'a\\\nb', 'открой C:\\work\\', 'x \\\\', 'обычное', '']) {
    expect(draftOf(text)).toBe(null)
  }
})

test('a picture comes back as the path of its file', () => {
  expect(textOf({ id: '1', text: 'что тут', at: 1, files: ['/d/a.png'] })).toBe('что тут\n/d/a.png')
})

test('the row: resumed, opened, and moved on by a new message', async ($, on) => {
  const { size, part } = partsOf([said('раньше', NOW - 7200_000), answered('да'), said('почини\nтест', NOW - 3600_000), answered('Починил.')].join('\n'))

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }) as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('fs.stat', () => ({ value: { kind: 'file', size, mtimeMs: NOW, isLink: false } }) as never)
  on('fs.read', async (_, e) => ({ value: await part((e as { offset?: number }).offset ?? 0, (e as { length?: number }).length ?? size) }) as never)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['desktop', 'terminal', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })

    expect((await ui.find({ type: 'Text', text: /почини тест/ }))?.text).toBe('14:00 · почини тест')
    expect(await ui.find({ type: 'Text', text: /раньше/ })).toBe(undefined as never)

    await ui.press({ key: 'toggle' } as never)
    expect((await ui.find({ type: 'Text', text: /раньше/ }))?.text).toBe('13:00 · раньше')
    // The earlier ones stand over the last, in the same column; nothing of Claude's.
    expect((await ui.findAll({ type: 'Text', text: /\d\d:\d\d · ./ })).map(text => text.text)).toEqual(['13:00 · раньше', '14:00 · почини\nтест'])
    expect(await ui.find({ type: 'Text', text: /Починил/ })).toBeUndefined()
    await ui.press({ key: 'toggle' } as never)
    await ui.unmount()
  }

  await $.prompt.submit({ text: 'новое', wait: false, origin: { kind: 'composer' } } as never)
  await $.prompt.submit({ text: 'not mine', wait: false, origin: { kind: 'task-notification' } } as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /новое/ }))?.text).toBe('15:00 · новое')
  await ui.unmount()
})

// The small model as the mods ask it about language: a language named by the
// letters of the messages, and a translation that marks each text with its code.
const marked = (code: string, text: string): string => `[${code}] ${text}`

const haiku = (e: { system?: unknown; prompt?: unknown }): string | null => {
  const system = String(e.system ?? '')
  const prompt = String(e.prompt ?? '')

  if (system === NAME_SYSTEM) {
    const cyrillic = prompt.match(/\p{Script=Cyrillic}/gu)?.length ?? 0
    const latin = prompt.match(/\p{Script=Latin}/gu)?.length ?? 0

    return JSON.stringify(cyrillic * 4 < latin ? { code: 'en', name: 'English' } : /[іїєґ]/i.test(prompt) ? { code: 'uk', name: 'Ukrainian' } : { code: 'ru', name: 'Russian' })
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

// The engine's side: a prompt box, a store, a folder of files.
const engine = (on: On, speaks?: 'ru') => {
  const held = { box: '', takes: true, full: false, refuses: false, unreadable: false, gate: undefined as Promise<void> | undefined, isKept: false, transcript: '/none', id: 's1', store: new Map<string, unknown>(), files: new Map<string, string>(), toasts: [] as string[], entered: [] as string[] }

  // A session of the person's wrote in Russian before.
  if (speaks === 'ru') {
    held.store.set('samples', ['почини, пожалуйста, тест'])
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('model.complete', (_, e) => {
    const text = haiku(e)

    return text === null ? { value: { isAnswered: false, reason: 'api-error' } as never } : { value: { isAnswered: true, text, usage: {} } as never }
  })
  on('session.end', (_, e) => {
    held.id = held.isKept ? held.id : 's2'

    return { sessionId: e.sessionId }
  })
  on('session.id', () => ({ value: held.id }) as never)
  on('session.info', () => ({ value: { transcriptPath: held.transcript } }) as never)
  // A file's name says when it was written.
  on('fs.stat', (_, e) => {
    if (!held.files.has(e.path)) {
      throw new Error('ENOENT')
    }

    return { value: { size: 1, mtimeMs: Number(/(\d+)\.png$/.exec(e.path)?.[1]) } } as never
  })
  on('fs.list', () => ({ value: [...held.files.keys()].map(path => ({ name: path.split('/').at(-1) })) }) as never)
  on('fs.write', (_, e) => {
    held.files.set(e.path, (e as { base64?: string }).base64 ?? '')

    return { value: undefined } as never
  })
  on('fs.remove', (_, e) => {
    held.files.delete(e.path)

    return { value: undefined } as never
  })
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }) as never)
  on('store.get', (_, e) => {
    if (held.unreadable) {
      throw new Error('unreadable')
    }

    return { value: held.store.get(e.key) } as never
  })
  on('store.set', (_, e) => {
    if (held.full) {
      throw new Error('over 4 MiB')
    }

    held.store.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('store.delete', (_, e) => {
    held.store.delete(e.key)

    return { value: undefined } as never
  })
  on('prompt.read', async () => {
    const value = { text: held.box, cursor: 0 }

    await held.gate

    return { value } as never
  })
  on('prompt.fill', (_, e) => {
    if (held.takes) {
      held.box = e.text
    }

    return { isFilled: held.takes, ...(held.takes ? {} : { refusal: 'no_composer' }) } as never
  })
  on('prompt.submit', (_, e) => {
    if (held.refuses) {
      return { drop: 'not now' }
    }

    held.entered.push(e.text)

    return { text: e.text }
  })
  on('ui.toast', (_, e) => {
    held.toasts.push(String((e as { text?: unknown }).text))

    return { value: undefined } as never
  })

  return held
}

const sent = (text: string, attachments?: object[]) => ({ text, wait: false, origin: { kind: 'composer' }, ...(attachments ? { attachments } : {}) }) as never
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('the button: sets aside, puts back, lists several, keeps what it cannot place', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on, 'ru')

  await $.session.start(START)
  // The words are put into the language of the messages.
  await clock.advance(0)
  await $.prompt.submit(sent('первое'))

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const label = async () => (await ui.find({ key: 'stash' }))?.text

  await ui.press({ key: 'stash' })
  expect(held.toasts.length).toBe(1)

  held.box = 'черновик один'
  await ui.press({ key: 'stash' })
  expect(held.box).toBe('')
  expect(await label()).toBe('📁 1')
  expect((await ui.find({ type: 'Text', text: /Saved for later/ }))?.text).toBe(`✓ ${wordsIn('ru').saved}: черновик один`)
  expect((held.store.get('drafts/s1') as unknown[]).length).toBe(1)

  await ui.press({ key: 'stash' })
  expect(held.box).toBe('черновик один')
  expect(await label()).toBe('📁')
  expect(held.store.has('drafts/s1')).toBe(false)

  await ui.press({ key: 'stash' })
  held.box = 'черновик два'
  await ui.press({ key: 'stash' })
  expect(await label()).toBe('📁 2')
  await ui.press({ key: 'stash' })

  const [first] = held.store.get('drafts/s1') as { id: string }[]

  // What stands in the box is set aside in its turn.
  held.box = 'начал третье'
  expect((await ui.find({ key: `restore-${first!.id}` }))?.props.label).toBe('черновик один')
  await ui.press({ key: `restore-${first!.id}` })
  expect(held.box).toBe('черновик один')
  expect((held.store.get('drafts/s1') as { text: string }[]).map(draft => draft.text)).toEqual(['черновик два', 'начал третье'])

  // A box that takes nothing loses nothing.
  held.takes = false
  await ui.press({ key: 'stash' })
  expect(held.box).toBe('черновик один')
  expect(await label()).toBe('📁 2')
  expect(held.toasts.length).toBe(2)

  // A draft not wanted is put back and wiped from the box.
  held.takes = true

  for (const { id } of held.store.get('drafts/s1') as { id: string }[]) {
    held.box = ''

    if ((await ui.find({ key: `restore-${id}` })) === undefined) {
      await ui.press({ key: 'stash' })
    }

    if (held.box === '') {
      await ui.press({ key: `restore-${id}` })
    }
  }

  expect(await label()).toBe('📁')
  expect(held.store.has('drafts/s1')).toBe(false)
  await ui.unmount()
  void clock
})

// The bytes of a picture are the engine's own to read, and no test stands in
// for it: here one that cannot be read is told of, and the text is kept.
test('the backslash: nothing reaches Claude, a backslash alone puts it back', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on, 'ru')

  await $.session.start(START)
  // The words are put into the language of the messages.
  await clock.advance(0)
  await $.prompt.submit(sent('настоящее'))

  const dropped = await $.prompt.submit(sent('что тут \\', [{ type: 'image', id: 'gone' }]))

  expect(dropped.drop).toBe(`${wordsIn('ru').saved}: что тут (${wordsIn('ru').lost(1)})`)
  expect(held.entered).toEqual(['настоящее'])

  // The row says so for a moment, then names the last message that was sent.
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /Saved for later/ }))?.text).toBe(`✓ ${wordsIn('ru').saved}: что тут (${wordsIn('ru').lost(1)})`)
  expect(await ui.find({ type: 'Text', text: /настоящее/ })).toBe(undefined as never)
  await clock.advance(4100)

  expect((await ui.find({ type: 'Text', text: /настоящее/ }))?.text).toBe('15:00 · настоящее')

  expect((await $.prompt.submit(sent('\\'))).drop).toBe('📁')
  await clock.advance(500)
  expect(held.box).toBe('что тут')
  expect((await $.prompt.submit(sent('\\'))).drop).toBe('📁 0')
  expect(held.entered).toEqual(['настоящее'])
  await ui.unmount()
})

test('drafts outlive a restart and a /clear, in a new session without a message too', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on)

  held.store.set('drafts/s1', [{ id: 'd', text: 'на потом', at: 1, files: [] }, { junk: true }])
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ key: 'stash' }))?.text).toBe('📁 1')
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} } as never)
  await clock.advance(1500)
  expect([...held.store.keys()]).toEqual(['drafts/s2'])
  // Where the id stays the same, the drafts are not deleted as the old one's.
  held.isKept = true
  await $.session.end({ reason: 'clear', sessionId: 's2', resume: {} } as never)
  await clock.advance(1500)
  expect([...held.store.keys()]).toEqual(['drafts/s2'])
  expect((await ui.find({ key: 'stash' }))?.text).toBe('📁 1')
  await ui.unmount()
})

test('a store that takes nothing: the draft is kept for the session, and does not reach Claude', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })

  const held = engine(on, 'ru')

  await $.session.start(START)
  // The words are put into the language of the messages.
  await clock.advance(0)
  held.full = true
  expect((await $.prompt.submit(sent('важное \\'))).drop).toBe(`${wordsIn('ru').saved}: важное`)
  expect(held.entered).toEqual([])
  expect(held.toasts.length).toBe(1)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ key: 'stash' }))?.text).toBe('📁 1')
  await ui.unmount()
})

test('a draft set aside just after a /clear is not lost to the ones carried over', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on)

  held.store.set('drafts/s1', [{ id: 'd', text: 'старый', at: 1, files: [] }])
  await $.session.start(START)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} } as never)
  await $.prompt.submit(sent('новый \\'))
  await clock.advance(1500)
  expect((held.store.get('drafts/s2') as { text: string }[]).map(draft => draft.text)).toEqual(['старый', 'новый'])
})

test('a picture alone is told of in the language of the session', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on, 'ru')
  await $.session.start(START)
  // The words are put into the language of the messages.
  await clock.advance(0)
  await $.prompt.submit(sent('почини'))
  expect((await $.prompt.submit(sent('ok \\'))).drop).toBe(`${wordsIn('ru').saved}: ok`)
})

test('two presses at once put back one draft, once', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  held.store.set('drafts/s1', [{ id: 'd', text: 'один', at: 1, files: [] }])
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  await Promise.all([ui.press({ key: 'stash' }), ui.press({ key: 'stash' })])
  expect(held.box).toBe('один')
  expect(held.store.has('drafts/s1')).toBe(false)
  await ui.unmount()
})

test('two presses at once in the list put back the first one alone', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  held.store.set('drafts/s1', ['один', 'два'].map((text, i) => ({ id: `d${i}`, text, at: 1, files: [] })))
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'stash' })
  // The second comes while the first still waits for the box.
  let pass = () => {}
  held.gate = new Promise(resolve => (pass = resolve))

  const presses = [ui.press({ key: 'restore-d0' }), ui.press({ key: 'restore-d1' })]

  pass()
  await Promise.all(presses)
  expect(held.box).toBe('один')
  expect((held.store.get('drafts/s1') as { text: string }[]).map(draft => draft.text)).toEqual(['два'])
  // The list closes with it.
  expect(await ui.find({ key: 'restore-d1' })).toBeUndefined()
  await ui.unmount()
})

test('a draft put back leaves its picture on the disk; a file of 90 days goes', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)
  const fresh = `/data/drafts/${NOW - 1000}.png`
  const kept = `/data/drafts/${NOW - 89 * 24 * 60 * 60 * 1000}.png`
  const stale = `/data/drafts/${NOW - 91 * 24 * 60 * 60 * 1000}.png`

  held.files.set(fresh, '').set(kept, '').set(stale, '')
  held.store.set('drafts/s1', [{ id: 'a', text: 'раз', at: 1, files: [fresh] }, { id: 'b', text: 'два', at: 2, files: [kept] }])
  await $.session.start(START)
  expect([...held.files.keys()]).toEqual([fresh, kept])

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'stash' })
  expect((await ui.find({ key: 'restore-b' }))?.props.label).toBe('🖼 два')
  await ui.press({ key: 'restore-b' })
  expect(held.box).toBe(`два\n${kept}`)
  expect([...held.files.keys()]).toEqual([fresh, kept])
  await ui.unmount()
})

test('a store that cannot be read does not take the drafts of the session away', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  await $.session.start(START)
  await $.prompt.submit(sent('важное \\'))
  held.unreadable = true
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ key: 'stash' }))?.text).toBe('📁 1')
  await ui.unmount()
})

test('a draft put back just after a /clear does not come back', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on)

  held.store.set('drafts/s1', [{ id: 'd', text: 'старый', at: 1, files: [] }])
  await $.session.start(START)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} } as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  await ui.press({ key: 'stash' })
  expect(held.box).toBe('старый')
  await clock.advance(1500)
  expect((await ui.find({ key: 'stash' }))?.text).toBe('📁')
  expect(held.store.has('drafts/s1')).toBe(false)
  await ui.unmount()
})

test('only the person\'s own words are a draft: a command, another mod and an event pass', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  await $.session.start(START)

  for (const more of [{ command: 'review' }, { isMeta: true }, { origin: { kind: 'plugin', name: 'other' } }, { origin: { kind: 'task-notification' } }]) {
    await $.prompt.submit({ text: 'x \\', wait: false, origin: { kind: 'composer' }, ...more } as never)
  }

  expect(held.entered.length).toBe(4)
  expect(held.store.has('drafts/s1')).toBe(false)

  for (const kind of ['bridge', 'sdk']) {
    await $.prompt.submit({ text: 'y \\', wait: false, origin: { kind } } as never)
  }

  expect(held.entered.length).toBe(4)
  expect((held.store.get('drafts/s1') as unknown[]).length).toBe(2)
})

test('a survey takes the row; a /clear takes the last message and leaves the buttons', async ($, on) => {
  mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)
  await $.prompt.submit(sent('почини тест'))

  const survey = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true }, surface: 'desktop' })

  expect(await survey.find({ type: 'Button' })).toBeUndefined()
  await survey.unmount()

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const keys = async () => (await ui.findAll({ type: 'Button' })).map(button => button.key)

  expect(await keys()).toEqual(['ok', 'menu', 'stash', 'toggle'])
  await $.session.end({ reason: 'other', sessionId: 's1', resume: {} } as never)
  expect(await keys()).toEqual(['ok', 'menu', 'stash', 'toggle'])
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} } as never)
  expect(await keys()).toEqual(['ok', 'menu', 'stash'])
  await ui.unmount()
})

test('the time of yesterday\'s message gains its date with no message sent', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })

  engine(on)
  await $.session.start(START)
  await $.prompt.submit(sent('почини'))

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: /^15:00 · почини$/ })).toBeTruthy()
  await clock.advance(10 * 60 * 60 * 1000)
  expect(await ui.find({ type: 'Text', text: /^16 дек, 15:00 · почини$/ })).toBeTruthy()
  await ui.unmount()
})

test('the summary of a compacted conversation is no message', () => {
  expect(readLine(said('This session is being continued', NOW))).not.toBe(null)
  expect(readLine(said('This session is being continued', NOW, { isCompactSummary: true }))).toBe(null)
})

test('a picture alone that cannot be read is not set aside as an empty draft', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  await $.session.start(START)
  held.store.set('drafts/s1', [])
  expect((await $.prompt.submit(sent('\\', [{ type: 'image', id: 'gone' }]))).drop).toBe('(attachments that could not be kept: 1)')
  expect(held.box).toBe('')
  expect(held.store.get('drafts/s1')).toEqual([])
  expect(held.entered).toEqual([])
})

test('a new message closes the open row', async ($, on) => {
  mock.clock(on, { now: NOW })
  engine(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.session.start(START)
  await $.prompt.submit(sent('первое'))
  await $.turn.complete({ answer: 'Готово', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const isBare = async () => (await ui.find({ key: 'toggle' }))?.props.plain === true

  expect(await isBare()).toBe(true)
  await ui.press({ key: 'toggle' })
  expect(await isBare()).toBe(false)
  await $.prompt.submit(sent('второе'))
  expect(await isBare()).toBe(true)
  await ui.unmount()
})

test('a start again: the list is closed; the last message stays, unless it is another conversation', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  held.store.set('drafts/s1', ['один', 'два'].map((text, i) => ({ id: `d${i}`, text, at: 1, files: i === 0 ? ['/p.png'] : [] })))
  await $.session.start(START)
  await $.prompt.submit(sent('почини'))

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'stash' })
  expect((await ui.find({ key: 'stash' }))?.props.plain).toBeUndefined()
  // A draft with a picture says so.
  expect((await ui.find({ key: 'restore-d0' }))?.props.label).toBe('🖼 один')
  expect((await ui.find({ key: 'restore-d1' }))?.props.label).toBe('два')
  await $.session.start(START)
  expect(await ui.find({ key: 'restore-d0' })).toBeUndefined()
  expect(await ui.find({ key: 'toggle' })).toBeTruthy()
  held.transcript = '/other'
  await $.session.start(START)
  expect(await ui.find({ key: 'toggle' })).toBeUndefined()
  await ui.unmount()
})

test('two notices in a row: the second has its own four seconds', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })

  engine(on, 'ru')
  await $.session.start(START)
  // The words are put into the language of the messages.
  await clock.advance(0)
  await $.prompt.submit(sent('раз \\'))
  await clock.advance(3000)
  await $.prompt.submit(sent('два \\'))
  await clock.advance(2000)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: new RegExp(`${wordsIn('ru').saved.replace(/[[\]]/g, '\\$&')}: два`) })).toBeTruthy()
  await clock.advance(2100)
  expect(await ui.find({ type: 'Text', text: /Saved for later/ })).toBeUndefined()
  await ui.unmount()
})

test('one thing is open at a time, its button on a ground of its own', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  held.store.set('drafts/s1', ['один', 'два'].map((text, i) => ({ id: `d${i}`, text, at: 1, files: [] })))
  await $.session.start(START)
  await $.prompt.submit(sent('первое'))
  await $.prompt.submit(sent('второе'))

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const open = async () => ({
    message: (await ui.find({ type: 'Text', text: /первое/ })) !== undefined,
    drafts: (await ui.find({ key: 'restore-d0' })) !== undefined,
    menu: (await ui.find({ key: 'compact' })) !== undefined,
    onGround: (await ui.findAll({ type: 'Button' })).filter(({ key, props }) => ['toggle', 'stash', 'menu'].includes(String(key)) && props.plain !== true).map(({ key }) => key),
  })

  expect(await open()).toEqual({ message: false, drafts: false, menu: false, onGround: [] })
  await ui.press({ key: 'toggle' })
  expect(await open()).toEqual({ message: true, drafts: false, menu: false, onGround: ['toggle'] })
  await ui.press({ key: 'stash' })
  expect(await open()).toEqual({ message: false, drafts: true, menu: false, onGround: ['stash'] })
  await ui.press({ key: 'menu' })
  expect(await open()).toEqual({ message: false, drafts: false, menu: true, onGround: ['menu'] })
  await ui.press({ key: 'menu' })
  expect(await open()).toEqual({ message: false, drafts: false, menu: false, onGround: [] })
  await ui.unmount()
})


test('a draft in the list is one button, its label cut to the row', () => {
  const draft = { id: 'a', text: 'слово '.repeat(60), at: 1, files: [] as string[] }

  expect(draftLabel(draft, 100).length).toBeLessThanOrEqual(90)
  expect(draftLabel(draft, 100).endsWith('…')).toBe(true)
  expect(draftLabel(draft, 5).length).toBeGreaterThan(10)
  expect(draftLabel({ ...draft, text: 'две\nстроки' }, 100)).toBe('две строки')
  expect(draftLabel({ ...draft, text: '', files: ['/a.png'] }, 100)).toBe('🖼')
})

test('the mark tells in a tooltip what the row is, in the language of the messages', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const tip = async () => {
    const { source, isInteractive } = (await ui.find({ type: 'Svg' }))?.props ?? {}

    // Only an interactive picture shows its tooltip.
    expect(isInteractive).toBe(true)

    // The list as drawn: a line ends with a run of blanks.
    return /<title>(.*?)<\/title>/.exec(String(source))?.[1]?.split(' ').map(line => line.replace(/[\u2007\u2800]+$/, '').replaceAll('\u202F', '').replaceAll('\u2011', '-').replaceAll('\u2215', '/').replaceAll('\u00A0', ' '))
  }

  // No message yet, so no 📌 in the row, nor in the list.
  expect(await tip()).toEqual([
    'message-band: your last message, drafts and quick messages',
    '• 👌 a short yes to Claude: press it twice',
    '• 💬 quick messages, sent with one press',
    '• 📁 sets the text of the prompt box aside, and puts it back',
  ])
  await $.prompt.submit(sent('почини тест'))
  // The small model names the language and puts the words into it.
  await clock.advance(0)
  const ru = wordsIn('ru')
  expect(await tip()).toEqual([ru.about, `• 👌 ${ru.ok}`, `• 💬 ${ru.quick}`, `• 📁 ${ru.drafts}`, `• 📌 ${ru.pin}`])
  await ui.unmount()
})

test('the terminal gives a dropped message back to the box: it is taken out, other words stay', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on)
  const texts = () => ((held.store.get('drafts/s1') ?? []) as { text: string }[]).map(draft => draft.text)

  await $.session.start(START)
  await $.prompt.submit(sent('раз \\ '))
  held.box = 'раз \\ '
  await clock.advance(1000)
  expect(held.box).toBe('')
  expect(texts()).toEqual(['раз'])

  await $.prompt.submit(sent('два \\ '))
  held.box = 'уже новое'
  await clock.advance(1000)
  expect(held.box).toBe('уже новое')

  // A backslash alone is not set aside as a draft of its own.
  await $.prompt.submit(sent('\\ '))
  held.box = '\\ '
  await clock.advance(1000)
  expect(held.box).toBe('два')
  expect(texts()).toEqual(['раз'])
})

test('colors pasted from a terminal do not take the row away, and go back as they were', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })

  const held = engine(on)
  const pasted = 'почини \x1b[1;31merror\x1b[0m\x07 в тесте'

  await $.session.start(START)
  await $.prompt.submit(sent(`${pasted} \\`))
  await $.prompt.submit(sent('второй \x1b[2mчерновик \\'))
  await $.prompt.submit(sent(pasted))
  await clock.advance(5000)

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })

    expect((await ui.find({ type: 'Text', text: /почини/ }))?.text).toContain('почини error в тесте')
    await ui.press({ key: 'toggle' } as never)
    expect((await ui.find({ type: 'Text', text: /почини/ }))?.text).toContain('почини error в тесте')
    await ui.press({ key: 'stash' } as never)

    const [draft] = held.store.get('drafts/s1') as { id: string }[]

    expect((await ui.find({ key: `restore-${draft!.id}` } as never))?.props.label).toBe('почини error в тесте')
    await ui.press({ key: 'stash' } as never)
    await ui.unmount()
  }

  expect((held.store.get('drafts/s1') as { text: string }[])[0]!.text).toBe(pasted)
})

test('the signs a row cannot hold', () => {
  expect(plain('a\x1b]8;;https://x\x1b\\b\x1b[0Kc\x00\x7f\x9b')).toBe('abc')
  expect(plain('a\r\nb\rc\td')).toBe('a\nb\nc\td')
  expect(plain('🚀 ok')).toBe('🚀 ok')
  expect(plain('🚀'.slice(0, 1))).toBe('')
})

test('a message another mod keeps from Claude is not shown as sent', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  await $.session.start(START)
  await $.prompt.submit(sent('первое'))
  await $.prompt.submit(sent('второе'))
  await $.prompt.submit(sent('третье'))
  held.refuses = true
  await $.prompt.submit(sent('не дойдёт'))
  // The same words again, refused: the time is the first one's still.
  await $.prompt.submit(sent('третье'))

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'toggle' })
  expect((await ui.findAll({ type: 'Text', text: /\d\d:\d\d · ./ })).map(text => text.text)).toEqual(['15:00 · первое', '15:00 · второе', '15:00 · третье'])
  await ui.unmount()
})

test('a /clear whose new record is not written leaves the old one on the disk', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on)

  await $.session.start(START)
  await $.prompt.submit(sent('важное \\'))
  held.full = true
  await $.session.end({ reason: 'clear', sessionId: 's1' } as never)
  await clock.advance(2000)
  expect((held.store.get('drafts/s1') as { text: string }[]).map(draft => draft.text)).toEqual(['важное'])
  expect(held.toasts).toEqual([wordsIn('ru').notKept])

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ key: 'stash' }))?.props.label).toBe('📁 1')
  await ui.unmount()
})

test('what the mod says has a word for each thing, and fills in what it names', () => {
  const english = wordsOf(ENGLISH)

  expect(english.lost(2)).toBe('attachments that could not be kept: 2')
  expect(english.willRun('/compact')).toBe('/compact will run when this turn ends')
  expect(wordsIn('ru').notSent('no')).toBe('[ru] Not sent: no')
  // A table that lacks a text says it in English.
  expect(wordsOf({}).saved).toBe('Saved for later')
})

test('a message of blocks: its texts and its picture, nothing else of it', () => {
  const blocks = (content: unknown[], more = {}) => said('', NOW, { message: { role: 'user', content }, ...more })

  expect(readLine(blocks([{ type: 'text', text: 'что тут' }, { type: 'image', source: {} }, { type: 'tool_result', text: 'no' }, { type: 'text', text: 5 }, null]))).toEqual({ text: '🖼 что тут', at: NOW })
  expect(readLine(blocks([{ type: 'text', text: 'один' }, { type: 'text', text: 'два' }]))).toEqual({ text: 'один\nдва', at: NOW })
  // Without a time, or a word of its own, it is no message.
  expect(readLine(blocks([{ type: 'text', text: 'x' }], { timestamp: 'never' }))).toBe(null)
  expect(readLine(blocks([{ type: 'tool_result', text: 'no' }]))).toBe(null)
})

test('a message longer than a part is read whole; the search ends far from the end', async () => {
  const picture = said('', 7, { message: { role: 'user', content: [{ type: 'text', text: 'с картинкой' }, { type: 'image', source: 'a'.repeat(2.5 * 1024 * 1024) }] } })
  const { size, part } = partsOf(`${said('до', 1)}\n${picture}\n${answered('да')}\n`)

  expect((await readBack(size, part)).map(ask => ask.text)).toEqual(['до', '🖼 с картинкой'])

  // 200 MB of answers: 32 of them are looked through, not more.
  let read = 0
  const row = `${answered('x'.repeat(1000))}\n`
  const found = await readBack(200 * 1024 * 1024, async (_, length) => {
    read += length

    return row.repeat(Math.ceil(length / row.length)).slice(-length)
  })

  expect(found).toEqual([])
  expect(Math.round(read / 1024 / 1024)).toBeGreaterThan(31)
  expect(Math.round(read / 1024 / 1024)).toBeLessThan(35)
})

test('a transcript without a message near its end does not take away what was heard live', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  on('fs.read', () => ({ value: '' }) as never)
  held.transcript = '/t'
  held.files.set('/t', '').set('/other', '')
  await $.session.start(START)
  await $.prompt.submit(sent('почини'))
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: /почини/ })).toBeTruthy()
  // Another conversation's file has none: the row has none either.
  held.transcript = '/other'
  await $.session.start(START)
  expect(await ui.find({ type: 'Text', text: /почини/ })).toBeUndefined()
  await ui.unmount()
})

test('a picture of several parts is put together; one that cannot be read is told of', async () => {
  const parts = new Map<number, object>([[0, { mediaType: 'image/jpeg', base64: 'AAAA', next: 3 }], [3, { mediaType: 'image/jpeg', base64: 'BBBB', next: 6 }], [6, { mediaType: 'image/jpeg', base64: 'CC' }]])
  const only = (mediaType: string) => wholeOf(async () => ({ mediaType, base64: 'A' }) as never)

  expect(await wholeOf(async offset => parts.get(offset) as never)).toEqual({ base64: 'AAAABBBBCC', ending: 'jpg' })
  expect((await only('image/png')).ending).toBe('png')
  expect((await only('image/svg+xml')).ending).toBe('svg')
  expect((await only('text/plain')).ending).toBe('txt')
  expect((await only('')).ending).toBe('bin')
  await expect(wholeOf(async () => ({ deny: 'gone' }) as never)).rejects.toThrow('gone')
  await expect(wholeOf(async () => ({ unreadable: 'broken' }) as never)).rejects.toThrow('broken')
})

test('a draft the box does not take stays, with what stood in the box', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })

  const held = engine(on, 'ru')

  await $.session.start(START)
  // The words are put into the language of the messages.
  await clock.advance(0)
  await $.prompt.submit(sent('отложено \\'))
  await $.prompt.submit(sent('ещё одно \\'))

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'stash' })
  held.box = 'печатаю'
  held.takes = false

  const [first] = held.store.get('drafts/s1') as Draft[]

  await ui.press({ key: `restore-${first!.id}` })
  expect(held.toasts).toEqual([wordsIn('ru').notPutBack('refused')])
  expect(held.box).toBe('печатаю')
  expect((held.store.get('drafts/s1') as Draft[]).map(draft => draft.text)).toEqual(['отложено', 'ещё одно'])
  await ui.unmount()
})

test('a broken record among the drafts is passed over', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)
  const whole = { id: 'a', text: 'раз', at: 1, files: [] }

  held.store.set('drafts/s1', [whole, null, { ...whole, id: 1 }, { ...whole, text: 1 }, { ...whole, at: '1' }, { ...whole, files: '/p' }, { ...whole, files: [1] }])
  await $.session.start(START)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ key: 'stash' }))?.props.label).toBe('📁 1')
  await ui.unmount()
})

test('the language: kept by another session until a message here, told by the person\'s own words alone', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })

  const held = engine(on)
  const about = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    const said = (await ui.find({ type: 'Svg' }))?.props.alt

    await ui.unmount()

    return said
  }

  held.store.set('samples', ['почини, пожалуйста', 5, 'и ещё один тест'])
  await $.session.start(START)
  await clock.advance(0)
  expect(await about()).toBe(wordsIn('ru').about)
  // Nothing to tell a language by, or not the person's: it stays.
  await $.prompt.submit(sent('ok'))
  await $.prompt.submit({ text: 'please run the failing tests', wait: false, origin: { kind: 'plugin', name: 'other', asUser: true } } as never)
  await clock.advance(0)
  expect(await about()).toBe(wordsIn('ru').about)
  expect(held.store.get('samples')).toEqual(['почини, пожалуйста', 5, 'и ещё один тест'])
  // One message outweighs both of the other session.
  await $.prompt.submit({ text: 'please run the failing tests', wait: false, origin: { kind: 'sdk' } } as never)
  await clock.advance(0)
  expect(await about()).toBe(wordsOf(ENGLISH).about)
  expect(held.store.get('samples')).toEqual(['please run the failing tests'])
  // A start again changes nothing.
  await $.session.start(START)
  await clock.advance(0)
  expect(await about()).toBe(wordsOf(ENGLISH).about)
  // A draft is the person's own words too.
  await $.prompt.submit(sent('почини сначала тест \\'))
  await $.prompt.submit(sent('потом почини сборку \\'))
  await clock.advance(0)
  expect(await about()).toBe(wordsIn('ru').about)
})

test('a message another mod sends as the person\'s stands in the row', async ($, on) => {
  mock.clock(on, { now: NOW })
  engine(on)
  await $.session.start(START)
  await $.prompt.submit({ text: 'дальше?', wait: false, origin: { kind: 'plugin', name: 'other', asUser: true } } as never)
  await $.prompt.submit({ text: 'тревога', wait: false, origin: { kind: 'plugin', name: 'other' } } as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: /дальше\?/ })).toBeTruthy()
  await ui.unmount()
})

test('a draft goes only when its text is known to stand elsewhere', () => {
  expect(goneAfter({ isFilled: true }, 'draft', 'copy')).toBe('draft')
  expect(goneAfter({ isFilled: false, refusal: 'dialog' }, 'draft', 'copy')).toBe('copy')
  expect(goneAfter({ isFilled: false }, 'draft', 'copy')).toBe('copy')
  // The app did not answer: the text may have landed over what stood there.
  expect(goneAfter({ isFilled: false, refusal: 'unanswered' }, 'draft', 'copy')).toBe(undefined)
})

test('a draft the box refused is carried over a /clear', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const held = engine(on)

  await $.session.start(START)
  await $.prompt.submit(sent('отложено \\'))
  held.takes = false

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'stash' })
  await $.session.end({ reason: 'clear', sessionId: 's1' } as never)
  await clock.advance(2000)
  expect((held.store.get('drafts/s2') as Draft[]).map(draft => draft.text)).toEqual(['отложено'])
  await ui.unmount()
})

test('what the button sets aside tells the language too', async ($, on) => {
  mock.clock(on, { now: NOW })

  const held = engine(on)

  await $.session.start(START)
  held.box = 'почини сначала тест'

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  await ui.press({ key: 'stash' })
  expect(held.store.get('samples')).toEqual(['почини сначала тест'])
  await ui.unmount()
})

test('a draft keeps twenty signs of its label in the narrowest row', () => {
  expect(draftLabel({ id: 'a', text: 'x'.repeat(50), at: 1, files: [] }, 12)).toBe(`${'x'.repeat(19)}…`)
})
