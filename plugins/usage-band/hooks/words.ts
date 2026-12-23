// What the band says in its tooltips, and in the lines the mobile app opens, in
// the language the person writes in.
import type { EngineInterface } from 'claude-code'

import { fill, learnLanguage, readTable } from './speech'
import type { Table } from './speech'

export type Words = {
  // What the row shows, for the tooltip of its mark.
  about: string
  working: string
  done: string
  // Days, hours and minutes, as short as the language has them.
  units: { day: string; hour: string; minute: string }
  // Each limit as a title, and inside a sentence.
  fiveHour: string
  sevenDay: string
  readAgo: (minutes: number) => string
  notRead: string
  context: string
  contextUsed: (percent: string) => string
  contextOf: (percent: string, tokens: string, window: string) => string
  contextOfPoint: (percent: string, tokens: string, point: string) => string
  contextLeft: (tokens: string) => string
  contextWindow: (window: string, percent: string) => string
  // The facts of a limit, a line each.
  used: (percent: number, left: number) => string
  ahead: (points: number, expected: number) => string
  under: (points: number, expected: number) => string
  even: (expected: number) => string
  tooEarly: string
  lasts: (percent: string) => string
  usedUp: string
  runsOut: (span: string, at: string, before: string) => string
  // A rate of spend, in percent of the limit by the hour or by the day.
  rate: { hour: (percent: string) => string; day: (percent: string) => string }
  budget: (rate: string) => string
  budgetSoFar: (rate: string, soFar: string) => string
  left: (span: string, at: string) => string
  marks: string
  cacheName: string
  noCache: string
  cache: (share: string) => string
  cacheParts: (read: string, written: string, uncached: string) => string
  cacheSession: (share: string, read: string, total: string) => string
  cacheLow: string
  agents: (count: number) => string
  commands: (count: number) => string
  // The mobile app's own lines.
  howFull: string
  signs: string
}

// The English, as templates: what a small model puts into the person's
// language once, and the words while there is no translation.
export const ENGLISH = {
  about: 'usage-band: how full the context is, and how much of your limits is used',
  working: 'Working',
  done: 'Done: no turn, agent or command is running',
  day: 'd',
  hour: 'h',
  minute: 'm',
  fiveHour: '5-hour limit',
  sevenDay: 'Weekly limit',
  readAgo: 'read {minutes} min ago',
  notRead: 'not read in this session yet',
  context: 'Context',
  contextUsed: 'Used: {percent}',
  contextOf: 'Used: {percent}, {tokens} of {window}',
  contextOfPoint: 'Used: {percent} of the auto-compact point, {tokens} of {point}',
  contextLeft: 'Left until the conversation is compacted (the notches): {tokens}',
  contextWindow: "The model's window: {window}, {percent} used",
  used: 'Used: {percent}%, {left}% left',
  ahead: 'Pace: {points}% ahead of an even spend ({expected}% by now)',
  under: 'Pace: {points}% under an even spend ({expected}% by now)',
  even: 'Pace: on an even spend ({expected}% by now)',
  tooEarly: 'At this rate: too early in the window to tell',
  lasts: 'At this rate: lasts, about {percent} used by the reset',
  usedUp: 'Used up: nothing left until the reset',
  runsOut: 'At this rate: runs out in {span}, at {at}, {before} before the reset',
  perHour: '{percent}% an hour',
  perDay: '{percent}% a day',
  budget: 'To last until the reset: at most {rate}',
  budgetSoFar: 'To last until the reset: at most {rate}; so far {soFar}',
  left: 'Resets in {span}, at {at}',
  marks: 'On the bar: notches for an even spend by now, a faint run for the forecast, the color for the pace',
  cacheName: 'Prompt cache',
  noCache: 'No turn has ended yet in this session',
  cache: 'Last turn: {share} of the input came from the cache',
  cacheParts: 'Its tokens: {read} read, {written} written, {uncached} uncached',
  cacheSession: 'This session: {share}, {read} of {total} input tokens',
  cacheLow: 'A low share means the cache lapsed (idle over 5 minutes, the model switched): the turn cost more',
  agents: 'Agents at work: {count}',
  commands: 'Background commands: {count}',
  howFull: 'how full this conversation is.',
  signs: 'check: idle, turning arc: working · cylinder: prompt cache · robot: agents at work · terminal: background commands',
} as const satisfies Table

// The words of a table, English or a translation of it.
export const wordsOf = (table: Table): Words => {
  const say = (key: keyof typeof ENGLISH, values?: Record<string, string | number>): string => fill(table[key] ?? ENGLISH[key], values)

  return {
    about: say('about'),
    working: say('working'),
    done: say('done'),
    units: { day: say('day'), hour: say('hour'), minute: say('minute') },
    fiveHour: say('fiveHour'),
    sevenDay: say('sevenDay'),
    readAgo: minutes => say('readAgo', { minutes }),
    notRead: say('notRead'),
    context: say('context'),
    contextUsed: percent => say('contextUsed', { percent }),
    contextOf: (percent, tokens, window) => say('contextOf', { percent, tokens, window }),
    contextOfPoint: (percent, tokens, point) => say('contextOfPoint', { percent, tokens, point }),
    contextLeft: tokens => say('contextLeft', { tokens }),
    contextWindow: (window, percent) => say('contextWindow', { window, percent }),
    used: (percent, left) => say('used', { percent, left }),
    ahead: (points, expected) => say('ahead', { points, expected }),
    under: (points, expected) => say('under', { points, expected }),
    even: expected => say('even', { expected }),
    tooEarly: say('tooEarly'),
    lasts: percent => say('lasts', { percent }),
    usedUp: say('usedUp'),
    runsOut: (span, at, before) => say('runsOut', { span, at, before }),
    rate: { hour: percent => say('perHour', { percent }), day: percent => say('perDay', { percent }) },
    budget: rate => say('budget', { rate }),
    budgetSoFar: (rate, soFar) => say('budgetSoFar', { rate, soFar }),
    left: (span, at) => say('left', { span, at }),
    marks: say('marks'),
    cacheName: say('cacheName'),
    noCache: say('noCache'),
    cache: share => say('cache', { share }),
    cacheParts: (read, written, uncached) => say('cacheParts', { read, written, uncached }),
    cacheSession: (share, read, total) => say('cacheSession', { share, read, total }),
    cacheLow: say('cacheLow'),
    agents: count => say('agents', { count }),
    commands: count => say('commands', { count }),
    howFull: say('howFull'),
    signs: say('signs'),
  }
}

export const ENGLISH_WORDS = wordsOf(ENGLISH)

// The words in the language in force.
export async function wordsFor($: EngineInterface): Promise<Words> {
  return wordsOf(await readTable($, ENGLISH))
}

// The words follow the language of the person's messages.
export async function learnWords($: EngineInterface): Promise<void> {
  await learnLanguage($, ENGLISH)
}
