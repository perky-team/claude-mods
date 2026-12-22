import { expect, test } from 'claude-code/testing'

import { barsSvg, textWidth, tooltip } from './svg'

// Where each mark of the picture stands. A change of the look changes the
// lines below: look at the picture itself, then write the new ones.
const layout = (source: string): string[] =>
  [...source.matchAll(/<(rect|text|line|circle|ellipse|polyline|path)\b([^>]*)>/g)].map(([, tag, attributes]) =>
    [tag, ...[...attributes!.matchAll(/ (x|y|x1|y1|x2|y2|cx|cy|width|height|textLength|points|d)="([^"]*)"/g)].map(([, name, value]) => `${name}=${value}`)]
      .join(' ')
      .replace(/\d+\.\d+/g, n => String(Math.round(Number(n) * 10) / 10)),
  )

test('each mark of the picture stands in its place', () => {
  const picture = barsSvg(
    [
      { label: '5h', percent: 8, left: '04:55', pace: { expected: 10, delta: -2 }, title: 'a' },
      { label: 'ctx', percent: 40, fillShare: 0.2, mark: 0.5, left: '', pace: null, width: 100 },
    ],
    [{ text: '95%', icon: 'cache' }, { text: '2', icon: 'agents' }, { text: '1', icon: 'commands' }],
  )

  expect(layout(picture.source)).toEqual([
    'rect x=1 y=0 width=204 height=22',
    'text x=1 y=15.5',
    'rect x=25 y=4 width=180 height=14',
    'rect x=25 y=4 width=14.4 height=14',
    'path d=M39.5 0H46.5L43 4ZM39.5 22H46.5L43 18Z',
    'text x=32 y=14.5 textLength=15.5',
    'text x=115 y=14.5 textLength=32.7',
    'text x=198 y=14.5 textLength=28.6',
    'circle cx=216 cy=11',
    'text x=227 y=15.5',
    'rect x=255.8 y=4 width=100 height=14',
    'rect x=255.8 y=4 width=100 height=14',
    'line x1=305.8 y1=18 x2=319.8 y2=4',
    'line x1=309.8 y1=18 x2=323.8 y2=4',
    'line x1=313.8 y1=18 x2=327.8 y2=4',
    'line x1=317.8 y1=18 x2=331.8 y2=4',
    'line x1=321.8 y1=18 x2=335.8 y2=4',
    'line x1=325.8 y1=18 x2=339.8 y2=4',
    'line x1=329.8 y1=18 x2=343.8 y2=4',
    'line x1=333.8 y1=18 x2=347.8 y2=4',
    'line x1=337.8 y1=18 x2=351.8 y2=4',
    'line x1=341.8 y1=18 x2=355.8 y2=4',
    'line x1=345.8 y1=18 x2=359.8 y2=4',
    'line x1=349.8 y1=18 x2=363.8 y2=4',
    'line x1=353.8 y1=18 x2=367.8 y2=4',
    'line x1=357.8 y1=18 x2=371.8 y2=4',
    'line x1=361.8 y1=18 x2=375.8 y2=4',
    'line x1=365.8 y1=18 x2=379.8 y2=4',
    'rect x=255.8 y=4 width=50 height=14',
    'rect x=255.8 y=4 width=20 height=14',
    'path d=M302.3 0H309.3L305.8 4ZM302.3 22H309.3L305.8 18Z',
    'text x=262.8 y=14.5 textLength=21.8',
    'circle cx=366.8 cy=11',
    'ellipse cx=384.3 cy=5.5',
    'path d=M378.7 5.5v9c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1v-9',
    'path d=M378.7 10c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1',
    'text x=395.8 y=15.5 textLength=23.8',
    'circle cx=430.6 cy=11',
    'line x1=448.1 y1=3.6 x2=448.1 y2=6',
    'circle cx=448.1 cy=3',
    'rect x=442.3 y=6 width=11.6 height=10',
    'circle cx=446 cy=11',
    'circle cx=450.2 cy=11',
    'text x=459.6 y=15.5 textLength=6.9',
    'circle cx=477.5 cy=11',
    'rect x=489.2 y=5 width=11.6 height=11',
    'polyline points=491.9,8.6 494.1,10.6 491.9,12.6',
    'line x1=495.5 y1=12.8 x2=498.1 y2=12.8',
    'text x=506.5 y=15.5 textLength=6.9',
  ])
  // Nothing is cut at the right edge.
  expect(picture.width).toBe(515)
})

test('a mark at either end of the bar is none; an empty bar has no fill', () => {
  const bar = (mark: number, percent: number | null = 0) => layout(barsSvg([{ label: '', percent, mark, left: '', pace: null }]).source)

  // The track, and the percent over it.
  expect(bar(0)).toHaveLength(2)
  expect(bar(1)).toHaveLength(2)
  expect(bar(0.5).length).toBeGreaterThan(2)
  expect(bar(1, null)).toHaveLength(1)
})

test('the width a run takes, by its signs', () => {
  expect(textWidth('09')).toBe(13.8)
  expect(textWidth('1:2 3')).toBe(27.9)
  expect(textWidth('5%')).toBe(16.9)
  expect(textWidth('▲+')).toBe(15.2)
})

test('a limit bar marks the even pace, and runs its fill on faintly to the forecast', () => {
  const bar = (meter: Partial<Parameters<typeof barsSvg>[0][number]>) =>
    barsSvg([{ percent: 30, left: '', pace: { expected: 50, delta: -20 }, ...meter }]).source

  // The pace mark at half the bar: a notch above it and one below, off the bar.
  expect(layout(bar({}))).toContain('path d=M87.5 0H94.5L91 4ZM87.5 22H94.5L91 18Z')
  // None at either end of the window, nor without a pace.
  expect(bar({ pace: { expected: 0, delta: 30 } }).includes('<path')).toBe(false)
  expect(bar({ pace: { expected: 100, delta: -70 } }).includes('<path')).toBe(false)
  expect(bar({ pace: null }).includes('<path')).toBe(false)

  // The forecast under the fill, as wide as its share, in the fill's color:
  // an even spend nears 100% by the reset, which is no alarm.
  const ahead = (forecast: number, pace = { expected: 50, delta: -20 }) =>
    bar({ forecast, pace }).match(/<rect [^>]*fill-opacity="0.35"[^>]*>/g) ?? []
  expect(ahead(60)).toHaveLength(1)
  expect(ahead(60)[0]).toContain('width="108"')
  expect(ahead(60)[0]).toContain('fill="#22c55e"')
  expect(ahead(98, { expected: 31, delta: -1 })[0]).toContain('fill="#22c55e"')
  expect(ahead(110, { expected: 27, delta: 3 })[0]).toContain('fill="#f59e0b"')
  expect(ahead(160)[0]).toContain('width="180"')
  expect(ahead(160, { expected: 18, delta: 12 })[0]).toContain('fill="#ef4444"')
  expect(ahead(160).length + ahead(60).length).toBe(2)
  expect(bar({}).includes('fill-opacity="0.35"')).toBe(false)
  // Drawn before the fill, which covers its start.
  const source = bar({ forecast: 60 })
  expect(source.indexOf('fill-opacity="0.35"')).toBeLessThan(source.indexOf('width="54"'))
})

test('a run-out time is red, inside the bar, with no sign; the reset time is not red', () => {
  const meter = { percent: 70, left: '00:52', pace: null }
  const runOut = barsSvg([{ ...meter, isRunOut: true }])
  const reset = barsSvg([meter])
  const time = (source: string) => /<text [^>]*>00:52<\/text>/.exec(source)?.[0] ?? ''

  expect(time(runOut.source)).toContain('fill="#ef4444"')
  expect(time(runOut.source)).toContain('text-anchor="end"')
  expect(runOut.source.includes('<path ')).toBe(false)
  expect(time(reset.source).includes('fill="#ef4444"')).toBe(false)
  // Inside the bar: the row keeps its width.
  expect(runOut.width).toBe(reset.width)
})

test('a list in a tooltip keeps a line for each fact where line breaks become spaces', () => {
  expect(tooltip('Working')).toBe('Working')
  expect(tooltip('a b')).toBe('a b')

  const facts = ['Недельный лимит', '• Сброс через 5д 13ч', '• При таком темпе: закончится через 2д 1ч, в 18:58 24.12, за 3д 12ч до сброса']
  const said = tooltip(facts.join('\n'))
  const lines = said.split(' ')

  // The only plain spaces are between the facts: the tooltip wraps there alone.
  expect(said.includes('\n')).toBe(false)
  expect(lines.map(line => line.replace('\u2800', '').replaceAll('\u00A0', ' ').trimEnd())).toEqual(facts)
  // The tooltip drops the blanks at its end: a sign that is no space holds them.
  expect(said.trimEnd()).toBe(said)
  expect(said.endsWith('\u00A0\u2800')).toBe(true)
  // Each is wider than half of the tooltip's 800 px, and none than the whole,
  // by the widths seen in Chrome on Linux: 8.3 px a sign, 3.8 px a space.
  for (const line of lines) {
    const blanks = line.split('\u00A0').length - 1
    const width = (line.length - blanks) * 8.3 + blanks * 3.8

    expect(width).toBeGreaterThan(550)
    expect(width).toBeLessThan(800)
  }

  // One too long for the tooltip is cut into lines, each as wide as the others,
  // so the next fact does not join what is left of it.
  const long = 'word '.repeat(40).trim()
  const cut = tooltip(`${long}\nb`).split(' ').map(line => line.replace('\u2800', '').replaceAll('\u00A0', ' ').trimEnd())
  expect(cut.length).toBeGreaterThan(2)
  expect(cut.slice(0, -1).join(' ')).toBe(long)
  expect(cut.at(-1)).toBe('b')
  // Signs of double width count so.
  expect(tooltip('周限额\nb').split(' ')[0]!.length).toBeLessThan(tooltip('abc\nb').split(' ')[0]!.length)
})
