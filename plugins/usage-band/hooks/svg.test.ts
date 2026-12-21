import { expect, test } from 'claude-code/testing'

import { barsSvg, textWidth } from './svg'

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
      { label: '5h', percent: 8, left: '04:55', leftShare: 0.9, pace: { expected: 10, delta: -2 }, title: 'a' },
      { label: 'ctx', percent: 40, fillShare: 0.2, mark: 0.5, left: '', leftShare: null, pace: null },
    ],
    [{ text: '95%', icon: 'cache' }, { text: '2', icon: 'agents' }, { text: '1', icon: 'commands' }],
  )

  expect(layout(picture.source)).toEqual([
    'rect x=1 y=0 width=224 height=22',
    'text x=1 y=15.5',
    'rect x=25 y=4 width=200 height=14',
    'rect x=25 y=4 width=16 height=14',
    'path d=M41.5 0H48.5L45 4ZM41.5 22H48.5L45 18Z',
    'text x=32 y=14.5 textLength=15.5',
    'text x=125 y=14.5 textLength=32.7',
    'text x=218 y=14.5 textLength=28.6',
    'circle cx=236 cy=11',
    'text x=247 y=15.5',
    'rect x=275.8 y=4 width=200 height=14',
    'rect x=275.8 y=4 width=200 height=14',
    'line x1=375.8 y1=18 x2=389.8 y2=4',
    'line x1=379.8 y1=18 x2=393.8 y2=4',
    'line x1=383.8 y1=18 x2=397.8 y2=4',
    'line x1=387.8 y1=18 x2=401.8 y2=4',
    'line x1=391.8 y1=18 x2=405.8 y2=4',
    'line x1=395.8 y1=18 x2=409.8 y2=4',
    'line x1=399.8 y1=18 x2=413.8 y2=4',
    'line x1=403.8 y1=18 x2=417.8 y2=4',
    'line x1=407.8 y1=18 x2=421.8 y2=4',
    'line x1=411.8 y1=18 x2=425.8 y2=4',
    'line x1=415.8 y1=18 x2=429.8 y2=4',
    'line x1=419.8 y1=18 x2=433.8 y2=4',
    'line x1=423.8 y1=18 x2=437.8 y2=4',
    'line x1=427.8 y1=18 x2=441.8 y2=4',
    'line x1=431.8 y1=18 x2=445.8 y2=4',
    'line x1=435.8 y1=18 x2=449.8 y2=4',
    'line x1=439.8 y1=18 x2=453.8 y2=4',
    'line x1=443.8 y1=18 x2=457.8 y2=4',
    'line x1=447.8 y1=18 x2=461.8 y2=4',
    'line x1=451.8 y1=18 x2=465.8 y2=4',
    'line x1=455.8 y1=18 x2=469.8 y2=4',
    'line x1=459.8 y1=18 x2=473.8 y2=4',
    'line x1=463.8 y1=18 x2=477.8 y2=4',
    'line x1=467.8 y1=18 x2=481.8 y2=4',
    'line x1=471.8 y1=18 x2=485.8 y2=4',
    'line x1=475.8 y1=18 x2=489.8 y2=4',
    'line x1=479.8 y1=18 x2=493.8 y2=4',
    'line x1=483.8 y1=18 x2=497.8 y2=4',
    'line x1=487.8 y1=18 x2=501.8 y2=4',
    'rect x=275.8 y=4 width=100 height=14',
    'rect x=275.8 y=4 width=40 height=14',
    'path d=M372.3 0H379.3L375.8 4ZM372.3 22H379.3L375.8 18Z',
    'text x=282.8 y=14.5 textLength=21.8',
    'circle cx=486.8 cy=11',
    'ellipse cx=504.3 cy=5.5',
    'path d=M498.7 5.5v9c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1v-9',
    'path d=M498.7 10c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1',
    'text x=515.8 y=15.5 textLength=23.8',
    'circle cx=550.6 cy=11',
    'line x1=568.1 y1=3.6 x2=568.1 y2=6',
    'circle cx=568.1 cy=3',
    'rect x=562.3 y=6 width=11.6 height=10',
    'circle cx=566 cy=11',
    'circle cx=570.2 cy=11',
    'text x=579.6 y=15.5 textLength=6.9',
    'circle cx=597.5 cy=11',
    'rect x=609.2 y=5 width=11.6 height=11',
    'polyline points=611.9,8.6 614.1,10.6 611.9,12.6',
    'line x1=615.5 y1=12.8 x2=618.1 y2=12.8',
    'text x=626.5 y=15.5 textLength=6.9',
  ])
  // Nothing is cut at the right edge.
  expect(picture.width).toBe(635)
})

test('a mark at either end of the bar is none; an empty bar has no fill', () => {
  const bar = (mark: number, percent: number | null = 0) => layout(barsSvg([{ label: '', percent, mark, left: '', leftShare: null, pace: null }]).source)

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
    barsSvg([{ percent: 30, left: '', leftShare: null, pace: { expected: 50, delta: -20 }, ...meter }]).source

  // The pace mark at half the bar: a notch above it and one below, off the bar.
  expect(layout(bar({}))).toContain('path d=M97.5 0H104.5L101 4ZM97.5 22H104.5L101 18Z')
  // None at either end of the window, nor without a pace.
  expect(bar({ pace: { expected: 0, delta: 30 } }).includes('<path')).toBe(false)
  expect(bar({ pace: { expected: 100, delta: -70 } }).includes('<path')).toBe(false)
  expect(bar({ pace: null }).includes('<path')).toBe(false)

  // The forecast under the fill, as wide as its share, in the color it would reach.
  const ahead = (forecast: number) => bar({ forecast }).match(/<rect [^>]*fill-opacity="0.35"[^>]*>/g) ?? []
  expect(ahead(60)).toHaveLength(1)
  expect(ahead(60)[0]).toContain('width="120"')
  expect(ahead(60)[0]).toContain('fill="#22c55e"')
  expect(ahead(80)[0]).toContain('fill="#f59e0b"')
  expect(ahead(160)[0]).toContain('width="200"')
  expect(ahead(160)[0]).toContain('fill="#ef4444"')
  expect(ahead(160).length + ahead(60).length).toBe(2)
  expect(bar({}).includes('fill-opacity="0.35"')).toBe(false)
  // Drawn before the fill, which covers its start.
  const source = bar({ forecast: 60 })
  expect(source.indexOf('fill-opacity="0.35"')).toBeLessThan(source.indexOf('width="60"'))
})

test('a run-out time is red after a warning sign, inside the bar; the reset time is not', () => {
  const meter = { percent: 70, left: '00:52', leftShare: 0.9, pace: null }
  const runOut = barsSvg([{ ...meter, isRunOut: true }])
  const reset = barsSvg([meter])
  const time = (source: string) => /<text [^>]*>00:52<\/text>/.exec(source)?.[0] ?? ''

  expect(time(runOut.source)).toContain('fill="#ef4444"')
  expect(time(runOut.source)).toContain('text-anchor="end"')
  // The sign in a dark outline, before the time.
  expect(runOut.source.match(/<path /g)).toHaveLength(2)
  expect(runOut.source.indexOf('<path ')).toBeLessThan(runOut.source.indexOf('>00:52<'))
  expect(reset.source.includes('<path ')).toBe(false)
  expect(time(reset.source).includes('fill="#ef4444"')).toBe(false)
  // Inside the bar: the row keeps its width.
  expect(runOut.width).toBe(reset.width)
})
