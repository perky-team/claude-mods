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
    'rect x=1 y=0 width=120 height=22',
    'text x=1 y=15.5',
    'rect x=25 y=4 width=96 height=14',
    'rect x=25 y=4 width=14 height=14',
    'path d=M31.1 0H38.1L34.6 4ZM31.1 22H38.1L34.6 18Z',
    'text x=73 y=14.5 textLength=15.5',
    'rect x=129 y=2 width=49.7 height=18',
    'text x=153.9 y=15 textLength=35.7',
    'text x=186.7 y=15.5 textLength=31.2',
    'circle cx=228.9 cy=11',
    'text x=239.9 y=15.5',
    'rect x=268.7 y=4 width=96 height=14',
    'rect x=268.7 y=4 width=96 height=14',
    'line x1=316.7 y1=18 x2=330.7 y2=4',
    'line x1=320.7 y1=18 x2=334.7 y2=4',
    'line x1=324.7 y1=18 x2=338.7 y2=4',
    'line x1=328.7 y1=18 x2=342.7 y2=4',
    'line x1=332.7 y1=18 x2=346.7 y2=4',
    'line x1=336.7 y1=18 x2=350.7 y2=4',
    'line x1=340.7 y1=18 x2=354.7 y2=4',
    'line x1=344.7 y1=18 x2=358.7 y2=4',
    'line x1=348.7 y1=18 x2=362.7 y2=4',
    'line x1=352.7 y1=18 x2=366.7 y2=4',
    'line x1=356.7 y1=18 x2=370.7 y2=4',
    'line x1=360.7 y1=18 x2=374.7 y2=4',
    'line x1=364.7 y1=18 x2=378.7 y2=4',
    'line x1=368.7 y1=18 x2=382.7 y2=4',
    'line x1=372.7 y1=18 x2=386.7 y2=4',
    'line x1=376.7 y1=18 x2=390.7 y2=4',
    'rect x=268.7 y=4 width=48 height=14',
    'rect x=268.7 y=4 width=19.2 height=14',
    'line x1=316.7 y1=3 x2=316.7 y2=19',
    'text x=316.7 y=14.5 textLength=21.8',
    'circle cx=375.7 cy=11',
    'ellipse cx=393.2 cy=5.5',
    'path d=M387.6 5.5v9c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1v-9',
    'path d=M387.6 10c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1',
    'text x=404.7 y=15.5 textLength=23.8',
    'circle cx=439.5 cy=11',
    'line x1=457 y1=3.6 x2=457 y2=6',
    'circle cx=457 cy=3',
    'rect x=451.2 y=6 width=11.6 height=10',
    'circle cx=454.9 cy=11',
    'circle cx=459.1 cy=11',
    'text x=468.5 y=15.5 textLength=6.9',
    'circle cx=486.4 cy=11',
    'rect x=498.1 y=5 width=11.6 height=11',
    'polyline points=500.8,8.6 503,10.6 500.8,12.6',
    'line x1=504.4 y1=12.8 x2=507 y2=12.8',
    'text x=515.4 y=15.5 textLength=6.9',
  ])
  // Nothing is cut at the right edge.
  expect(picture.width).toBe(524)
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
  expect(layout(bar({}))).toContain('path d=M45.5 0H52.5L49 4ZM45.5 22H52.5L49 18Z')
  // None at either end of the window, nor without a pace.
  expect(bar({ pace: { expected: 0, delta: 30 } }).includes('<path')).toBe(false)
  expect(bar({ pace: { expected: 100, delta: -70 } }).includes('<path')).toBe(false)
  expect(bar({ pace: null }).includes('<path')).toBe(false)

  // The forecast under the fill, as wide as its share, in the color it would reach.
  const ahead = (forecast: number) => bar({ forecast }).match(/<rect [^>]*fill-opacity="0.35"[^>]*>/g) ?? []
  expect(ahead(60)).toHaveLength(1)
  expect(ahead(60)[0]).toContain('width="57.6"')
  expect(ahead(60)[0]).toContain('fill="#22c55e"')
  expect(ahead(80)[0]).toContain('fill="#f59e0b"')
  expect(ahead(160)[0]).toContain('width="96"')
  expect(ahead(160)[0]).toContain('fill="#ef4444"')
  expect(ahead(160).length + ahead(60).length).toBe(2)
  expect(bar({}).includes('fill-opacity="0.35"')).toBe(false)
  // Drawn before the fill, which covers its start.
  const source = bar({ forecast: 60 })
  expect(source.indexOf('fill-opacity="0.35"')).toBeLessThan(source.indexOf('width="28.8"'))
})

test('a run-out time is red after a warning sign; the reset time is not', () => {
  const meter = { percent: 70, left: '00:52', leftShare: 0.9, pace: null }
  const runOut = barsSvg([{ ...meter, isRunOut: true }])
  const reset = barsSvg([meter])

  expect(runOut.source).toContain('fill="#ef4444">00:52</text>')
  expect(runOut.source).toContain('<path ')
  expect(reset.source.includes('<path ')).toBe(false)
  expect(runOut.width).toBe(reset.width + 17)
})
