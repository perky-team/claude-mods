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
  inText: { fiveHour: string; sevenDay: string }
  resets: (at: string) => string
  readAgo: (minutes: number) => string
  notRead: string
  context: (percent: string) => string
  contextOf: (percent: string, tokens: string, window: string) => string
  contextOfPoint: (percent: string, tokens: string, point: string, window: string, ofWindow: string) => string
  ahead: (points: number) => string
  under: (points: number) => string
  even: string
  plan: (limit: string, expected: number, used: number) => string
  lasts: string
  usedUp: (span: string) => string
  runsOut: (span: string, before: string) => string
  left: (span: string, at: string, limit: string) => string
  leftColors: string
  paceMark: string
  forecast: (percent: string) => string
  noCache: string
  cache: (share: string, read: string, written: string, uncached: string) => string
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
  fiveHourInText: '5-hour limit',
  sevenDayInText: 'weekly limit',
  resets: 'resets {at}',
  readAgo: 'read {minutes} min ago',
  notRead: 'not read in this session yet',
  context: 'Context {percent}',
  contextOf: 'Context {percent}: {tokens} of {window}',
  contextOfPoint: "Context {percent} of the auto-compact point: {tokens} of {point}\nThe model's window is {window} ({ofWindow} used); past the notches the conversation is compacted.",
  ahead: 'Pace: {points}% ahead of an even spend',
  under: 'Pace: {points}% under an even spend',
  even: 'Pace: on an even spend',
  plan: 'Spread evenly over the window, the {limit} would be at {expected}% by now; it is at {used}%.',
  lasts: 'At this rate it lasts until the reset.',
  usedUp: 'Used up; it frees at the reset in {span}.',
  runsOut: 'At this rate it runs out in {span}, {before} before the reset.',
  left: 'Resets in {span}, at {at}: the {limit} starts again from 0%.',
  leftColors: 'The time turns from red to green as the reset comes near.',
  paceMark: 'The notches mark where an even spend would stand by now; the fill is colored by the pace.',
  forecast: 'The faint run past the fill: about {percent} by the reset at this rate.',
  noCache: 'Prompt cache: no turn has ended yet in this session.',
  cache: "Prompt cache: {share} of the last turn's input came from the cache ({read} read, {written} written, {uncached} uncached).",
  cacheSession: 'This session: {share} ({read} of {total} input tokens).',
  cacheLow: 'Low means the cache lapsed (idle over 5 minutes, the model switched): the turn cost more.',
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
    inText: { fiveHour: say('fiveHourInText'), sevenDay: say('sevenDayInText') },
    resets: at => say('resets', { at }),
    readAgo: minutes => say('readAgo', { minutes }),
    notRead: say('notRead'),
    context: percent => say('context', { percent }),
    contextOf: (percent, tokens, window) => say('contextOf', { percent, tokens, window }),
    contextOfPoint: (percent, tokens, point, window, ofWindow) => say('contextOfPoint', { percent, tokens, point, window, ofWindow }),
    ahead: points => say('ahead', { points }),
    under: points => say('under', { points }),
    even: say('even'),
    plan: (limit, expected, used) => say('plan', { limit, expected, used }),
    lasts: say('lasts'),
    usedUp: span => say('usedUp', { span }),
    runsOut: (span, before) => say('runsOut', { span, before }),
    left: (span, at, limit) => say('left', { span, at, limit }),
    leftColors: say('leftColors'),
    paceMark: say('paceMark'),
    forecast: percent => say('forecast', { percent }),
    noCache: say('noCache'),
    cache: (share, read, written, uncached) => say('cache', { share, read, written, uncached }),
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
