import type { Cache, Compaction, Limit, Snapshot } from '../types'
import { ENGLISH_WORDS } from './words'
import type { Words } from './words'

export type { Cache, Compaction }

type Window = { kind: string; percentUsed: number; resetsAt?: string }
type Figures = { context: { percent?: number }; rateLimits: readonly Window[] }

// The engine hands a limit's use as a whole number with the fraction dropped
// (49 for 49.7), while the app's own usage panel shows the share rounded up
// (50): measured side by side, the panel stood one point higher each time. A
// whole number above zero is taken up one point to read as the panel does; a
// figure with a fraction, should the engine hand one, is kept as it comes.
export const panelPercent = (percentUsed: number): number =>
  Number.isInteger(percentUsed) && percentUsed > 0 && percentUsed < 100 ? percentUsed + 1 : percentUsed

const pick = (windows: readonly Window[], isIt: (kind: string) => boolean): Limit | null => {
  const found = windows.find(w => isIt(w.kind))

  if (!found) {
    return null
  }

  const shown = panelPercent(found.percentUsed)

  // A figure taken up a point stands for anything in the point below it: the
  // pace is reckoned from that point's middle, not from its top.
  return { percentUsed: shown, resetsAt: found.resetsAt ?? null, ...(shown !== found.percentUsed ? { estimate: shown - 0.5 } : {}) }
}

// The best guess of a limit's use, for the pace and what follows from it.
export const usedOf = (limit: Limit): number => limit.estimate ?? limit.percentUsed

// A reading counts as one of the limits only when it brings the 5-hour or the
// weekly window: other kinds (a spend limit) say nothing of these two.
export const toSnapshot = (figures: Figures, at: number): Snapshot => {
  const fiveHour = pick(figures.rateLimits, kind => kind === 'five_hour')
  const sevenDay = pick(figures.rateLimits, kind => kind === 'seven_day')

  return {
    contextPercent: figures.context.percent ?? null,
    fiveHour,
    sevenDay,
    limitsAt: fiveHour !== null || sevenDay !== null ? at : null,
  }
}

// The freshest limits any session read, kept in the mod's store, which every
// session of the account reads from disk: an idle session takes what an active
// one read, rather than its own old figures.
export type Shared = { fiveHour: Limit | null; sevenDay: Limit | null; at: number }

const isLimit = (value: unknown): value is Limit | null =>
  value === null ||
  (typeof value === 'object' &&
    typeof (value as Limit).percentUsed === 'number' &&
    (typeof (value as Limit).resetsAt === 'string' || (value as Limit).resetsAt === null))

export const readShared = (value: unknown): Shared | null => {
  const held = value as Partial<Shared> | null | undefined

  return held && typeof held.at === 'number' && isLimit(held.fiveHour ?? null) && isLimit(held.sevenDay ?? null)
    ? { fiveHour: held.fiveHour ?? null, sevenDay: held.sevenDay ?? null, at: held.at }
    : null
}

// The snapshot with the shared limits when they are the newer reading, window
// by window: a window the shared reading lacks keeps the session's own. A
// shared reading with neither window is no reading of the limits at all.
export const withShared = (snap: Snapshot, shared: Shared | null): Snapshot =>
  shared !== null &&
  (shared.fiveHour !== null || shared.sevenDay !== null) &&
  (snap.limitsAt === null || shared.at > snap.limitsAt)
    ? { ...snap, fiveHour: shared.fiveHour ?? snap.fiveHour, sevenDay: shared.sevenDay ?? snap.sevenDay, limitsAt: shared.at }
    : snap

// Limits are read from this session's own responses: past five minutes without
// one, what other sessions spent meanwhile is missing, and the row says so.
export const STALE_MS = 5 * 60 * 1000

export const isStale = (limitsAt: number | null, now: number): boolean =>
  limitsAt !== null && now - limitsAt > STALE_MS

// Limits a session holds from before it started (of its last response before
// a resume, say) were read at no known time: they are drawn faded until a
// reading of this session's, or a newer one from the store, replaces them.
export const isUnread = (snap: Snapshot): boolean =>
  snap.limitsAt === null && (snap.fiveHour !== null || snap.sevenDay !== null)

// Whether the limits are drawn faded: too old, or of an unknown age.
export const isFaded = (snap: Snapshot, now: number): boolean => isStale(snap.limitsAt, now) || isUnread(snap)

// The age of the limits, as a line of their tooltip: "Read 6 min ago".
export const ageLine = (limitsAt: number | null, now: number, words: Words = ENGLISH_WORDS): string => {
  const said = limitsAt === null ? words.notRead : words.readAgo(Math.floor((now - limitsAt) / 60000))

  return said.charAt(0).toUpperCase() + said.slice(1)
}

const two = (n: number) => String(n).padStart(2, '0')

// Local time and date of the reset: "18:40 22.11".
export const formatReset = (iso: string | null): string => {
  const at = iso === null ? NaN : Date.parse(iso)

  if (Number.isNaN(at)) {
    return ''
  }

  const d = new Date(at)

  return `${two(d.getHours())}:${two(d.getMinutes())} ${two(d.getDate())}.${two(d.getMonth() + 1)}`
}

// A limit's bar: wide enough for the percent, the pace and the time over it.
export const BAR_CELLS = 20
// The context's bar holds the percent alone: short, so the row fits a terminal.
export const CONTEXT_CELLS = 12

// How many of the bar's cells are filled; any use at all shows one cell.
export const filledCells = (percent: number | null, cells: number = BAR_CELLS): number => {
  if (percent === null || percent <= 0) {
    return 0
  }

  return Math.min(cells, Math.max(1, Math.round((percent / 100) * cells)))
}

// The bar's cells as runs of one look, with its figures written over them:
// the percent at the start, the pace in the middle, the time at the end, so
// the row keeps its width. `label` marks a figure's cells, `tag` which figure
// past the percent; `filled` whether a cell stands in the fill, `past` a cell
// past the mark, `ahead` a cell of the forecast past the fill, `notch` the
// cell of a mark.
export type BarRun = {
  text: string
  filled: boolean
  label: boolean
  tag?: 'pace' | 'left'
  past?: boolean
  ahead?: boolean
  notch?: boolean
}

// The cell a mark at `share` (0 to 1) of the bar stands in; none at either end.
const notchCell = (share: number | undefined, cells: number): number | null =>
  share === undefined || share <= 0 || share >= 1 ? null : Math.min(cells - 1, Math.floor(share * cells))

// `fillShare` (0 to 1) fills the bar apart from the figure written over it, and
// `mark` (0 to 1) is where the bar's cells turn to dots: the context's bar
// runs over the model's whole window, its figure and its mark are of the
// auto-compact point. A limit's bar has its `pace` mark (0 to 1, where an even
// spend stands by now), its `forecast` (0 to 1 and on, where the use stands
// at the reset), and its pace and time as `tags`. A mark is a notch, `│`, in
// its cell, unless a figure is there. A tag with no room clear of the others is
// left out. The bar has `cells` cells.
export const barRuns = (
  percent: number | null,
  fillShare?: number,
  mark?: number,
  { pace, forecast, tags = {}, cells = BAR_CELLS }: { pace?: number; forecast?: number; tags?: { pace?: string; left?: string }; cells?: number } = {},
): BarRun[] => {
  const filled = fillShare === undefined ? filledCells(percent, cells) : fillShare <= 0 ? 0 : Math.min(cells, Math.max(1, Math.round(fillShare * cells)))
  const markCell = mark === undefined ? cells : Math.round(mark * cells)
  const aheadCells = forecast === undefined || forecast <= 0 ? 0 : Math.min(cells, Math.max(1, Math.round(forecast * cells)))
  const notches = [notchCell(mark, cells), notchCell(pace, cells)]
  // What each cell has written over it, and of which figure.
  const written: ({ char: string; tag?: 'pace' | 'left' } | undefined)[] = Array.from({ length: cells }, () => undefined)
  const write = (text: string, from: number, tag?: 'pace' | 'left') => {
    const chars = [...text]

    if (from >= 0 && from + chars.length <= cells && chars.every((_, i) => written[from + i] === undefined && written[from + i - 1] === undefined && written[from + i + 1] === undefined)) {
      chars.forEach((char, i) => (written[from + i] = { char, ...(tag ? { tag } : {}) }))
    }
  }

  if (percent !== null) {
    write(formatPercent(percent), 0)
  }

  if (tags.left) {
    write(tags.left, cells - [...tags.left].length, 'left')
  }

  // The pace in the middle of the room the other two leave, a cell clear of each.
  if (tags.pace) {
    const first = written.findIndex(over => over === undefined) + 1
    const last = (tags.left ? written.findIndex(over => over?.tag === 'left') : cells + 1) - 2

    write(tags.pace, first + Math.floor((last - first + 1 - [...tags.pace].length) / 2), 'pace')
  }

  const runs: BarRun[] = []

  for (let i = 0; i < cells; i++) {
    const over = written[i]
    const inLabel = over !== undefined
    const notch = !inLabel && notches.includes(i)
    const past = !notch && i >= markCell && i >= filled && !inLabel
    const ahead = !notch && !inLabel && i >= filled && i < aheadCells
    const cell = {
      filled: i < filled,
      label: inLabel,
      ...(over?.tag ? { tag: over.tag } : {}),
      ...(past ? { past: true } : {}),
      ...(ahead ? { ahead: true } : {}),
      ...(notch ? { notch: true } : {}),
    }
    const char = over ? over.char : notch ? '│' : cell.filled ? '█' : ahead ? '▒' : past ? '·' : '░'
    const last = runs[runs.length - 1]

    if (
      last &&
      last.filled === cell.filled &&
      last.label === cell.label &&
      last.tag === cell.tag &&
      last.past === cell.past &&
      last.ahead === cell.ahead &&
      last.notch === cell.notch
    ) {
      last.text += char
    } else {
      runs.push({ text: char, ...cell })
    }
  }

  return runs
}

// How loud a figure is drawn, as theme keys.
export type Level = 'success' | 'warning' | 'error'

// By the figure as written: 69.5 reads "70%" and is amber.
export const barColor = (percent: number | null): Level => {
  const p = Math.round(percent ?? 0)

  return p >= 90 ? 'error' : p >= 70 ? 'warning' : 'success'
}

export const formatPercent = (percent: number | null): string =>
  percent === null ? '—' : `${Math.round(percent)}%`

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000

// How much of a window of `length` that ends at the reset has passed, 0 to 100.
export const windowElapsed = (limit: Limit | null, length: number, now: number): number | null => {
  const resetsAt = limit?.resetsAt ? Date.parse(limit.resetsAt) : NaN

  if (Number.isNaN(resetsAt)) {
    return null
  }

  return Math.min(100, Math.max(0, ((now - (resetsAt - length)) / length) * 100))
}

// A window whose reset has passed says nothing of the new one: its figures are
// the old window's until the next response brings a reading.
export const live = (limit: Limit | null, now: number): Limit | null => {
  const resetsAt = limit?.resetsAt ? Date.parse(limit.resetsAt) : NaN

  return !Number.isNaN(resetsAt) && resetsAt <= now ? null : limit
}

const MINUTE_MS = 60 * 1000

// Whole minutes left until the reset, rounded up; 0 once it has passed; null for no reset.
const minutesLeft = (limit: Limit | null, now: number): number | null => {
  const resetsAt = limit?.resetsAt ? Date.parse(limit.resetsAt) : NaN

  return Number.isNaN(resetsAt) ? null : Math.max(0, Math.ceil((resetsAt - now) / MINUTE_MS))
}

// Hours and minutes left: "04:55".
export const formatLeftHours = (limit: Limit | null, now: number): string => {
  const minutes = minutesLeft(limit, now)

  return minutes === null ? '' : `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`
}

// Days, hours and minutes left: "6:12:41".
export const formatLeftDays = (limit: Limit | null, now: number): string => {
  const minutes = minutesLeft(limit, now)

  if (minutes === null) {
    return ''
  }

  const hours = Math.floor(minutes / 60)

  return `${Math.floor(hours / 24)}:${two(hours % 24)}:${two(minutes % 60)}`
}

export type Pace = {
  // The share of the limit an even spend would have used by now, 0 to 100.
  expected: number
  // Used less expected, in points: above zero is ahead of the plan.
  delta: number
}

// An even plan spends 100% over the window of `length` that ends at the reset.
export const windowPace = (limit: Limit | null, length: number, now: number): Pace | null => {
  const expected = windowElapsed(limit, length, now)

  if (limit === null || expected === null) {
    return null
  }

  return { expected, delta: usedOf(limit) - expected }
}

// Too early in a window the rate so far says little: a forecast is drawn from
// this share of the window on, in percent.
export const FORECAST_FROM = 10

// Where the use stands at the reset if it goes on at the rate so far, in
// percent of the limit (above 100, it runs out first); null too early in the
// window to tell, or with nothing used.
export const forecastOf = (pace: Pace | null): number | null => {
  if (pace === null || pace.expected < FORECAST_FROM) {
    return null
  }

  const used = pace.expected + pace.delta

  return used <= 0 ? null : (used / pace.expected) * 100
}

// The time until the limit runs out at the rate so far, in ms, where that
// comes before the reset; null where it lasts, is used up already, or the
// forecast has nothing to go on. Only a pace the badge shows ahead runs out:
// one that reads "= 0%" lasts, as the badge and the fill say.
export const runsOutIn = (limit: Limit | null, length: number, now: number): number | null => {
  const pace = windowPace(limit, length, now)
  const forecast = forecastOf(pace)

  if (limit === null || pace === null || forecast === null || Math.round(pace.delta) <= 0 || usedOf(limit) >= 100) {
    return null
  }

  const used = usedOf(limit)
  const elapsed = (pace.expected / 100) * length

  return ((100 - used) / used) * elapsed
}

// A span as the time left is written: "00:52" for the 5-hour window, "1:02:10" for the week.
export const formatSpanHours = (ms: number): string => {
  const minutes = Math.max(0, Math.ceil(ms / MINUTE_MS))

  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`
}

export const formatSpanDays = (ms: number): string => {
  const minutes = Math.max(0, Math.ceil(ms / MINUTE_MS))
  const hours = Math.floor(minutes / 60)

  return `${Math.floor(hours / 24)}:${two(hours % 24)}:${two(minutes % 60)}`
}

export const formatPace = (pace: Pace): string => {
  const points = Math.round(pace.delta)

  if (points === 0) {
    return '= 0%'
  }

  return points > 0 ? `▲ +${points}%` : `▼ −${-points}%`
}

// A limit's fill is colored by its pace, as the badge is; with no pace, and
// on the context's bar, by the figure.
export const fillColor = (percent: number | null, pace: Pace | null): Level =>
  pace === null ? barColor(percent) : paceColor(pace)

export const paceColor = (pace: Pace): Level => {
  const points = Math.round(pace.delta)

  return points >= 10 ? 'error' : points > 0 ? 'warning' : 'success'
}

// A span of time in words: "2h 10m", "3d 4h", "45m".
export const formatSpan = (ms: number, { units }: Words = ENGLISH_WORDS): string => {
  const minutes = Math.max(0, Math.ceil(ms / MINUTE_MS))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60

  if (days > 0) {
    return hours > 0 ? `${days}${units.day} ${hours}${units.hour}` : `${days}${units.day}`
  }

  return hours > 0 ? `${hours}${units.hour} ${two(mins)}${units.minute}` : `${mins}${units.minute}`
}

// A tooltip: a name, then its facts as a list, a line each.
export const listed = (name: string, facts: readonly string[]): string => [name, ...facts.map(fact => `• ${fact}`)].join('\n')

const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

// What a limit's bar says to a pointer resting anywhere on it: how much is
// used, how that stands to an even spend, what comes of it at the rate so
// far, what rate would last, and when the limit resets. The rates are by the
// hour for a window of hours, by the day for one of days.
export const limitFacts = (limit: Limit | null, length: number, now: number, words: Words = ENGLISH_WORDS): string[] => {
  if (limit === null) {
    return []
  }

  const shown = Math.round(limit.percentUsed)
  const facts = [words.used(shown, Math.max(0, 100 - shown))]
  const pace = windowPace(limit, length, now)
  const resetsAt = limit.resetsAt ? Date.parse(limit.resetsAt) : NaN

  if (pace === null || Number.isNaN(resetsAt)) {
    return facts
  }

  const points = Math.round(pace.delta)
  const expected = Math.round(pace.expected)
  const used = usedOf(limit)
  const ahead = resetsAt - now
  const isEarly = pace.expected < FORECAST_FROM
  const runsOut = runsOutIn(limit, length, now)

  facts.push(points > 0 ? words.ahead(points, expected) : points < 0 ? words.under(-points, expected) : words.even(expected))

  if (used >= 100) {
    facts.push(words.usedUp)
  } else {
    if (runsOut !== null) {
      // Both spans in the whole minutes the bar and the reset show, so the
      // two add up to the time to the reset.
      const run = Math.ceil(runsOut / MINUTE_MS)
      const all = Math.ceil(ahead / MINUTE_MS)

      facts.push(words.runsOut(formatSpan(run * MINUTE_MS, words), formatReset(new Date(now + runsOut).toISOString()), formatSpan((all - run) * MINUTE_MS, words)))
    } else {
      facts.push(isEarly ? words.tooEarly : words.lasts(formatPercent(Math.min(100, forecastOf(pace) ?? 0))))
    }

    const [unit, rate] = length >= DAY_MS ? [DAY_MS, words.rate.day] : [HOUR_MS, words.rate.hour]
    const most = ((100 - used) / ahead) * unit
    const soFar = (used / ((pace.expected / 100) * length)) * unit
    // The most is rounded down: a limit about to run out would else read the
    // same rate for both.
    const said = (percent: number, round: (n: number) => number) => rate(String(percent < 10 ? round(percent * 10) / 10 : round(percent)))

    // Near the reset any rate lasts: more than the whole limit in one unit
    // is no advice.
    if (most < 100) {
      facts.push(isEarly ? words.budget(said(most, Math.floor)) : words.budgetSoFar(said(most, Math.floor), said(soFar, Math.round)))
    }
  }

  facts.push(words.left(formatSpan(ahead, words), formatReset(limit.resetsAt)))

  return facts
}

export const NO_CACHE: Cache = { read: 0, write: 0, plain: 0 }

type CacheUsage = { input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }

export const cacheOf = (usage: CacheUsage): Cache => ({
  read: usage.cache_read_input_tokens,
  write: usage.cache_creation_input_tokens,
  plain: usage.input_tokens,
})

export const addCache = (a: Cache, b: Cache): Cache => ({ read: a.read + b.read, write: a.write + b.write, plain: a.plain + b.plain })

const cacheTotal = (c: Cache): number => c.read + c.write + c.plain

// The share of the input the cache served, 0 to 100; null with no input.
export const cacheShare = (c: Cache | null): number | null =>
  c === null || cacheTotal(c) === 0 ? null : (c.read / cacheTotal(c)) * 100

// Most of a turn's input is the conversation so far, which the cache holds:
// a low share means it lapsed and the turn paid for it again.
export const cacheColor = (share: number): Level => (share >= 80 ? 'success' : share >= 50 ? 'warning' : 'error')

// A count of tokens as people say it: "950", "9K", "188K", "2.1M". A count
// that rounds to a thousand thousands is written in millions: "1M", not "1000K".
export const formatTokens = (n: number): string =>
  Math.round(n / 1000) >= 1000
    ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
    : n >= 1000
      ? `${Math.round(n / 1000)}K`
      : String(n)

// The context bar: of the auto-compact point where it comes before the end of
// the model's window, as the app's own context indicator counts it; the bar
// still spans the whole window, with a mark where the conversation would be
// compacted. Without the engine's breakdown, the share of the window alone.
export type ContextFigures = { percent: number | null; fillShare?: number; mark?: number; title: string }

export const contextFigures = (contextPercent: number | null, compaction: Compaction | null | undefined, words: Words = ENGLISH_WORDS): ContextFigures => {
  if (!compaction || compaction.window <= 0 || compaction.at <= 0) {
    return { percent: contextPercent, title: listed(words.context, contextPercent === null ? [] : [words.contextUsed(formatPercent(contextPercent))]) }
  }

  const { tokens, at, window } = compaction
  const ofWindow = (tokens / window) * 100

  if (at >= window) {
    return { percent: ofWindow, title: listed(words.context, [words.contextOf(formatPercent(ofWindow), formatTokens(tokens), formatTokens(window))]) }
  }

  const ofPoint = (tokens / at) * 100

  return {
    percent: ofPoint,
    fillShare: Math.min(1, tokens / window),
    mark: at / window,
    title: listed(words.context, [
      words.contextOfPoint(formatPercent(ofPoint), formatTokens(tokens), formatTokens(at)),
      words.contextLeft(formatTokens(Math.max(0, at - tokens))),
      words.contextWindow(formatTokens(window), formatPercent(ofWindow)),
    ]),
  }
}

export const CACHE_GLYPH = '⛁'

export const cacheTitle = (last: Cache | null, session: Cache, words: Words = ENGLISH_WORDS): string => {
  const share = cacheShare(last)
  const whole = cacheShare(session)

  if (last === null || share === null) {
    return words.noCache
  }

  return [
    words.cache(formatPercent(share), formatTokens(last.read), formatTokens(last.write), formatTokens(last.plain)),
    ...(whole === null ? [] : [words.cacheSession(formatPercent(whole), formatTokens(session.read), formatTokens(cacheTotal(session)))]),
    words.cacheLow,
  ].join('\n')
}

// The statuses of an agent that is still at work, or about to be.
const ACTIVE: readonly string[] = ['pending', 'running', 'waiting']

export const countActive = (agents: readonly { status: string }[]): number =>
  agents.filter(agent => ACTIVE.includes(agent.status)).length

// Written at zero too, so the line keeps its shape when agents come and go.
// The glyph stands for the agent where no picture draws one.
export const formatAgents = (count: number): string => `◉ ${count}`

export const formatCommands = (count: number): string => `▣ ${count}`

// A timer the session starts for its own pacing is not work in the background.
export const isTimer = (command: string): boolean => /^\s*sleep\s+[\d.]+[smhd]?\s*$/.test(command)

// Every task a prompt of notices reports ended: the engine may join several.
export const endedTasks = (text: string): string[] =>
  [...text.matchAll(/<task-id>([^<]+)<\/task-id>/g)].map(found => found[1]!.trim()).filter(Boolean)

// The mobile app has no pointer to rest on a part: a button opens these lines.
export const EXPLAIN_GLYPH = 'ⓘ'

// Whether the session is at work: a turn under way, or agents or commands of
// its own still running in the background. Read from the session itself, not
// from anything the model writes.
export type Activity = 'working' | 'done'

export const activityOf = (isTurn: boolean, agents: number, commands: number): Activity =>
  isTurn || agents > 0 || commands > 0 ? 'working' : 'done'

// At the row's start in a terminal: which mod the row is of.
export const MARK_GLYPH = '◔'

// The terminal's glyph for it.
export const ACTIVITY_GLYPH: Record<Activity, string> = { working: '◌', done: '✓' }
