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
  first: (ran: string) => string
  left: (ran: string, usual: string, percent: number, left: string) => string
  over: (ran: string, usual: string, more: string) => string
  wrong: (why: string) => string
  silent: (span: string) => string
  suspicious: string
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
  first: 'Running for {ran}; no earlier run on record to compare with',
  left: 'Running for {ran}; earlier runs took ~{usual} ({percent}% of it), about {left} left',
  over: 'Running for {ran}; earlier runs took ~{usual}, this one is {more} longer',
  wrong: 'Looks wrong: {why}',
  silent: 'no new output for {span}',
  suspicious: 'the watcher found it suspicious',
  now: 'Now: {status}',
  ended: 'Ended well after {ran}',
  stopped: 'Stopped after {ran}',
  failed: 'Failed after {ran}',
  failedWith: 'Failed after {ran} ({detail})',
} as const satisfies Table

// The words of a table, English or a translation of it.
export const wordsOf = (table: Table): Words => {
  const say = (key: keyof typeof ENGLISH, values?: Record<string, string | number>): string => fill(table[key] ?? ENGLISH[key], values)

  return {
    about: say('about'),
    service: ran => say('service', { ran }),
    agent: ran => say('agent', { ran }),
    first: ran => say('first', { ran }),
    left: (ran, usual, percent, left) => say('left', { ran, usual, percent, left }),
    over: (ran, usual, more) => say('over', { ran, usual, more }),
    wrong: why => say('wrong', { why }),
    silent: span => say('silent', { span }),
    suspicious: say('suspicious'),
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
