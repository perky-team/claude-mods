// What the mod says itself, for the pointer's tooltips, in the language the
// statuses are in: the one set, or that of the person's messages.
import type { EngineInterface } from 'claude-code'

import { fill, learnLanguage, readTable } from './speech'
import type { Table } from './speech'

export type Words = {
  // What the rows are, for the tooltip of their mark.
  about: string
  service: (ran: string) => string
  agent: (ran: string) => string
  running: (ran: string) => string
  first: string
  left: (usual: string, percent: number, left: string) => string
  over: (usual: string, more: string) => string
  output: string
  wrong: (why: string) => string
  silent: (span: string) => string
  suspicious: string
  // In the row, a word or two each.
  queued: string
  waits: string
  // In the tooltip.
  atQueue: string
  atWait: string
  atWork: string
  now: (status: string) => string
  ended: (ran: string) => string
  stopped: (ran: string) => string
  failed: (ran: string, detail: string) => string
}

// The English, as templates: what a small model puts into the person's
// language once, and the words while there is no translation.
export const ENGLISH = {
  about: 'task-watch: what the background commands and agents are doing now',
  service: 'Service, meant to keep running: up for {ran}',
  agent: 'Agent at work for {ran}',
  running: 'Running for {ran}',
  first: 'No earlier run on record to compare with',
  left: 'Earlier runs took ~{usual}: {percent}% of it by now, about {left} left',
  over: 'Earlier runs took ~{usual}: this one is {more} longer',
  output: 'The end of the output:',
  wrong: 'Looks wrong: {why}',
  silent: 'no new output for {span}',
  suspicious: 'the watcher found it suspicious',
  queued: 'in a queue',
  waits: 'waiting',
  atQueue: 'Stands in a queue: another process holds the lock it needs',
  atWait: 'Waits for something elsewhere, such as a run in CI, and checks on it from time to time',
  atWork: 'At work: its processes use the processor',
  now: 'Now: {status}',
  ended: 'Finished without errors, it took {ran}',
  stopped: 'Stopped, it ran for {ran}',
  failed: 'Failed, it ran for {ran}',
  failedWith: 'Failed ({detail}), it ran for {ran}',
} as const satisfies Table

// The words of a table, English or a translation of it.
export const wordsOf = (table: Table): Words => {
  const say = (key: keyof typeof ENGLISH, values?: Record<string, string | number>): string => fill(table[key] ?? ENGLISH[key], values)

  return {
    about: say('about'),
    service: ran => say('service', { ran }),
    agent: ran => say('agent', { ran }),
    running: ran => say('running', { ran }),
    first: say('first'),
    left: (usual, percent, left) => say('left', { usual, percent, left }),
    over: (usual, more) => say('over', { usual, more }),
    output: say('output'),
    wrong: why => say('wrong', { why }),
    silent: span => say('silent', { span }),
    suspicious: say('suspicious'),
    queued: say('queued'),
    waits: say('waits'),
    atQueue: say('atQueue'),
    atWait: say('atWait'),
    atWork: say('atWork'),
    now: status => say('now', { status }),
    ended: ran => say('ended', { ran }),
    stopped: ran => say('stopped', { ran }),
    failed: (ran, detail) => (detail ? say('failedWith', { ran, detail }) : say('failed', { ran })),
  }
}

export const ENGLISH_WORDS = wordsOf(ENGLISH)

// The words in the language in force.
export async function wordsFor($: EngineInterface): Promise<Words> {
  return wordsOf(await readTable($, ENGLISH))
}

// The words follow the `language` option: a name or a code, or with `auto`
// the language of the person's messages.
export async function learnWords($: EngineInterface, option: string): Promise<void> {
  await learnLanguage($, ENGLISH, option)
}
