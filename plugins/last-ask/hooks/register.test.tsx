import { expect, test } from 'claude-code/testing'

import { askText, byteLength, readBack, readLine, whenOf } from './logic'

const BAND = {
  plugin: 'last-ask',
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
  expect(askText('/home/andrey/a.txt what is it')).toBe('/home/andrey/a.txt what is it')
})

test('a transcript line: own, queued, sent by a button, or not own', () => {
  expect(readLine(said('привет', NOW))).toEqual({ ask: { text: 'привет', at: NOW } })
  expect(
    readLine(JSON.stringify({ type: 'attachment', timestamp: new Date(NOW).toISOString(), attachment: { type: 'queued_command', prompt: 'и ещё', origin: HUMAN } })),
  ).toEqual({ ask: { text: 'и ещё', at: NOW } })
  expect(readLine(said('статус', NOW, { origin: { kind: 'plugin', name: 'usage-band', asUser: true } }))).not.toBe(null)
  expect(readLine(said('alarm', NOW, { origin: { kind: 'plugin', name: 'task-watch' } }))).toBe(null)
  expect(readLine(said('done', NOW, { origin: { kind: 'task-notification' } }))).toBe(null)
  expect(readLine(said('x', NOW, { isSidechain: true }))).toBe(null)
  expect(readLine('{"origin": broken')).toBe(null)
})

test('a long file is read from its end, across parts cut inside a letter', async () => {
  const noise = JSON.stringify({ type: 'user', note: 'ы'.repeat(700_001) })
  const lines = [said('первое', 1), said('второе', 2), noise, said('третье', 3), noise, answered('old'), said('четвёртое', 4), noise, noise, answered('начало'), answered('итог'), noise]
  const { size, part } = partsOf(`${lines.join('\n')}\n`)
  const found = await readBack(size, part)

  expect(found.asks.map(ask => ask.text)).toEqual(['второе', 'третье', 'четвёртое'])
  expect(found.answer).toBe('итог')
  expect(byteLength('ы🖼')).toBe(6)
})

test('a line longer than any part is passed over', async () => {
  const { size, part } = partsOf([said('до', 1), JSON.stringify({ note: 'a'.repeat(9 * 1024 * 1024) }), answered('после')].join('\n'))

  expect(await readBack(size, part)).toEqual({ asks: [{ text: 'до', at: 1 }], answer: 'после' })
})

test('an answer to an earlier message is not the last one\'s', async () => {
  const { size, part } = partsOf([said('a', 1), answered('old'), said('b', 2)].join('\n'))

  expect((await readBack(size, part)).answer).toBe('')
})

test('the time today, the day before that', () => {
  expect(whenOf(new Date(2026, 11, 16, 9, 5).getTime(), NOW, 'ok')).toBe('09:05')
  expect(whenOf(new Date(2026, 11, 15, 14, 32).getTime(), NOW, 'ok привет')).toBe('15 дек, 14:32')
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
    expect((await ui.find({ type: 'Text', text: /Починил/ }))?.text).toBe('✳ Починил.')
    await ui.press({ key: 'toggle' } as never)
    await ui.unmount()
  }

  await $.prompt.submit({ text: 'новое', wait: false, origin: { kind: 'composer' } } as never)
  await $.prompt.submit({ text: 'not mine', wait: false, origin: { kind: 'task-notification' } } as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /новое/ }))?.text).toBe('15:00 · новое')
  await ui.unmount()
})
