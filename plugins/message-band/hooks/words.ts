// What the mod says itself, in the language the person writes in.
import type { EngineInterface } from 'claude-code'

import { fill, learnLanguage, readTable } from './speech'
import type { Table } from './speech'

export type Words = {
  // What the row is, for the tooltip of its mark.
  about: string
  // What each button of the row does: the app gives a button no tooltip.
  // Before what a quick message does.
  twice: (does: string) => string
  sends: (text: string) => string
  runs: (command: string) => string
  // The second line of a quick button's card, under its text.
  toSend: string
  toRun: string
  drafts: string
  pin: string
  saved: string
  notKept: string
  emptyBox: string
  notPutBack: (why: string) => string
  notTaken: (why: string) => string
  sent: (text: string) => string
  notSent: (why: string) => string
  notRun: (why: string) => string
  willRun: (command: string) => string
  compactQueued: string
  compactRuns: string
  notCompacted: (why: string) => string
}

// The English, as templates: what a small model puts into the person's
// language once, and the words while there is no translation.
export const ENGLISH = {
  about: 'message-band: your last message, drafts and quick messages',
  twice: 'press twice: {does}',
  sends: 'sends “{text}”',
  runs: 'runs {command}',
  toSend: 'Press twice to send',
  toRun: 'Press twice to run',
  drafts: 'sets the text of the prompt box aside, and puts it back',
  pin: 'your last messages in full',
  saved: 'Saved for later',
  notKept: 'The drafts could not be written to disk: they are kept until this session closes',
  emptyBox: 'The prompt box is empty: nothing to set aside',
  notPutBack: 'The prompt box did not take the draft: {why}',
  notTaken: 'The draft was left in the prompt box: {why}',
  sent: 'Sent: {text}',
  notSent: 'Not sent: {why}',
  notRun: 'Not run: {why}',
  willRun: '{command} will run when this turn ends',
  compactQueued: 'Compaction will run when this turn ends',
  compactRuns: 'Compacting the conversation…',
  notCompacted: 'Not compacted: {why}',
} as const satisfies Table

// The words of a table, English or a translation of it.
export const wordsOf = (table: Table): Words => {
  const say = (key: keyof typeof ENGLISH, values?: Record<string, string | number>): string => fill(table[key] ?? ENGLISH[key], values)

  return {
    about: say('about'),
    twice: does => say('twice', { does }),
    sends: text => say('sends', { text }),
    runs: command => say('runs', { command }),
    toSend: say('toSend'),
    toRun: say('toRun'),
    drafts: say('drafts'),
    pin: say('pin'),
    saved: say('saved'),
    notKept: say('notKept'),
    emptyBox: say('emptyBox'),
    notPutBack: why => say('notPutBack', { why }),
    notTaken: why => say('notTaken', { why }),
    sent: text => say('sent', { text }),
    notSent: why => say('notSent', { why }),
    notRun: why => say('notRun', { why }),
    willRun: command => say('willRun', { command }),
    compactQueued: say('compactQueued'),
    compactRuns: say('compactRuns'),
    notCompacted: why => say('notCompacted', { why }),
  }
}

// The words in the language in force.
export async function wordsFor($: EngineInterface): Promise<Words> {
  return wordsOf(await readTable($, ENGLISH))
}

// The words follow the language of the person's messages.
export async function learnWords($: EngineInterface): Promise<void> {
  await learnLanguage($, ENGLISH)
}
