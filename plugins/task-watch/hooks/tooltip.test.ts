import { expect, test } from 'claude-code/testing'

import { listed, tooltip } from './tooltip'

// The lines of a drawn tooltip: it wraps at its plain spaces alone.
const linesOf = (said: string): string[] => said.split(' ').map(line => line.replace(/[\u2007\u2800]+$/, '').replaceAll('\u202F', '').replaceAll('\u2011', '-').replaceAll('\u2215', '/').replaceAll('\u00A0', ' '))

test('a list in a tooltip keeps a line for each fact where line breaks become spaces', () => {
  expect(listed('a', ['b', 'c'])).toBe('a\n• b\n• c')
  expect(tooltip('Working')).toBe('Working')
  expect(tooltip('a b')).toBe('a b')

  const facts = ['Недельный лимит', '• Сброс через 5д 13ч', '• При таком темпе: закончится через 2д 1ч, в 18:58 24.12, за 3д 12ч до сброса', 'b']
  const said = tooltip(facts.join('\n'))

  expect(said.includes('\n')).toBe(false)
  expect(linesOf(said)).toEqual(facts)
  // The tooltip drops the blanks at its end: a sign that is no space holds them.
  expect(said.trimEnd()).toBe(said)
  expect(said.endsWith('\u2007\u2800')).toBe(true)

  // Each is wider than half of the tooltip's 800 px, and none than the whole:
  // about 7.2 px a sign and 2.9 px a space were seen in Chrome on Linux.
  for (const line of said.split(' ')) {
    const blanks = line.split('\u00A0').length - 1
    const width = (line.length - blanks) * 7.2 + blanks * 2.9

    expect(width).toBeGreaterThan(500)
    expect(width).toBeLessThan(700)
  }
})

test('what is too long for a line of a tooltip is cut into lines, and a full tooltip fits its 2048 signs', () => {
  const long = 'word '.repeat(40).trim()
  const cut = linesOf(tooltip(`${long}\nb`))

  expect(cut.length).toBeGreaterThan(2)
  expect(cut.slice(0, -1).join(' ')).toBe(long)
  expect(cut.at(-1)).toBe('b')

  // One long word, as a path is.
  const word = `/${'x'.repeat(200)}`
  const parts = linesOf(tooltip(`${word}\nb`))

  expect(parts.length).toBeGreaterThan(2)
  expect(parts.slice(0, -1).join('')).toBe(word)
  // Signs of double width count so.
  const padOf = (text: string) => tooltip(`${text}\nb`).split(' ')[0]!.split('\u2007').length
  expect(padOf('周限额')).toBeLessThan(padOf('abc'))
  // A tab is a blank of the line, not a place to wrap.
  expect(linesOf(tooltip('a\tb\nc'))).toEqual(['a b', 'c'])
  expect(tooltip(Array.from({ length: 20 }, (_, i) => `• ${i}`).join('\n')).length).toBeLessThan(2048)
})

test('a line of a tooltip has no place to wrap inside it', () => {
  const lines = ['npm test -- --workers=4 /home/user/a-b.ts', '周限额 42%', 'a?b!c|d}e…f—g', '👌🏽 ок ⚠️x', '额x额']
  const said = tooltip(lines.join('\n'))

  expect(linesOf(said)).toEqual(lines)
  // Breaks come after a hyphen or a slash; between ideographs, and round an emoji.
  expect(said).not.toMatch(/[-/]/)
  expect(said).toContain('周\u202F限\u202F额\u00A042%')
  expect(said).toContain('a?\u202Fb!\u202Fc|\u202Fd}\u202Fe…\u202Ff\u202F—\u202Fg')
  expect(said).toContain('额\u202Fx\u202F额')
  // An emoji keeps its skin and its picture form.
  expect(said).toContain('👌🏽\u00A0ок\u00A0⚠️\u202Fx')
})
