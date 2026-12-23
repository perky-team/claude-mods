import { expect, mock, test } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'

import { barsSvg, lightTwin, textWidth } from './svg'
import { ACTIVITY_GLYPH, activityOf, contextFigures, barColor, barRuns, panelPercent, filledCells, formatPace, formatReset, toSnapshot, paceColor, windowElapsed, formatLeftDays, formatLeftHours, live, windowPace, limitFacts, formatSpan, cacheShare, cacheTitle, formatTokens, countActive, formatAgents, formatCommands, isTimer, endedTasks, fillColor, forecastOf, runsOutIn, usedOf, formatSpanHours, formatSpanDays, FIVE_HOURS_MS, WEEK_MS, cacheColor, readShared, withShared, ageLine } from './format'
import { listed } from './tooltip'
import { ENGLISH, ENGLISH_WORDS, wordsOf } from './words'
import { NAME_SYSTEM } from './speech'

const BAND = {
  plugin: 'usage-band',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const fiveHourReset = new Date(2026, 10, 22, 18, 40).toISOString()
const sevenDayReset = new Date(2026, 10, 25, 9, 0).toISOString()


// The small model as the mod asks it about language: a language named by the
// letters of the messages, and a translation that marks each text with its code.
const marked = (code: string, text: string): string => `[${code}] ${text}`

const speaks = (on: Parameters<typeof mock.clock>[0]) =>
  on('model.complete', (_, e) => {
    const system = String(e.system ?? '')
    const prompt = String(e.prompt ?? '')
    const answer = (text: string) => ({ value: { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }) as never

    if (system === NAME_SYSTEM) {
      const cyrillic = prompt.match(/\p{Script=Cyrillic}/gu)?.length ?? 0
      const latin = prompt.match(/\p{Script=Latin}/gu)?.length ?? 0

      return answer(JSON.stringify(cyrillic * 4 < latin ? { code: 'en', name: 'English' } : { code: 'ru', name: 'Russian' }))
    }

    const texts = JSON.parse(prompt) as Record<string, string>

    return answer(JSON.stringify(Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, marked('ru', text)]))))
  })

// The words Russian gets from that translation.
const russian = wordsOf(Object.fromEntries(Object.entries(ENGLISH).map(([key, text]) => [key, marked('ru', text)])))

// A picture with its tooltips read back, a line for each line of the list: the
// drawn ones hold unbreakable spaces and a blank run in place of a line break.
const readable = (source: unknown): string =>
  String(source).replace(/<title>([^<]*)<\/title>/g, (whole, said: string) =>
    said.includes('\u2007') ? `<title>${said.replace(/\u2007* /g, '\n').replace(/\u2007*\u2800?$/, '').replaceAll('\u202F', '').replaceAll('\u2011', '-').replaceAll('\u2215', '/').replaceAll('\u00A0', ' ')}</title>` : whole,
  )

test('a reset is written as local hours:minutes day.month', async () => {
  expect(formatReset(fiveHourReset)).toBe('18:40 22.11')
  expect(formatReset(null)).toBe('')
  expect(formatReset('not a date')).toBe('')
})

test('the bar fills and colors by the percent', async () => {
  expect(filledCells(null)).toBe(0)
  expect(filledCells(0)).toBe(0)
  expect(filledCells(2)).toBe(1)
  expect(filledCells(42)).toBe(8)
  expect(filledCells(100)).toBe(20)
  expect(filledCells(42, 12)).toBe(5)
  expect(filledCells(140)).toBe(20)
  expect(barColor(42)).toBe('success')
  expect(barColor(70)).toBe('warning')
  expect(barColor(90)).toBe('error')
})

test('the percent is written at the start of the bar, and the bar keeps its 20 cells', async () => {
  const cells = (percent: number | null) => barRuns(percent).map(run => run.text).join('')

  expect(cells(42)).toBe('42%█████░░░░░░░░░░░░')
  expect(cells(5)).toBe('5%' + '░'.repeat(18))
  expect(cells(100)).toBe('100%' + '█'.repeat(16))
  expect(cells(0)).toBe('0%' + '░'.repeat(18))
  expect(cells(null)).toBe('░'.repeat(20))
  for (const percent of [null, 0, 3, 42, 99.6, 100, 140]) {
    expect(cells(percent).length).toBe(20)
    expect(barRuns(percent, undefined, undefined, { cells: 12 }).map(run => run.text).join('').length).toBe(12)
  }
  // Over the fill and over the track the figure is a run of its own.
  expect(barRuns(42)).toEqual([
    { text: '42%', filled: true, label: true },
    { text: '█████', filled: true, label: false },
    { text: '░'.repeat(12), filled: false, label: false },
  ])
  expect(barRuns(1)).toEqual([
    { text: '1', filled: true, label: true },
    { text: '%', filled: false, label: true },
    { text: '░'.repeat(18), filled: false, label: false },
  ])
})

test('a whole percent from the engine reads one up, as the app\'s usage panel shows it', async () => {
  // Seen side by side: the engine 43, 96, 49, 97 where the panel showed 44, 97, 50, 98.
  expect([43, 96, 49, 97].map(panelPercent)).toEqual([44, 97, 50, 98])
  expect(panelPercent(0)).toBe(0)
  expect(panelPercent(100)).toBe(100)
  // A figure with a fraction is kept: nothing was dropped from it.
  expect(panelPercent(31.4)).toBe(31.4)
})

test('the weekly pace is the use against an even seven-day plan', async () => {
  const reset = Date.parse(sevenDayReset)
  const day = 24 * 60 * 60 * 1000
  const limit = (percentUsed: number) => ({ percentUsed, resetsAt: sevenDayReset })

  // Three and a half days in, an even plan has used 50%.
  const ahead = windowPace(limit(64), WEEK_MS, reset - 3.5 * day)
  expect(ahead?.expected).toBe(50)
  expect(formatPace(ahead!)).toBe('▲ +14%')
  expect(paceColor(ahead!)).toBe('error')

  const behind = windowPace(limit(42), WEEK_MS, reset - 3.5 * day)
  expect(formatPace(behind!)).toBe('▼ −8%')
  expect(paceColor(behind!)).toBe('success')

  expect(formatPace(windowPace(limit(50), WEEK_MS, reset - 3.5 * day)!)).toBe('= 0%')
  expect(paceColor(windowPace(limit(55), WEEK_MS, reset - 3.5 * day)!)).toBe('warning')
  // A window whose reset has passed is the old one: nothing is said of it.
  expect(live(limit(80), reset + day)).toBe(null)
  expect(live(limit(80), reset)).toBe(null)
  expect(live(limit(80), reset - day)?.percentUsed).toBe(80)
  expect(live({ percentUsed: 5, resetsAt: null }, reset)?.percentUsed).toBe(5)
  expect(windowPace(live(limit(80), reset + day), WEEK_MS, reset + day)).toBe(null)
  expect(windowPace(null, WEEK_MS, reset)).toBe(null)
  expect(windowPace({ percentUsed: 5, resetsAt: null }, WEEK_MS, reset)).toBe(null)
})

test('the band draws three meters and the pace, on both surfaces', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(Date.parse(sevenDayReset) - 3.5 * 24 * 60 * 60 * 1000)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.measure({
    context: { window: 200000, tokens: 84000, percent: 42 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 31.4, resetsAt: fiveHourReset },
      { kind: 'seven_day', percentUsed: 87, resetsAt: sevenDayReset },
      { kind: 'spend_limit', percentUsed: 99 },
    ],
    changed: ['context', 'rateLimits'],
  })

  // The terminal has no Svg: one line of glyphs.
  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  // The clock stands 3 days 12 hours before the weekly reset, and 21 h 40 min
  // before the five-hour one.
  expect((await terminal.find({ type: 'Text', text: /▲/ }))?.text).toBe(
    '42%██░░░░░░░  ·  31%███▲ +31%░░░21:40  ·  88%██▲ +38%██0:12:00  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0',
  )
  await terminal.unmount()

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const picture = await desktop.find({ type: 'Svg' })
  expect(picture).toBeTruthy()
  expect(await desktop.find({ type: 'Text', text: /▲/ })).toBeFalsy()
  await desktop.unmount()
})

test('a limit tells its facts as a list: the use, the pace, the forecast, a rate that lasts, the reset', async () => {
  const reset = Date.parse(fiveHourReset)
  // Two hours of the five gone.
  const now = reset - 3 * 60 * 60 * 1000
  const facts = (percentUsed: number, at = now) => limitFacts({ percentUsed, resetsAt: fiveHourReset }, FIVE_HOURS_MS, at)

  expect(facts(60)).toEqual([
    'Used: 60%, 40% left',
    'Pace: 20% ahead of an even spend (40% by now)',
    'At this rate: runs out in 1h 20m, at 17:00 22.11, 1h 40m before the reset',
    'To last until the reset: at most 13% an hour; so far 30% an hour',
    'Resets in 3h 00m, at 18:40 22.11',
  ])
  expect(facts(30)).toEqual([
    'Used: 30%, 70% left',
    'Pace: 10% under an even spend (40% by now)',
    'At this rate: lasts, about 75% used by the reset',
    'To last until the reset: at most 23% an hour; so far 15% an hour',
    'Resets in 3h 00m, at 18:40 22.11',
  ])
  expect(facts(40)[1]).toBe('Pace: on an even spend (40% by now)')
  // Used up: no rate, only when it is back.
  expect(facts(100)).toEqual([
    'Used: 100%, 0% left',
    'Pace: 60% ahead of an even spend (40% by now)',
    'Used up: nothing left until the reset',
    'Resets in 3h 00m, at 18:40 22.11',
  ])
  // Near the reset any rate lasts: no advice.
  expect(facts(30, reset - 10 * 60 * 1000).some(fact => fact.startsWith('To last'))).toBe(false)

  // A hair too fast: the two rates do not read the same.
  expect(facts(63.5, reset - 113 * 60 * 1000)[3]).toBe('To last until the reset: at most 19% an hour; so far 20% an hour')

  // The week goes by the day: two days gone.
  const week = limitFacts({ percentUsed: 14, resetsAt: sevenDayReset }, WEEK_MS, Date.parse(sevenDayReset) - 5 * 24 * 60 * 60 * 1000)
  expect(week[3]).toBe('To last until the reset: at most 17% a day; so far 7% a day')
  expect(week[4]).toBe(`Resets in 5d, at ${formatReset(sevenDayReset)}`)

  // No reset known: the use alone. No reading: nothing.
  expect(limitFacts({ percentUsed: 30, resetsAt: null }, FIVE_HOURS_MS, now)).toEqual(['Used: 30%, 70% left'])
  expect(limitFacts(null, FIVE_HOURS_MS, now)).toEqual([])
  expect(listed('Name', [])).toBe('Name')
  expect(listed('Name', ['a', 'b'])).toBe('Name\n• a\n• b')
  expect(formatSpan(5 * 24 * 60 * 60 * 1000 + 19 * 60 * 60 * 1000 + 3 * 60 * 1000)).toBe('5d 19h')
  expect(formatSpan(45 * 60 * 1000)).toBe('45m')

  // One title over the whole bar, the figures inside it too.
  const picture = barsSvg([{ percent: 60, left: '03:00', pace: { expected: 40, delta: 20 }, title: 'Bar' }])
  expect(picture.source.match(/<title>/g)).toHaveLength(1)
  expect(picture.source).toMatch(/<g><title>Bar<\/title>.*>▲ \+20%<\/text>.*>03:00<\/text><\/g>/)
})

test('the forecast is where the use stands at the reset, at the rate so far', async () => {
  // Too early in the window, or nothing used: no forecast.
  expect(forecastOf(null)).toBe(null)
  expect(forecastOf({ expected: 9.9, delta: 20 })).toBe(null)
  expect(forecastOf({ expected: 40, delta: -40 })).toBe(null)
  expect(forecastOf({ expected: 10, delta: 5 })).toBe(150)
  expect(forecastOf({ expected: 50, delta: -20 })).toBe(60)

  const reset = Date.parse(fiveHourReset)
  // Two hours of the five gone.
  const now = reset - 3 * 60 * 60 * 1000
  const at = (percentUsed: number) => ({ percentUsed, resetsAt: fiveHourReset })

  // 60% in two hours runs out in 1h 20m, before the reset in three.
  expect(runsOutIn(at(60), FIVE_HOURS_MS, now)).toBe(80 * 60 * 1000)
  expect(runsOutIn(at(40), FIVE_HOURS_MS, now)).toBe(null)
  expect(runsOutIn(at(30), FIVE_HOURS_MS, now)).toBe(null)
  expect(runsOutIn(at(100), FIVE_HOURS_MS, now)).toBe(null)
  expect(runsOutIn(at(60), FIVE_HOURS_MS, reset - FIVE_HOURS_MS + 60 * 1000)).toBe(null)

  expect(formatSpanHours(52 * 60 * 1000)).toBe('00:52')
  expect(formatSpanHours(80 * 60 * 1000 + 1)).toBe('01:21')
  expect(formatSpanDays((26 * 60 + 10) * 60 * 1000)).toBe('1:02:10')
})

test('a limit that runs out before the reset shows the run-out time, its tooltip says so', async ($, on) => {
  const clock = mock.clock(on)
  // Two hours of the five gone, 60% used (the engine's 59 reads one up).
  await clock.set(Date.parse(fiveHourReset) - 3 * 60 * 60 * 1000)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.measure({
    context: { window: 200000, tokens: 84000, percent: 42 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 59, resetsAt: fiveHourReset }],
    changed: ['context', 'rateLimits'],
  })

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const source = readable((await desktop.findAll({ type: 'Svg' })).at(-1)?.props.source)
  await desktop.unmount()

  // The engine's 59 is anything from 59 to 60: reckoned from 59.5.
  expect(source).toContain('>01:22</text>')
  expect(source.includes('>03:00</text>')).toBe(false)
  expect(source).toContain(
    '<title>5-hour limit\n' +
      '• Used: 60%, 40% left\n' +
      '• Pace: 20% ahead of an even spend (40% by now)\n' +
      '• At this rate: runs out in 1h 22m, at 17:01 22.11, 1h 38m before the reset\n' +
      '• To last until the reset: at most 13% an hour; so far 30% an hour\n' +
      '• Resets in 3h 00m, at 18:40 22.11</title>',
  )
  // The forecast runs to the end of the bar, red like the fill of a fast pace.
  expect(source).toMatch(/<rect [^>]*width="180"[^>]*fill="#ef4444"[^>]*fill-opacity="0.35"/)

  // The terminal writes it red, not in the colors of the reset.
  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const time = (await terminal.findAll({ type: 'Text' })).find(t => t.text === '01:22')
  await terminal.unmount()
  expect(time?.props.color).toBe('error')

  // A phone says when it runs out once.
  const phone = await $.ui.mount({ ...BAND, surface: 'mobile' })
  await phone.press({ key: 'explain' })
  const said = (await phone.findAll({ type: 'Text' })).filter(t => /At this rate: runs out/.test(t.text))
  await phone.unmount()
  expect(said).toHaveLength(1)
})

test('the pace goes by the middle of the point the panel shows, and runs out only where the badge reads ahead', () => {
  const reset = Date.parse(fiveHourReset)
  const at = (minutes: number) => reset - FIVE_HOURS_MS + minutes * 60 * 1000
  const read = (percentUsed: number) => toSnapshot({ context: {}, rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: fiveHourReset }] }, 0).fiveHour!

  // The engine's whole 50 is 50 to 51: shown as the panel's 51, reckoned from 50.5.
  expect(read(50)).toEqual({ percentUsed: 51, resetsAt: fiveHourReset, estimate: 50.5 })
  expect(usedOf(read(50))).toBe(50.5)
  // A figure with a fraction, 0 and 100 are as they come.
  expect(read(50.3)).toEqual({ percentUsed: 50.3, resetsAt: fiveHourReset })
  expect(usedOf(read(0))).toBe(0)
  expect(usedOf(read(100))).toBe(100)

  // The engine's 50 a minute past half way (the plan at 50.3%): taken from
  // the top of the point it would be 0.7 ahead and run out; from its middle
  // it is even, and lasts.
  const even = read(50)
  const half = at(150)
  expect(formatPace(windowPace(even, FIVE_HOURS_MS, at(151))!)).toBe('= 0%')
  expect(runsOutIn(even, FIVE_HOURS_MS, at(151))).toBe(null)
  expect(runsOutIn({ percentUsed: 51, resetsAt: fiveHourReset }, FIVE_HOURS_MS, at(151))).not.toBe(null)
  // A hair ahead, still "= 0%" on the badge: it lasts, as the badge says.
  const hair = { percentUsed: 50.4, resetsAt: fiveHourReset }
  expect(formatPace(windowPace(hair, FIVE_HOURS_MS, half)!)).toBe('= 0%')
  expect(forecastOf(windowPace(hair, FIVE_HOURS_MS, half))).toBeGreaterThan(100)
  expect(runsOutIn(hair, FIVE_HOURS_MS, half)).toBe(null)
  expect(limitFacts(hair, FIVE_HOURS_MS, half)[2]).toBe('At this rate: lasts, about 100% used by the reset')
  // A point ahead on the badge runs out.
  expect(runsOutIn({ percentUsed: 51, resetsAt: fiveHourReset }, FIVE_HOURS_MS, half)).not.toBe(null)

  // The engine's 99 is not used up: there is room until 100.
  expect(limitFacts(read(99), FIVE_HOURS_MS, at(290)).join()).not.toContain('Used up')
  expect(limitFacts(read(100), FIVE_HOURS_MS, at(290)).join()).toContain('Used up')
})

test('early in a window the list says it is too early for a forecast, and what rate would last', () => {
  const reset = Date.parse(fiveHourReset)
  // Twenty minutes in, 8% used: too early for a forecast, so no run-out either.
  const now = reset - FIVE_HOURS_MS + 20 * 60 * 1000
  const limit = { percentUsed: 8, resetsAt: fiveHourReset }

  expect(forecastOf(windowPace(limit, FIVE_HOURS_MS, now))).toBe(null)
  expect(limitFacts(limit, FIVE_HOURS_MS, now)).toEqual([
    'Used: 8%, 92% left',
    'Pace: 1% ahead of an even spend (7% by now)',
    'At this rate: too early in the window to tell',
    'To last until the reset: at most 19% an hour',
    'Resets in 4h 40m, at 18:40 22.11',
  ])
})

test('a span reads the same whole minutes in the bar and in its tooltip', () => {
  const span = (148 * 60 + 24) * 1000

  expect(formatSpanHours(span)).toBe('02:29')
  expect(formatSpan(span)).toBe('2h 29m')

  // The run-out and the time before the reset add up to the time to the reset.
  const reset = Date.parse(fiveHourReset)
  const now = reset - 3 * 60 * 60 * 1000 + 17 * 1000
  const limit = { percentUsed: 59.5, resetsAt: fiveHourReset }
  const title = limitFacts(limit, FIVE_HOURS_MS, now)[2]!
  const [run, before] = [...title.matchAll(/(\d+)h (\d+)m/g)].map(m => Number(m[1]) * 60 + Number(m[2]))
  expect(run! + before!).toBe(Math.ceil((reset - now) / 60000))
  expect(formatSpanHours(runsOutIn(limit, FIVE_HOURS_MS, now)!)).toBe(`${String(Math.floor(run! / 60)).padStart(2, '0')}:${String(run! % 60).padStart(2, '0')}`)
})

test('an even spend nears 100% by the reset: its forecast is green like the fill, not an alarm', async ($, on) => {
  const clock = mock.clock(on)
  // Two hours of the five gone, 39% used (the engine's 38 reads one up): a
  // pace of -1%, about 98% by the reset.
  await clock.set(Date.parse(fiveHourReset) - 3 * 60 * 60 * 1000)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.measure({
    context: { window: 200000, tokens: 84000, percent: 42 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 38, resetsAt: fiveHourReset }],
    changed: ['context', 'rateLimits'],
  })

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const source = readable((await desktop.findAll({ type: 'Svg' })).at(-1)?.props.source)
  await desktop.unmount()
  expect(source).toMatch(/<rect [^>]*fill="#22c55e"[^>]*fill-opacity="0.35"/)
  expect(source.includes('fill="#ef4444" fill-opacity="0.35"')).toBe(false)

  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const ahead = (await terminal.findAll({ type: 'Text' })).filter(t => /^▒+$/.test(t.text))
  await terminal.unmount()
  expect(ahead.length).toBeGreaterThan(0)
  expect(ahead.every(t => t.props.color === 'success')).toBe(true)
})

test('a limit fill is colored by its pace, the context by its figure', async () => {
  expect(fillColor(17, { expected: 5, delta: 12 })).toBe('error')
  expect(fillColor(17, { expected: 12, delta: 5 })).toBe('warning')
  expect(fillColor(95, { expected: 96, delta: -1 })).toBe('success')
  expect(fillColor(95, null)).toBe('error')
  expect(fillColor(30, null)).toBe('success')

  const fill = (pace: { expected: number; delta: number } | null) =>
    barsSvg([{ percent: 30, left: '', pace }]).source.match(/<rect [^>]*width="54"[^>]*>/)?.[0]
  expect(fill({ expected: 18, delta: 12 })).toContain('fill="#ef4444"')
  expect(fill({ expected: 25, delta: 5 })).toContain('fill="#f59e0b"')
  expect(fill(null)).toContain('fill="#22c55e"')
})

test('the terminal bar notches its marks and shades the forecast', async () => {
  const cells = (...args: Parameters<typeof barRuns>) => barRuns(...args).map(run => run.text).join('')
  const kinds = (...args: Parameters<typeof barRuns>) => barRuns(...args).map(run => [run.text, run.notch ?? false, run.ahead ?? false])

  // The pace mark at 70%: its cell is a notch; none in the figure, nor at either end.
  expect(cells(20, undefined, undefined, { pace: 0.7 })).toBe('20%█' + '░'.repeat(10) + '│' + '░'.repeat(5))
  expect(cells(20, undefined, undefined, { pace: 0.1 })).toBe('20%█' + '░'.repeat(16))
  expect(cells(20, undefined, undefined, { pace: 0 })).toBe('20%█' + '░'.repeat(16))
  expect(cells(20, undefined, undefined, { pace: 1 })).toBe('20%█' + '░'.repeat(16))
  // The forecast shades the cells past the fill, up to its share; a notch stays on top.
  expect(cells(20, undefined, undefined, { forecast: 0.9 })).toBe('20%█' + '▒'.repeat(14) + '░░')
  expect(kinds(20, undefined, undefined, { pace: 0.7, forecast: 1.5 })).toEqual([
    ['20%', false, false], ['█', false, false], ['▒'.repeat(10), false, true], ['│', true, false], ['▒'.repeat(5), false, true],
  ])
  // The auto-compact mark: a notch, then the dots.
  expect(cells(90, 0.36, 0.8)).toBe('90%████░░░░░░░░░│···')
  expect(cells(90, 0.36, 0.8, { cells: 12 })).toBe('90%█░░░░░│··')

  // The pace in the middle of the room the percent and the time leave, the
  // time at the end; each a run of its own, over the fill or the track.
  expect(cells(31, undefined, undefined, { tags: { pace: '▲ +31%', left: '21:40' } })).toBe('31%███▲ +31%░░░21:40')
  expect(barRuns(31, undefined, undefined, { tags: { pace: '▲ +31%', left: '21:40' } }).map(run => [run.text, run.tag ?? null, run.filled])).toEqual([
    ['31%', null, true], ['███', null, true], ['▲ +31%', 'pace', false], ['░░░', null, false], ['21:40', 'left', false],
  ])
  expect(cells(88, undefined, undefined, { tags: { pace: '▲ +38%', left: '⚠ 0:11:28' } })).toBe('88%█▲ +38%█⚠ 0:11:28')
  // A pace with no room clear of the others is left out.
  expect(cells(88, undefined, undefined, { tags: { pace: '▲ +38888%', left: '⚠ 0:11:28' } })).toBe('88%████████⚠ 0:11:28')
})

test('the time passed is the share of the window behind the clock', async () => {
  const reset = Date.parse(fiveHourReset)
  const limit = { percentUsed: 10, resetsAt: fiveHourReset }

  expect(windowElapsed(limit, FIVE_HOURS_MS, reset - FIVE_HOURS_MS)).toBe(0)
  expect(windowElapsed(limit, FIVE_HOURS_MS, reset - FIVE_HOURS_MS / 4)).toBe(75)
  expect(windowElapsed(limit, FIVE_HOURS_MS, reset + 1000)).toBe(100)
  expect(windowElapsed(limit, FIVE_HOURS_MS, reset - 2 * FIVE_HOURS_MS)).toBe(0)
  expect(windowElapsed(null, FIVE_HOURS_MS, reset)).toBe(null)
  expect(windowElapsed({ percentUsed: 10, resetsAt: null }, FIVE_HOURS_MS, reset)).toBe(null)
})

test('the time left is written 04:55 and 6:12:41', async () => {
  const reset = Date.parse(sevenDayReset)
  const limit = { percentUsed: 10, resetsAt: sevenDayReset }
  const minute = 60 * 1000
  const hour = 60 * minute

  expect(formatLeftHours(limit, reset - (4 * hour + 55 * minute))).toBe('04:55')
  expect(formatLeftHours(limit, reset - 20 * 1000)).toBe('00:01')
  expect(formatLeftHours(limit, reset + hour)).toBe('00:00')
  expect(formatLeftDays(limit, reset - (6 * 24 * hour + 12 * hour + 41 * minute))).toBe('6:12:41')
  expect(formatLeftDays(limit, reset - 5 * minute)).toBe('0:00:05')
  expect(formatLeftDays(limit, reset + hour)).toBe('0:00:00')
  expect(formatLeftHours(null, reset)).toBe('')
  expect(formatLeftDays({ percentUsed: 10, resetsAt: null }, reset)).toBe('')
})

test('the five-hour pace is the use against an even five-hour plan', async () => {
  const reset = Date.parse(fiveHourReset)
  const limit = { percentUsed: 71, resetsAt: fiveHourReset }

  // Half the window gone: the plan stands at 50%.
  const pace = windowPace(limit, FIVE_HOURS_MS, reset - FIVE_HOURS_MS / 2)
  expect(pace?.expected).toBe(50)
  expect(formatPace(pace!)).toBe('▲ +21%')
  expect(windowPace(null, FIVE_HOURS_MS, reset)).toBe(null)
})

test('the picture writes the percent, the pace and the time left inside each bar', async () => {
  const picture = barsSvg(
    [
      { percent: 42, left: '', pace: null },
      { percent: 31.4, left: '04:55', pace: { expected: 40, delta: -8.6 } },
      { percent: 87, left: '6:12:41', pace: { expected: 50, delta: 37 } },
    ],
  )
  const count = (part: string) => picture.source.split(part).length - 1
  const text = (figure: string) => new RegExp(`<text [^>]*>${figure.replace(/[+]/g, '\\+')}</text>`).exec(picture.source)?.[0] ?? ''
  const at = (figure: string) => Number(/ x="([\d.]+)"/.exec(text(figure))?.[1])

  expect(picture.source.startsWith('<svg ')).toBe(true)
  expect(picture.source.endsWith('</svg>')).toBe(true)
  expect(picture.source.includes('NaN')).toBe(false)
  expect(picture.source.includes('undefined')).toBe(false)
  // Three level tracks and three fills, nothing else drawn as a bar.
  expect(count('height="14"')).toBe(6)
  // Each percent, two paces and two times left, all inside the bars, each in
  // a dark outline over whatever is under it.
  expect(count('<text')).toBe(7)
  expect(count('stroke="#111827" stroke-width="3"')).toBe(7)
  expect(count('<clipPath')).toBe(0)
  expect(/fill="#f4f4f5" stroke="#111827" stroke-width="3"[^>]*paint-order="stroke">42%</.test(picture.source)).toBe(true)
  expect(picture.source.includes('fill="#22c55e"/>')).toBe(true)
  // A dot between one meter and the next, and nothing after a bar.
  expect(count('<circle')).toBe(2)
  const bars = [...picture.source.matchAll(/<rect [^>]*?x="([\d.]+)" y="4" width="180"/g)].map(m => Number(m[1]))
  const dots = [...picture.source.matchAll(/<circle [^>]*?cx="([\d.]+)"/g)].map(m => Number(m[1]))
  expect(bars.length).toBe(3)
  expect(dots.map((dot, i) => Math.round((dot - (bars[i]! + 180)) * 10) / 10)).toEqual([11, 11])
  expect(dots.map((dot, i) => Math.round((bars[i + 1]! - dot) * 10) / 10)).toEqual([11, 11])
  expect(Math.round(picture.width - (bars[2]! + 180))).toBe(1)
  // The percent at the start of its bar, the pace in the middle, the time at the end.
  expect(text('42%')).toContain('text-anchor="start"')
  expect(at('42%')).toBe(bars[0]! + 7)
  expect(text('▼ −9%')).toContain('text-anchor="middle"')
  expect(at('▼ −9%')).toBe(bars[1]! + 90)
  expect(text('04:55')).toContain('text-anchor="end"')
  expect(at('04:55')).toBe(bars[1]! + 173)
  expect(at('▲ +37%')).toBe(bars[2]! + 90)
  // The pace and the time are light, as the percent: the fill has the color.
  expect(text('▼ −9%')).toContain('fill="#f4f4f5"')
  expect(text('04:55')).toContain('fill="#f4f4f5"')
  expect(text('6:12:41')).toContain('fill="#f4f4f5"')

  const empty = barsSvg([{ percent: null, left: '', pace: null }])
  expect(empty.source.includes('NaN')).toBe(false)
  expect(empty.source.includes('<text')).toBe(false)
  expect(empty.source.includes('<clipPath')).toBe(false)
  expect(empty.source.includes('<circle')).toBe(false)
})

test('figures the engine does not have yet show as a dash', async ($, on) => {
  mock.clock(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.measure({
    context: { window: 200000 },
    rateLimits: [],
    changed: ['context'],
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /░/ }))?.text).toBe('░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')
  await ui.unmount()
})

test('the time left moves by itself, on the 30-second timer', async ($, on) => {
  const clock = mock.clock(on)
  const hour = 60 * 60 * 1000
  await clock.set(Date.parse(fiveHourReset) - 2 * hour)

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200000, percent: 42 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset }],
    },
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /02:00/ }))?.text).toBe('42%██░░░░░░░  ·  32%███▼ −28%│░░02:00  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')

  await clock.advance(60 * 1000)
  expect((await ui.find({ type: 'Text', text: /01:59/ }))?.text).toBe('42%██░░░░░░░  ·  32%███▼ −29%│░░01:59  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')
  await ui.unmount()
})

test('a window whose reset has passed draws empty, with no time and no pace', async ($, on) => {
  const clock = mock.clock(on)
  // Past the five-hour reset, three days before the weekly one.
  await clock.set(Date.parse(sevenDayReset) - 60 * 60 * 1000)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 71, resetsAt: fiveHourReset },
      { kind: 'seven_day', percentUsed: 87, resetsAt: sevenDayReset },
    ],
    changed: ['context', 'rateLimits'],
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /·/ }))?.text).toBe(
    '42%██░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  88%██▼ −12%██0:01:00  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0',
  )

  await ui.unmount()

  // No session started here, so no 30-second timer runs: a new drawing reads the clock.
  await clock.advance(2 * 60 * 60 * 1000)
  const later = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await later.find({ type: 'Text', text: /·/ }))?.text).toBe('42%██░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')
  await later.unmount()
})

test('agents still at work are counted at the end of the line', async ($, on) => {
  expect(countActive([{ status: 'running' }, { status: 'pending' }, { status: 'waiting' }])).toBe(3)
  expect(countActive([{ status: 'completed' }, { status: 'failed' }, { status: 'killed' }, { status: 'idle' }])).toBe(0)
  expect(formatAgents(0)).toBe('◉ 0')
  expect(formatAgents(2)).toBe('◉ 2')

  const clock = mock.clock(on)
  await clock.set(Date.parse(fiveHourReset) - 60 * 60 * 1000)

  let list = [
    { id: 'a1', description: 'search', type: 'Explore', status: 'running' },
    { id: 'a2', description: 'tests', type: 'general-purpose', status: 'running' },
    { id: 'a3', description: 'old', type: 'Explore', status: 'completed' },
  ]

  // Only the status is read; the rest of an agent's row is left out here.
  on('agent.list', () => ({ value: list as unknown as AgentInfo[] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200000, percent: 42 }, rateLimits: [] },
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /█/ }))?.text).toBe('42%██░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 2  ·  ▣ 0')

  // Both finish: the 30-second timer counts again and the note reads zero.
  list = list.map(agent => ({ ...agent, status: 'completed' }))
  await clock.advance(60 * 1000)
  expect((await ui.find({ type: 'Text', text: /█/ }))?.text).toBe('42%██░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')
  await ui.unmount()

  // The picture draws the agent mark itself and writes only the number.
  const picture = barsSvg(
    [{ percent: 1, left: '', pace: null }],
    [{ text: '2', color: '#60a5fa', icon: 'agents' }],
  )
  expect(picture.source.includes('fill="#60a5fa">2<')).toBe(true)
  expect(picture.source.includes('x="203.7" y="6" width="11.6" height="10" rx="3" fill="none" stroke="#60a5fa"')).toBe(true)
  expect(picture.source.includes('◉')).toBe(false)
})

test('each part of the picture tells its figure to a resting pointer', async () => {
  const picture = barsSvg(
    [
      { percent: 42, left: '', pace: null, title: 'Context 42%' },
      { percent: 71, left: '04:55', pace: null, title: '5-hour limit 71% <&>' },
    ],
    [{ text: '0', icon: 'agents', title: 'Agents at work: 0' }],
  )

  expect(picture.source.includes('<g><title>Context 42%</title>')).toBe(true)
  expect(picture.source.includes('<title>5-hour limit 71% &lt;&amp;&gt;</title>')).toBe(true)
  expect(picture.source.includes('<title>Agents at work: 0</title>')).toBe(true)
  expect(picture.source.split('<g>').length).toBe(picture.source.split('</g>').length)

  // A part with no title is drawn bare.
  expect(barsSvg([{ percent: 1, left: '', pace: null }]).source.includes('<title>')).toBe(false)
})

test('commands in the background are counted until the engine reports them ended', async ($, on) => {
  expect(formatCommands(2)).toBe('▣ 2')
  expect(isTimer('sleep 290')).toBe(true)
  expect(isTimer('sleep 5 && make')).toBe(false)
  expect(endedTasks('hello')).toEqual([])
  // Joined notices each end their task.
  expect(endedTasks('<task-notification><task-id>b1</task-id></task-notification>\n<task-notification><task-id> b2 </task-id></task-notification>')).toEqual(['b1', 'b2'])

  mock.clock(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  // No settings hook beneath: the classic chain ends here.
  on('classic.PostToolUse', () => ({}))
  on('tool.call', (_, e) =>
    e.tool === 'Bash' ? { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b-call' } } : { result: {} },
  )

  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] })

  const shown = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.find({ type: 'Text', text: /█/ }))?.text
    await ui.unmount()

    return text
  }
  // What the engine raises once a Bash call has answered: a command in the
  // background answers with its task id.
  const bash = (command: string, response: Record<string, unknown>, agentId?: string) =>
    $.classic.PostToolUse({
      tool_name: 'Bash',
      tool_input: { command },
      tool_response: { stdout: '', stderr: '', interrupted: false, ...response },
      tool_use_id: `u-${command}`,
      ...(agentId ? { agent_id: agentId } : {}),
    })
  const stop = (input: Record<string, unknown>) =>
    $.classic.PostToolUse({ tool_name: 'TaskStop', tool_input: input, tool_response: {}, tool_use_id: 'u-stop' })

  expect((await shown())?.endsWith('◉ 0  ·  ▣ 0')).toBe(true)

  // A pacing timer is not counted, nor a command that ran to its end; two
  // builds are, one sent to the background by Ctrl+B.
  await bash('sleep 290', { backgroundTaskId: 'b-timer' })
  await bash('ls', {})
  await bash('make', { backgroundTaskId: 'b-4' })
  await bash('make all', { backgroundTaskId: 'b-8', backgroundedByUser: true })
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 2')).toBe(true)
  // The same answer heard twice counts once; a subagent's command is its own.
  await bash('make', { backgroundTaskId: 'b-4' })
  await bash('make docs', { backgroundTaskId: 'b-sub' }, 'agent-1')
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 2')).toBe(true)

  // The tool's own call is no longer watched: an answer there counts nothing.
  await $.tool.call({ tool: 'Bash', command: 'make test', run_in_background: true })
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 2')).toBe(true)

  // One is reported ended, the other is stopped.
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>b-4</task-id>\n<status>completed</status>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 1')).toBe(true)
  await stop({ task_id: 'b-8' })
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 0')).toBe(true)

  // A stop by the deprecated shell_id counts as well.
  await bash('make again', { backgroundTaskId: 'b-9' })
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 1')).toBe(true)
  await stop({ shell_id: 'b-9' })
  expect((await shown())?.endsWith('◉ 0  ·  ▣ 0')).toBe(true)

  const picture = barsSvg(
    [{ percent: 1, left: '', pace: null }],
    [{ text: '1', color: '#60a5fa', icon: 'commands', title: 'Background commands: 1' }],
  )
  expect(picture.source.includes('<title>Background commands: 1</title>')).toBe(true)
  expect(picture.source.includes('<polyline')).toBe(true)
})

test('every color has a darker twin for a light app, readable on both', async () => {
  const channel = (c: number) => {
    const v = c / 255

    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const lum = (color: string) =>
    0.2126 * channel(parseInt(color.slice(1, 3), 16)) +
    0.7152 * channel(parseInt(color.slice(3, 5), 16)) +
    0.0722 * channel(parseInt(color.slice(5, 7), 16))
  const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

  expect(lightTwin('#22c55e')).toBe('#15803d')
  expect(lightTwin('#60a5fa')).toBe('#2563eb')

  // The palette: at least 3:1 on a white ground and on the dark app's ground.
  for (const color of ['#22c55e', '#f59e0b', '#ef4444', '#8b93a1', '#60a5fa']) {
    const twin = lightTwin(color)

    expect([color, contrast(twin, '#ffffff') >= 3]).toEqual([color, true])
    expect([color, contrast(twin, '#1f1f1e') >= 3]).toEqual([color, true])
  }

  // The percent: a light figure in a dark outline, and its twins (dark in a
  // white one) for a light app, so it reads over any fill and the track alike.
  expect(contrast('#f4f4f5', '#111827') >= 4.5).toBe(true)
  expect(contrast(lightTwin('#f4f4f5'), lightTwin('#111827')) >= 4.5).toBe(true)

  const picture = barsSvg(
    [{ percent: 42, left: '04:55', pace: { expected: 44, delta: -2 } }],
    [{ text: '0', icon: 'agents' }],
  )

  expect(picture.source.includes('@media (prefers-color-scheme: light)')).toBe(true)
  // Each painted mark carries its twin; the unseen hit area does not.
  expect(picture.source.includes('class="f" style="--lf:#15803d"')).toBe(true)
  expect(picture.source.includes('class="s" style="--ls:#6b7280"')).toBe(true)
  expect((picture.source.match(/fill="#[0-9a-f]{6}"/g) ?? []).length).toBe((picture.source.match(/--lf:/g) ?? []).length)
})

test('limits not read for five minutes are drawn faded, with their age', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(Date.parse(fiveHourReset) - 2 * 60 * 60 * 1000)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset },
      { kind: 'seven_day', percentUsed: 87, resetsAt: sevenDayReset },
    ],
    changed: ['context', 'rateLimits'],
  })

  const faded = async (surface: 'terminal' | 'desktop') => {
    const ui = await $.ui.mount({ ...BAND, surface })

    if (surface === 'terminal') {
      // The 5-hour figure's cells: dim once stale; the context's never.
      const texts = await ui.findAll({ type: 'Text' })
      const limit = texts.find(text => text.text === '32%')
      // The context's figure, 42% or 44%, over its fill.
      const context = texts.find(text => /^4\d%$/.test(text.text))
      expect([limit?.text, context?.text.length]).toEqual(['32%', 3])
      const state = { limit: limit?.props.dimColor === true, context: context?.props.dimColor === true }
      await ui.unmount()

      return state
    }

    // The picture of the bars, after the mark of the session's state.
    const pictures = await ui.findAll({ type: 'Svg' })
    const source = readable(pictures.find(picture => String(picture.props.source).includes('Context'))?.props.source)
    await ui.unmount()

    return { limit: source.includes('<g opacity="0.4">'), age: /Read \d+ min ago/.exec(source)?.[0] ?? '' }
  }

  expect(await faded('terminal')).toEqual({ limit: false, context: false })
  expect(await faded('desktop')).toEqual({ limit: false, age: '' })

  // Five minutes on, still fresh; past them, faded.
  await clock.advance(5 * 60 * 1000)
  expect((await faded('terminal')).limit).toBe(false)
  await clock.advance(60 * 1000 + 1)
  expect(await faded('terminal')).toEqual({ limit: true, context: false })
  expect(await faded('desktop')).toEqual({ limit: true, age: 'Read 6 min ago' })

  // A measure with no limits (context alone) keeps the old reading faded.
  await $.session.measure({ context: { window: 200000, percent: 44 }, rateLimits: [], changed: ['context'] })
  expect((await faded('terminal')).limit).toBe(true)

  // A new reading brings them back.
  await $.session.measure({
    context: { window: 200000, percent: 44 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 33, resetsAt: fiveHourReset }],
    changed: ['rateLimits'],
  })
  expect((await faded('desktop')).limit).toBe(false)
})

test('sessions share the freshest limits through the store', async ($, on) => {
  const clock = mock.clock(on)
  const minute = 60 * 1000
  await clock.set(Date.parse(fiveHourReset) - 2 * 60 * minute)
  // The mod's store, as the file every session reads.
  const disk = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: disk.get(e.key) }))
  on('store.set', (_, e) => {
    disk.set(e.key, e.value)

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  // What this session last heard, before it started again: of unknown age.
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200000, percent: 42 }, rateLimits: [{ kind: 'five_hour', percentUsed: 20, resetsAt: fiveHourReset }] },
  }))
  const shownFiveHour = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    // The 5-hour meter is the line's second part; its figure, the digits in it.
    const line = (await ui.find({ type: 'Text', text: /◉/ }))?.text ?? ''
    await ui.unmount()

    return /\d+%/.exec(line.split('  ·  ')[1] ?? '')?.[0]
  }

  // Another session read 31% a minute ago: the starting session takes it.
  const other = (percentUsed: number, at: number) => ({
    fiveHour: { percentUsed, resetsAt: fiveHourReset },
    sevenDay: { percentUsed: 87, resetsAt: sevenDayReset },
    at,
  })
  disk.set('limits', other(31, (await clock.now()) - minute))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await shownFiveHour()).toBe('31%')
  // Its own figures of unknown age are not written over the store's.
  expect((disk.get('limits') as { fiveHour: { percentUsed: number } }).fiveHour.percentUsed).toBe(31)

  // A response of its own, newer, goes to the store for the others.
  await clock.advance(minute)
  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 35, resetsAt: fiveHourReset },
      { kind: 'seven_day', percentUsed: 88, resetsAt: sevenDayReset },
    ],
    changed: ['rateLimits'],
  })
  // The engine's whole 35 and 88 read as the panel's 36 and 89.
  expect(await shownFiveHour()).toBe('36%')
  // With the middle of the point each stands for, for the pace.
  expect(disk.get('limits')).toEqual({
    fiveHour: { percentUsed: 36, resetsAt: fiveHourReset, estimate: 35.5 },
    sevenDay: { percentUsed: 89, resetsAt: sevenDayReset, estimate: 88.5 },
    at: await clock.now(),
  })

  // Another session reads 40% later on: within 30 seconds this one shows it.
  await clock.advance(minute)
  disk.set('limits', other(40, await clock.now()))
  await clock.advance(30 * 1000)
  expect(await shownFiveHour()).toBe('40%')

  // An older reading in the store does not replace a newer one here.
  disk.set('limits', other(10, (await clock.now()) - 10 * minute))
  await clock.advance(30 * 1000)
  expect(await shownFiveHour()).toBe('40%')
})

test('the row starts with the session at work or done, read from the session itself', async ($, on) => {
  mock.clock(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }))
  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] })

  expect(activityOf(true, 0, 0)).toBe('working')
  expect(activityOf(false, 1, 0)).toBe('working')
  expect(activityOf(false, 0, 2)).toBe('working')
  expect(activityOf(false, 0, 0)).toBe('done')

  for (const isWorking of [true, false]) {
    const props = { ...BAND.props, isWorking }
    const terminal = await $.ui.mount({ ...BAND, props, surface: 'terminal' })
    const texts = await terminal.findAll({ type: 'Text' })
    expect(texts[0]?.text).toBe('◔')
    expect(texts[1]?.text).toBe(isWorking ? '◌' : '✓')
    await terminal.unmount()

    // A desktop draws the mod's gauge, then a turning arc or a check.
    const desktop = await $.ui.mount({ ...BAND, props, surface: 'desktop' })
    const sign = (await desktop.find({ type: 'Svg' }))?.props

    expect(String(sign?.source)).toContain('<title>usage-band: how full')
    // Only an interactive picture shows its tooltip.
    expect(sign?.isInteractive).toBe(true)
    const first = String((await desktop.findAll({ type: 'Svg' }))[1]?.props.source)
    expect(first.includes('animateTransform')).toBe(isWorking)
    expect(first.includes(isWorking ? '<title>Working</title>' : '<title>Done: no turn, agent or command is running</title>')).toBe(true)
    await desktop.unmount()
  }
})

test('on a phone each meter has a row and a name, and a button says what they mean', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(Date.parse(fiveHourReset) - 3 * 60 * 60 * 1000)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200000, percent: 13 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 59, resetsAt: fiveHourReset },
        { kind: 'seven_day', percentUsed: 28, resetsAt: sevenDayReset },
      ],
    },
  }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const phone = await $.ui.mount({ ...BAND, surface: 'mobile' })
  const pictures = (await phone.findAll({ type: 'Svg' })).map(svg => String(svg.props.source))
  // The gauge, the state mark, then the context with the notes, then one row for each limit.
  expect(pictures).toHaveLength(5)
  expect(pictures[2]!.includes('>ctx</text>')).toBe(true)
  expect(pictures[3]!.includes('>5h</text>')).toBe(true)
  expect(pictures[4]!.includes('>7d</text>')).toBe(true)
  // Each row is narrow enough for a phone held upright.
  expect(Math.max(...(await phone.findAll({ type: 'Svg' })).map(svg => Number(svg.props.width)))).toBeLessThan(300)
  expect(await phone.find({ type: 'Text', text: /even spend/ })).toBeFalsy()

  await phone.press({ key: 'explain' })
  expect((await phone.find({ type: 'Text', text: /^ctx · Context: how full this conversation is\.$/ }))).toBeTruthy()
  expect((await phone.find({ type: 'Text', text: /^• Used: 13%$/ }))).toBeTruthy()
  // Each limit's facts under its name, each a line of its own, dimmed.
  expect((await phone.find({ type: 'Text', text: /^5h · 5-hour limit$/ }))).toBeTruthy()
  expect((await phone.find({ type: 'Text', text: /^• Pace: 20% ahead of an even spend \(40% by now\)$/ }))?.props.dimColor).toBe(true)
  expect((await phone.find({ type: 'Text', text: /^• Resets in 3h 00m, at / }))).toBeTruthy()
  // What the marks are is said once, for both.
  expect(await phone.findAll({ type: 'Text', text: /^On the bar: notches/ })).toHaveLength(1)

  await phone.press({ key: 'explain' })
  expect(await phone.find({ type: 'Text', text: /even spend/ })).toBeFalsy()
  await phone.unmount()

  // The desktop keeps its one row, with no button to explain.
  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await desktop.findAll({ type: 'Svg' })).toHaveLength(3)
  expect(await desktop.find({ key: 'explain' })).toBeFalsy()
  await desktop.unmount()
})

test('the prompt cache share of the last turn, with the session in its tooltip', async ($, on) => {
  mock.clock(on)
  on('turn.complete', (_, e) => ({ text: e.answer, ...(e.usage ? { usage: e.usage } : {}) }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({ context: { window: 200000, percent: 10 }, rateLimits: [], changed: ['context'] })

  const usage = (read: number, write: number, plain: number) => ({
    input_tokens: plain,
    output_tokens: 500,
    cache_read_input_tokens: read,
    cache_creation_input_tokens: write,
    model: 'claude-opus-5-5',
  })
  const turn = async (id: string, u: ReturnType<typeof usage>, agentId?: string) => {
    await $.turn.start({ text: 'go', turnId: id, ...(agentId ? { agentId } : {}) } as never)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: id, reason: 'answer', usage: u, ...(agentId ? { agentId } : {}) } as never)
  }

  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await terminal.find({ type: 'Text', text: /^⛁/ }))?.text).toBe('⛁ —')

  await turn('t1', usage(188000, 9000, 3000))
  expect((await terminal.find({ type: 'Text', text: /^⛁/ }))?.text).toBe('⛁ 94%')
  // A subagent's turn is not the conversation's.
  await turn('a1', usage(0, 50000, 0), 'agent-1')
  expect((await terminal.find({ type: 'Text', text: /^⛁/ }))?.text).toBe('⛁ 94%')
  // The cache lapsed: the next turn writes it again.
  await turn('t2', usage(0, 190000, 2000))
  expect((await terminal.find({ type: 'Text', text: /^⛁/ }))?.text).toBe('⛁ 0%')
  await terminal.unmount()

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const picture = readable((await desktop.findAll({ type: 'Svg' })).at(-1)?.props.source)
  expect(picture.includes('<ellipse')).toBe(true)
  expect(picture.includes('fill="#ef4444">0%<')).toBe(true)
  expect(picture.includes('• This session: 48%, 188K of 392K input tokens')).toBe(true)
  await desktop.unmount()

  expect(cacheShare(null)).toBe(null)
  expect(cacheShare({ read: 0, write: 0, plain: 0 })).toBe(null)
  expect(formatTokens(950)).toBe('950')
  expect(formatTokens(2100000)).toBe('2.1M')
  expect(cacheTitle(null, { read: 0, write: 0, plain: 0 })).toBe('Prompt cache\n• No turn has ended yet in this session')
})

test('a stale limit says its age once, in a line of its own', async ($, on) => {
  const clock = mock.clock(on)
  const minute = 60 * 1000
  await clock.set(Date.parse(fiveHourReset) - 3 * 60 * minute)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  expect(ageLine((await clock.now()) - 6 * minute, await clock.now())).toBe('Read 6 min ago')
  expect(ageLine(null, await clock.now())).toBe('Not read in this session yet')

  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset }],
    changed: ['rateLimits'],
  })
  await clock.advance(6 * minute)

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const source = readable((await desktop.findAll({ type: 'Svg' })).at(-1)?.props.source)
  await desktop.unmount()

  expect(source).toContain(`• Resets in 2h 54m, at ${formatReset(fiveHourReset)}\n• Read 6 min ago</title>`)
  expect(source.match(/Read 6 min ago/g)).toHaveLength(1)
})

test('limits a starting session holds are faded until a reading of its own', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(Date.parse(fiveHourReset) - 2 * 60 * 60 * 1000)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200000, percent: 42 }, rateLimits: [{ kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset }] },
  }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const look = async () => {
    const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const dim = (await terminal.findAll({ type: 'Text' })).find(text => text.text === '32%')?.props.dimColor === true
    await terminal.unmount()
    const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
    const source = readable((await desktop.findAll({ type: 'Svg' })).at(-1)?.props.source)
    await desktop.unmount()

    return {
      dim,
      line: source.includes('\n• Not read in this session yet</title>'),
    }
  }

  expect(await look()).toEqual({ dim: true, line: true })

  // A response of its own brings them back.
  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset }],
    changed: ['rateLimits'],
  })
  expect(await look()).toEqual({ dim: false, line: false })
})

test('a reading with neither window leaves the limits alone', async ($, on) => {
  const at = 1000
  const spend = { context: { percent: 10 }, rateLimits: [{ kind: 'spend_limit', percentUsed: 99 }] }

  expect(toSnapshot(spend, at)).toEqual({ contextPercent: 10, fiveHour: null, sevenDay: null, limitsAt: null })
  expect(toSnapshot({ context: {}, rateLimits: [{ kind: 'seven_day', percentUsed: 40.5 }] }, at).limitsAt).toBe(at)

  const five = { percentUsed: 30, resetsAt: fiveHourReset }
  const seven = { percentUsed: 60, resetsAt: sevenDayReset }
  const snap = { contextPercent: 10, fiveHour: five, sevenDay: seven, limitsAt: at }

  // A shared reading with neither window is not taken, newer or not.
  expect(withShared(snap, { fiveHour: null, sevenDay: null, at: at + 1 })).toBe(snap)
  // A newer one with one window keeps the session's other.
  expect(withShared(snap, { fiveHour: { percentUsed: 40, resetsAt: fiveHourReset }, sevenDay: null, at: at + 1 })).toEqual({
    ...snap,
    fiveHour: { percentUsed: 40, resetsAt: fiveHourReset },
    limitsAt: at + 1,
  })
  expect(withShared(snap, { fiveHour: null, sevenDay: { percentUsed: 70, resetsAt: sevenDayReset }, at: at + 1 }).fiveHour).toBe(five)
  // An older one changes nothing.
  expect(withShared(snap, { fiveHour: null, sevenDay: seven, at: at - 1 })).toBe(snap)

  // In a session: a measure of a spend limit alone neither refreshes the
  // limits nor goes to the store.
  const clock = mock.clock(on)
  const minute = 60 * 1000
  await clock.set(Date.parse(fiveHourReset) - 2 * 60 * minute)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  const writes: unknown[] = []
  on('store.get', () => ({ value: writes.at(-1) }))
  on('store.set', (_, e) => {
    writes.push(e.value)

    return { value: undefined }
  })

  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset }],
    changed: ['rateLimits'],
  })
  expect(writes).toHaveLength(1)
  await clock.advance(6 * minute)
  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [{ kind: 'spend_limit', percentUsed: 99 }], changed: ['rateLimits'] })
  expect(writes).toHaveLength(1)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const limit = (await ui.findAll({ type: 'Text' })).find(text => text.text === '32%')
  // Still the old reading, faded with its age.
  expect(limit?.props.dimColor).toBe(true)
  await ui.unmount()
})

test('a count of tokens near a million is written in millions', async () => {
  expect(formatTokens(999_600)).toBe('1M')
  expect(formatTokens(999_500)).toBe('1M')
  expect(formatTokens(999_499)).toBe('999K')
  expect(formatTokens(1_000_000)).toBe('1M')
  expect(formatTokens(1_049_999)).toBe('1M')
  expect(formatTokens(1_050_000)).toBe('1.1M')
  expect(formatTokens(9_500)).toBe('10K')
  expect(formatTokens(999)).toBe('999')
})

test('a bar is colored by the figure it writes', async () => {
  expect(barColor(69.4)).toBe('success')
  expect(barColor(69.5)).toBe('warning')
  expect(barColor(89.4)).toBe('warning')
  expect(barColor(89.5)).toBe('error')
  expect(barColor(null)).toBe('success')

  expect(barRuns(69.5).map(run => run.text).join('').includes('70%')).toBe(true)
  const red = barsSvg([{ percent: 89.5, left: '', pace: null }]).source

  expect(red.includes('fill="#ef4444"/>')).toBe(true)
  expect(red.includes('>90%<')).toBe(true)
})

test('the prompt cache figure: its thresholds, and the session line of its tooltip', async () => {
  expect(cacheColor(80)).toBe('success')
  expect(cacheColor(79.9)).toBe('warning')
  expect(cacheColor(50)).toBe('warning')
  expect(cacheColor(49.9)).toBe('error')
  expect(cacheTitle({ read: 90_000, write: 5_000, plain: 5_000 }, { read: 150_000, write: 40_000, plain: 10_000 })).toBe(
    'Prompt cache\n' +
      '• Last turn: 90% of the input came from the cache\n' +
      '• Its tokens: 90K read, 5K written, 5K uncached\n' +
      '• This session: 75%, 150K of 200K input tokens\n' +
      '• A low share means the cache lapsed (idle over 5 minutes, the model switched): the turn cost more',
  )
})

test('the terminal draws the notes in theme colors, the time left plain', async ($, on) => {
  const clock = mock.clock(on)
  // Fifty minutes of the five hours left; six days of the week.
  await clock.set(Date.parse(fiveHourReset) - 50 * 60 * 1000)
  const weekReset = new Date(Date.parse(fiveHourReset) + 6 * 24 * 60 * 60 * 1000).toISOString()
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer, ...(e.usage ? { usage: e.usage } : {}) }))
  on('classic.PostToolUse', () => ({}))
  on('agent.list', () => ({ value: [{ id: 'a1', status: 'running' }] as unknown as AgentInfo[] }))

  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset },
      { kind: 'seven_day', percentUsed: 10, resetsAt: weekReset },
    ],
    changed: ['rateLimits'],
  })
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.turn.complete({
    answer: '',
    durationMs: 1,
    isAborted: false,
    turnId: 't1',
    reason: 'answer',
    usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0, model: 'claude-opus-5-5' },
  } as never)
  await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: 'make' }, tool_response: { backgroundTaskId: 'b1' }, tool_use_id: 'u1' })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const texts = await ui.findAll({ type: 'Text' })
  const color = (text: string) => texts.find(t => t.text === text)?.props.color

  expect(color('⛁ 90%')).toBe('success')
  expect(color('◉ 1')).toBe('suggestion')
  expect(color('▣ 1')).toBe('suggestion')
  // The time to the reset is plain, however much of the window is ahead.
  expect(color('00:50')).toBe(undefined)
  expect(color('6:00:50')).toBe(undefined)
  // No hex in the terminal's line.
  expect(texts.some(t => String(t.props.color ?? '').startsWith('#'))).toBe(false)
  await ui.unmount()
})

test('agents are counted again 2 seconds after a turn ends', async ($, on) => {
  const clock = mock.clock(on)
  let status = 'running'
  on('agent.list', () => ({ value: [{ id: 'a1', status }] as unknown as AgentInfo[] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000, percent: 42 }, rateLimits: [] } }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const count = async () => (await ui.find({ type: 'Text', text: /^◉/ }))?.text

  expect(await count()).toBe('◉ 1')
  // The subagent's last turn ends; the engine lists it as running a moment longer.
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'a1', reason: 'answer', agentId: 'a1' } as never)
  expect(await count()).toBe('◉ 1')
  status = 'completed'
  await clock.advance(2000)
  expect(await count()).toBe('◉ 0')
  await ui.unmount()
})

test('/clear starts the prompt cache and the context over', async ($, on) => {
  mock.clock(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer, ...(e.usage ? { usage: e.usage } : {}) }))
  on('agent.list', () => ({ value: [] }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))

  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] })
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.turn.complete({
    answer: '',
    durationMs: 1,
    isAborted: false,
    turnId: 't1',
    reason: 'answer',
    usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0, model: 'claude-opus-5-5' },
  } as never)

  const line = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.find({ type: 'Text', text: /⛁/ }))?.text
    await ui.unmount()

    return text
  }

  expect(await line()).toBe('42%██░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ 90%  ·  ◉ 0  ·  ▣ 0')

  // Another end leaves them; /clear starts them over.
  await $.session.end({ reason: 'other', sessionId: 's1', resume: { id: 's1' } })
  expect((await line())?.includes('⛁ 90%')).toBe(true)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  expect(await line()).toBe('░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')
})

test('a store or an agent list that fails leaves the row as it was', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(Date.parse(fiveHourReset) - 2 * 60 * 60 * 1000)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000, percent: 42 }, rateLimits: [] } }))
  on('store.get', () => ({ deny: 'the disk is gone' }) as never)
  on('store.set', () => ({ deny: 'the disk is gone' }) as never)
  on('agent.list', () => ({ deny: 'no agents here' }) as never)

  // What the store may hold that is not a reading.
  expect(readShared(undefined)).toBe(null)
  expect(readShared('limits')).toBe(null)
  expect(readShared({ at: 'yesterday', fiveHour: null, sevenDay: null })).toBe(null)
  expect(readShared({ at: 1, fiveHour: { percentUsed: '30', resetsAt: null } })).toBe(null)
  expect(readShared({ at: 1, fiveHour: { percentUsed: 30, resetsAt: 5 } })).toBe(null)
  expect(readShared({ at: 1, sevenDay: { percentUsed: 30, resetsAt: null } })).toEqual({
    fiveHour: null,
    sevenDay: { percentUsed: 30, resetsAt: null },
    at: 1,
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.measure({
    context: { window: 200000, percent: 42 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 31, resetsAt: fiveHourReset }],
    changed: ['rateLimits'],
  })
  await clock.advance(30 * 1000)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /◉/ }))?.text).toBe('42%██░░░░░░░  ·  32%███▼ −29%│░░02:00  ·  ░░░░░░░░░░░░░░░░░░░░  ·  ⛁ —  ·  ◉ 0  ·  ▣ 0')
  await ui.unmount()
})

test('a survey, or no figures yet, hands the row to the engine', async ($, on) => {
  mock.clock(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  // No measure yet.
  const empty = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await empty.find({ type: 'Text', text: '◔' })).toBeFalsy()
  await empty.unmount()

  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] })
  const survey = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true }, surface: 'terminal' })
  expect(await survey.find({ type: 'Text', text: '◔' })).toBeFalsy()
  await survey.unmount()

  const shown = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await shown.find({ type: 'Text', text: '◔' })).toBeTruthy()
  await shown.unmount()
})

test('the VS Code surface draws the row too', async ($, on) => {
  mock.clock(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] })

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect((await ui.findAll({ type: 'Svg' })).length).toBe(3)
  await ui.unmount()
})

test('the context bar counts to the auto-compact point, spans the whole window, and marks the point', async ($, on) => {
  // 358.9K in use, compacted at 400K, a window of 1M: as the app's indicator, 90%.
  const figures = contextFigures(35, { tokens: 358900, at: 400000, window: 1000000 })

  expect(Math.round(figures.percent!)).toBe(90)
  expect(figures.fillShare).toBe(0.3589)
  expect(figures.mark).toBe(0.4)
  expect(figures.title).toBe(
    "Context\n• Used: 90% of the auto-compact point, 359K of 400K\n• Left until the conversation is compacted (the notches): 41K\n• The model's window: 1M, 36% used",
  )
  // Compacted at the window's end: the share of the window, no mark.
  expect(contextFigures(46, { tokens: 459807, at: 1000000, window: 1000000 })).toEqual({ percent: 45.9807, title: 'Context\n• Used: 46%, 460K of 1M' })
  // No breakdown: the engine's own figure.
  expect(contextFigures(35, null)).toEqual({ percent: 35, title: 'Context\n• Used: 35%' })

  // The terminal: the fill of the window, the figure of the point, dots past it.
  expect(barRuns(90, 0.3589, 0.4).map(r => r.text).join('')).toBe('90%████░│···········')
  expect(barRuns(90, 0.3589, 0.4).slice(-2)).toEqual([
    { text: '│', filled: false, label: false, notch: true },
    { text: '·'.repeat(11), filled: false, label: false, past: true },
  ])

  // From the engine: a measure of the context reads the breakdown.
  let breakdown: Record<string, unknown> | undefined = { totalTokens: 358900, rawMaxTokens: 400000, maxTokens: 400000, percentage: 90, categories: [] }

  mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 1000000, percent: 35, tokens: 358900, ...(breakdown ? { breakdown } : {}) }, rateLimits: [] } as never,
  }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.measure({ context: { window: 1000000, percent: 35, tokens: 358900 }, rateLimits: [], changed: ['context'] })

  const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await terminal.find({ type: 'Text', text: /█/ }))?.text.startsWith('90%█│·······  ·  ')).toBe(true)
  await terminal.unmount()

  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const picture = readable((await desktop.findAll({ type: 'Svg' })).at(-1)?.props.source)

  // The mark at 40% of the bar, hatching past it, the figure of the point.
  expect(picture).toMatch(/<path [^>]*d="M37.5 0H44.5L41 4ZM37.5 22H44.5L41 18Z" fill="#f4f4f5"/)
  expect(picture.includes('stroke-opacity="0.45"')).toBe(true)
  expect(picture.includes('>90%</text>')).toBe(true)
  expect(picture.includes('<title>Context\n• Used: 90% of the auto-compact point, 359K of 400K')).toBe(true)
  await desktop.unmount()

  // A host with no breakdown: the bar is the engine's share of the window again.
  breakdown = undefined
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const plain = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const flat = String((await plain.findAll({ type: 'Svg' })).at(-1)?.props.source)

  expect(flat.includes(' 4ZM')).toBe(false)
  expect(flat.includes('>35%</text>')).toBe(true)
  await plain.unmount()
})

test('a compaction and a new auto-compact point show at once, with no turn after them', async ($, on) => {
  let breakdown = { totalTokens: 495600, rawMaxTokens: 1000000, maxTokens: 1000000, percentage: 50, categories: [] }
  let skip: string | undefined
  const summary = [{ role: 'user' as const, text: 'the summary', toolUses: [] }]

  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let broken = false
  on('session.usage', (_, e) => {
    if (broken && e.breakdown) {
      return { deny: 'the breakdown failed' }
    }

    return { value: { startedAt: 0, context: { window: 1000000, percent: breakdown.totalTokens / 10000, breakdown }, rateLimits: [] } as never }
  })
  on('session.compact', () => (skip === undefined ? { messages: summary } : { skip }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const bar = async () => (await ui.find({ type: 'Text', text: /█|░/ }))?.text.slice(0, 12)

  expect(await bar()).toBe('50%███░░░░░░')

  // A refused compaction leaves the bar as it was.
  breakdown = { ...breakdown, totalTokens: 30000 }
  skip = 'nothing to compact'
  await $.session.compact({ trigger: 'manual', messages: summary })
  expect(await bar()).toBe('50%███░░░░░░')

  // A subagent's own compaction, or one computed ahead of time, is not the
  // main conversation's.
  skip = undefined
  await $.session.compact({ trigger: 'auto', agentId: 'a1', messages: summary })
  await $.session.compact({ trigger: 'precompute', messages: summary })
  expect(await bar()).toBe('50%███░░░░░░')

  // /compact: counted again as soon as it is done.
  await $.session.compact({ trigger: 'manual', messages: summary })
  expect(await bar()).toBe('3%░░░░░░░░░░')

  // /autocompact 400000: no event, the 30-second timer finds the new point.
  breakdown = { ...breakdown, rawMaxTokens: 400000 }
  await clock.advance(30 * 1000)
  expect(await bar()).toBe('8%░░│·······')

  // A breakdown that fails once keeps the last count, mark and all.
  broken = true
  breakdown = { ...breakdown, totalTokens: 200000 }
  await clock.advance(30 * 1000)
  expect(await bar()).toBe('8%░░│·······')
  broken = false
  await clock.advance(30 * 1000)
  expect(await bar()).toBe('50%░│·······')
  await ui.unmount()
})

test('the rows of several mods come to a desktop as one piece with a line between; one row, and a terminal, stay as they are', async ($, on) => {
  const row = (plugin: string) => ({ plugin, tree: { type: 'Text' as const, children: [plugin] } })
  const stack = (rows: ReturnType<typeof row>[]) => ({ type: 'Box' as const, props: { flexDirection: 'column' as const }, children: rows.map(r => r.tree) })

  on('ui.render', { component: 'AbovePromptList' }, (_, e) => stack([...e.props.rows] as ReturnType<typeof row>[]))

  const drawn = (surface: 'desktop' | 'terminal', rows: ReturnType<typeof row>[]) =>
    $.ui.render({ component: 'AbovePromptList', surface, props: { ...BAND.props, rows } } as never) as Promise<unknown>
  const two = [row('usage-band'), row('task-watch')]
  const three = [...two, row('message-band')]
  const line = { type: 'Svg', props: { alt: '', height: 1 } }
  const band = (r: ReturnType<typeof row>) => ({ type: 'Box', children: [r.tree] })
  const piece = (children: unknown[]) => ({ type: 'Box', props: { flexDirection: 'column', gap: 'xs' }, children })

  // Between the mods alone: none above the first, none under the last.
  expect(await drawn('desktop', two)).toMatchObject(piece([band(two[0]!), line, band(two[1]!)]))
  expect(await drawn('desktop', three)).toMatchObject(piece([band(three[0]!), line, band(three[1]!), line, band(three[2]!)]))
  expect(await drawn('desktop', two.slice(0, 1))).toMatchObject(stack(two.slice(0, 1)))
  expect(await drawn('terminal', two)).toMatchObject(stack(two))
})

test('the tooltips are in the language the person writes in', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-12-16T12:00:00Z') })
  const store = new Map<string, unknown>([['samples', ['почини, пожалуйста, тест']]])
  const now = await clock.now()

  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => (store.set(e.key, (e as { value: unknown }).value), { value: {} }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: [] }))
  on('session.usage', () => ({ value: { context: { window: 200000, percent: 42 }, rateLimits: [{ kind: 'five_hour', percentUsed: 30, resetsAt: new Date(now + 3 * 3600_000).toISOString() }] } }) as never)
  speaks(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(0)

  const tips = async (surface: 'desktop' | 'mobile' = 'desktop') => {
    const ui = await $.ui.mount({ ...BAND, surface })

    if (surface === 'mobile') {
      await ui.press({ key: 'explain' })
    }

    const said = (surface === 'mobile' ? (await ui.findAll({ type: 'Text' })).map(text => text.text) : (await ui.findAll({ type: 'Svg' })).map(svg => readable(svg.props.source))).join('\n')

    await ui.unmount()

    return said
  }

  // Told by what another session kept, before a word is typed here.
  const shown = await tips()

  for (const said of [russian.about, russian.done, `<title>${russian.fiveHour}\n• ${russian.used(31, 69)}`, russian.under(9, 40), `[ru] Resets in 3${russian.units.hour} 00${russian.units.minute}`, russian.noCache, russian.agents(0), russian.commands(0)]) {
    expect([said, shown.includes(said)]).toEqual([said, true])
  }

  const phone = await tips('mobile')

  expect(phone).toContain(russian.howFull)
  expect(phone).toContain(russian.signs)
  expect(phone).toContain(russian.marks)

  // The first message here outweighs what was kept; a command or a notice says nothing.
  await $.prompt.submit({ text: 'перейди на русский', origin: { kind: 'task-notification' }, wait: false } as never)
  expect(store.get('samples')).toEqual(['почини, пожалуйста, тест'])
  await $.prompt.submit({ text: 'fix the failing test', origin: { kind: 'composer' }, wait: false } as never)
  await clock.advance(0)
  expect(await tips()).toContain(ENGLISH.about)
  expect(store.get('samples')).toEqual(['fix the failing test'])
})

test('the tooltips are whole in every language', () => {
  const now = Date.parse('2026-12-16T12:00:00Z')
  const limit = (percentUsed: number) => ({ percentUsed, resetsAt: new Date(now + 2 * 3600_000).toISOString() })

  for (const words of [ENGLISH_WORDS, russian]) {
    const said = [
      ...[0, 30, 60, 80, 100].flatMap(used => limitFacts(limit(used), FIVE_HOURS_MS, now, words)),
      contextFigures(35, null, words).title,
      contextFigures(46, { tokens: 459807, at: 1000000, window: 1000000 }, words).title,
      contextFigures(35, { tokens: 358900, at: 400000, window: 1000000 }, words).title,
      cacheTitle({ read: 90_000, write: 5_000, plain: 5_000 }, { read: 150_000, write: 40_000, plain: 10_000 }, words),
      ageLine(now - 6 * 60_000, now, words),
      ageLine(null, now, words),
      formatSpan(50 * 3600_000, words),
    ]

    for (const part of said) {
      expect(typeof part).toBe('string')
      expect(part).not.toMatch(/undefined|null|NaN|\$\{/)
    }

    const all = said.join('\n')

    for (const figure of ['90%', '75%', '459K'.replace('459', '460'), '359K', '400K', '1M', '6', '5K', '2']) {
      expect([figure, all.includes(figure)]).toEqual([figure, true])
    }

    expect(all).toContain(words.even(60))
    expect(all).toContain(words.lasts('50%'))
    expect(all).toContain(words.usedUp)
  }
})

test('a host that cannot tell the figures at the start has its row with the first turn', async ($, on) => {
  const clock = mock.clock(on)

  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => {
    throw new Error('not yet')
  })
  on('agent.list', () => ({ value: [] }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const shown = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.findAll({ type: 'Text' })).map(each => each.text).join(' ')

    await ui.unmount()

    return text
  }

  expect(await shown()).toContain('—')
  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] })
  expect(await shown()).toContain('42%')
  void clock
})

// A session as the engine answers for it, with figures that can be changed.
const session = (on: Parameters<typeof mock.clock>[0]) => {
  const state = { usage: { context: { window: 200000, percent: 42 }, rateLimits: [] } as object, agents: [] as object[] }

  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: state.usage }) as never)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('agent.list', () => ({ value: state.agents }) as never)
  on('agent.spawn', () => ({ model: 'haiku' }) as never)
  on('classic.PostToolUse', () => ({}))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  speaks(on)

  return state
}

const START_TERMINAL = { cwd: '/', surface: 'terminal', isInteractive: true } as const

test('an agent is counted soon after it is started, with no turn ended', async ($, on) => {
  const clock = mock.clock(on)
  const state = session(on)

  await $.session.start(START_TERMINAL)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const shown = async () => (await ui.findAll({ type: 'Text' })).map(text => text.text).join(' ')

  expect(await shown()).toContain(formatAgents(0))
  await $.agent.spawn({ type: 'general-purpose', prompt: 'go', description: 'Refactor' } as never)
  state.agents = [{ id: 'a1', type: 'x', status: 'running' }]
  await clock.advance(2000)
  expect(await shown()).toContain(formatAgents(1))
  await ui.unmount()
})

test('a stop ends the count of the command it names, under either name, and no other tool does', async ($, on) => {
  mock.clock(on)
  session(on)
  await $.session.start(START_TERMINAL)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const shown = async () => (await ui.findAll({ type: 'Text' })).map(text => text.text).join(' ')
  const ran = (tool_name: string, tool_input: object, tool_response: object = {}, more: object = {}) =>
    $.classic.PostToolUse({ hook_event_name: 'PostToolUse', session_id: 's', transcript_path: '/t', cwd: '/', tool_name, tool_input, tool_response, tool_use_id: 'x', ...more } as never)

  await ran('Bash', { command: 'a.sh' }, { backgroundTaskId: 'c1' })
  await ran('Bash', { command: 'b.sh' }, { backgroundTaskId: 'c2' })
  await ran('Bash', { command: 'ls' })
  expect(await shown()).toContain(formatCommands(2))
  await ran('TaskOutput', { task_id: 'c1' })
  await ran('TaskStop', {})
  await ran('TaskStop', { task_id: 'c1' }, {}, { agent_id: 'sub' })
  expect(await shown()).toContain(formatCommands(2))
  await ran('TaskStop', { shell_id: 'c1' })
  expect(await shown()).toContain(formatCommands(1))
  await ran('TaskStop', { task_id: 'c2' })
  expect(await shown()).toContain(formatCommands(0))
  await ui.unmount()
})

test('a measure that says nothing of the context keeps the auto-compact point', async ($, on) => {
  mock.clock(on)

  const state = session(on)
  const context = (totalTokens: number) => ({ window: 200000, percent: 42, breakdown: { totalTokens, rawMaxTokens: 100000 } })

  state.usage = { context: context(50000), rateLimits: [] }
  await $.session.start(START_TERMINAL)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const shown = async () => (await ui.findAll({ type: 'Text' })).map(text => text.text).join('')

  expect(await shown()).toContain('50%')
  state.usage = { context: context(60000), rateLimits: [] }
  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['rateLimits'] } as never)
  expect(await shown()).toContain('50%')
  await $.session.measure({ context: { window: 200000, percent: 42 }, rateLimits: [], changed: ['context'] } as never)
  expect(await shown()).toContain('60%')
  await ui.unmount()
})

test('the figures at their limits', () => {
  const now = Date.parse('2026-12-16T12:00:00Z')
  const limit = (percentUsed: number, hours: number) => ({ percentUsed, resetsAt: new Date(now + hours * 3600_000).toISOString() })
  const pace = (delta: number) => paceColor({ expected: 50, delta })

  expect([0, 0.4, 1, 9, 10, 11, -5].map(pace)).toEqual(['success', 'success', 'warning', 'warning', 'error', 'error', 'success'])
  expect([999, 1000, 9999].map(formatTokens)).toEqual(['999', '1K', '10K'])
  expect([0, 24, 25].map(hours => formatSpan(hours * 3600_000))).toEqual(['0m', '1d', '1d 1h'])
  // At the very start there is no rate to go by; with nothing used, it lasts.
  expect(limitFacts(limit(0, 5), FIVE_HOURS_MS, now)[2]).toBe('At this rate: too early in the window to tell')
  expect(limitFacts(limit(0, 2), FIVE_HOURS_MS, now)[2]).toBe('At this rate: lasts, about 0% used by the reset')
  // A breakdown of no window or no point is none.
  expect(contextFigures(30, { tokens: 5, at: 0, window: 10 }, ENGLISH_WORDS)).toEqual({ percent: 30, title: 'Context\n• Used: 30%' })
  expect(contextFigures(30, { tokens: 5, at: 5, window: 0 }, ENGLISH_WORDS)).toEqual({ percent: 30, title: 'Context\n• Used: 30%' })
})

test('a count at work is blue, at rest grey; so is the mark of the turn', async ($, on) => {
  mock.clock(on)

  const state = session(on)

  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.session.start(START_TERMINAL)

  const color = async (text: string, isWorking = false) => {
    const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking }, surface: 'terminal' })
    const found = (await ui.findAll({ type: 'Text' })).filter(each => each.text.includes(text)).at(-1)

    await ui.unmount()

    return found?.props.color
  }

  expect(await color(formatAgents(0))).not.toBe('suggestion')
  expect(await color(ACTIVITY_GLYPH.done)).toBe('success')
  state.agents = [{ id: 'a1', type: 'x', status: 'running' }]
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
  expect(await color(formatAgents(1))).toBe('suggestion')
  expect(await color(ACTIVITY_GLYPH.working, true)).toBe('suggestion')
})

test('the language is told by the person\'s messages of the transcript, not by Claude\'s', async ($, on) => {
  const clock = mock.clock(on)
  session(on)
  on('session.messages', () => ({ value: [{ role: 'user', text: 'почини тест', toolUses: [] }, { role: 'assistant', text: 'I will fix the test right away', toolUses: [] }, { role: 'assistant', text: 'All of the tests pass now', toolUses: [] }] }) as never)
  await $.session.start(START_TERMINAL)
  await clock.advance(0)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe(russian.about)
  await ui.unmount()
})
