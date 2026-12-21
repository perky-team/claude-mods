// The language a person writes in, as a small model names it from their latest
// messages, and the mod's own words put into it once and kept for every
// session. The same file in each mod of this marketplace but for the mod's name.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { scriptOf } from './language'
import { readSamples } from './samples'

// The mod's words by name: English templates, or a language's translation of
// them. A `{name}` in one is filled in where it is said.
export type Table = Readonly<Record<string, string>>

// The language the words are in, as a BCP 47 code and its English name (empty
// until one is named), and their table; null while they are the English ones.
const speech = atom({ plugin: 'message-band', key: 'speech' } as const, { code: 'en', name: '', table: null })

// The language last named, with the alphabet of the messages it was named by
// and how many times it was taken since.
const LANGUAGE = 'language'
// The translations made: by code, each with the hash of the English it is of.
const TABLES = 'tables'
// How many languages' tables are kept.
const KEPT = 6
// A language is named again after this many messages in the same alphabet: a
// change between two languages that share one is caught then.
const LOOK_EVERY = 8
// A translation that failed is not asked for again sooner.
const RETRY_MS = 10 * 60 * 1000
const MODEL = 'haiku'
const TIMEOUT_MS = 30 * 1000

export const fill = (template: string, values: Readonly<Record<string, string | number>> = {}): string =>
  template.replace(/\{(\w+)\}/g, (hole, name: string) => (name in values ? String(values[name]) : hole))

// The placeholders of a text, in order of their names.
const holesOf = (text: string): string => (text.match(/\{\w+\}/g) ?? []).sort().join(' ')

// A short hash of a text: a translation of other English is not taken.
export const hashOf = (text: string): string => {
  let hash = 5381

  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  }

  return (hash >>> 0).toString(36)
}

const objectIn = (reply: string): Record<string, unknown> | null => {
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')

  if (start < 0 || end <= start) {
    return null
  }

  try {
    const value: unknown = JSON.parse(reply.slice(start, end + 1))

    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export const isEnglish = (code: string): boolean => code.split('-')[0]!.toLowerCase() === 'en'

// A language as the model names it: a BCP 47 code and the language's name in
// English. Null for anything else.
export const languageIn = (reply: string): { code: string; name: string } | null => {
  const found = objectIn(reply)
  const code = typeof found?.code === 'string' ? found.code.trim() : ''
  const name = typeof found?.name === 'string' ? found.name.trim() : ''

  return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(code) && name !== '' && name.length <= 40 ? { code: code.toLowerCase(), name } : null
}

// A translation as the model gives it: every key of the English, each a text
// with the same placeholders. Null when one is missing or changed.
export const tableIn = (reply: string, english: Table): Table | null => {
  const found = objectIn(reply)

  if (found === null) {
    return null
  }

  const table: Record<string, string> = {}

  for (const [key, text] of Object.entries(english)) {
    const said = found[key]

    if (typeof said !== 'string' || said.trim() === '' || holesOf(said) !== holesOf(text)) {
      return null
    }

    table[key] = said
  }

  return table
}

export const NAME_SYSTEM = [
  'You name the language a person writes in, from the starts of their latest messages.',
  'Names, commands, file paths and code inside a message do not count: go by the words around them.',
  'Answer with one JSON object and nothing else: {"code": string, "name": string}.',
  '"code": the BCP 47 code of the language most of the messages are in, such as "en", "ru", "uk", "es", "pt-BR", "zh-Hans".',
  '"name": the name of that language in English.',
].join('\n')

export const translateSystem = (name: string): string =>
  [
    `You translate the texts a plugin for Claude Code shows into ${name}.`,
    'You are given one JSON object of texts by key. Answer with one JSON object and nothing else: the same keys, each text translated.',
    'Keep each {placeholder} exactly as it is, in braces, and put it where the sentence needs it. Keep line breaks, symbols, emoji and the separators "·" and ":".',
    'Keep untranslated: the names message-band, usage-band and task-watch, Claude, and commands such as /compact.',
    'Keep each text as short as the English one: they stand in tooltips and short notices. A one-letter unit such as "d", "h" or "m" stays one or two letters.',
  ].join('\n')

// The words to say things with: the translation in force, or the English.
export async function readTable($: EngineInterface, english: Table): Promise<Table> {
  return (await read($, speech)).table ?? english
}

// The language in force, as a BCP 47 code.
export async function readCode($: EngineInterface): Promise<string> {
  return (await read($, speech)).code
}

// The language in force, by code and English name: what else the mod writes
// for the person (a menu, a model's lines) is put into it, so one naming of the
// language serves all of the mod's words. Null until one is named.
export async function readLanguage($: EngineInterface): Promise<{ code: string; name: string } | null> {
  const { code, name } = await read($, speech)

  // A value an earlier version kept has no name.
  return name === '' ? null : { code, name: name ?? (isEnglish(code) ? 'English' : code) }
}

let asking = false
let isAskedAgain = false
const failedAt = new Map<string, number>()

type Named = { code: string; name: string; script: string; since: number }

const namedOf = (value: unknown): Named | null => {
  const named = value as Partial<Named> | null | undefined

  return typeof named?.code === 'string' && typeof named.name === 'string' && typeof named.script === 'string' && typeof named.since === 'number'
    ? (named as Named)
    : null
}

// The language of the person's messages: the one last named while they keep
// to its alphabet, else as the model names it now. Null when it cannot be told.
async function nameLanguage($: EngineInterface): Promise<{ code: string; name: string } | null> {
  const samples = await readSamples($)

  if (samples.length === 0) {
    return null
  }

  const script = scriptOf(samples.join(' '))
  const kept = namedOf(await $.store.get(LANGUAGE).catch(() => null))

  if (kept !== null && kept.script === script && kept.since < LOOK_EVERY) {
    await $.store.set(LANGUAGE, { ...kept, since: kept.since + 1 }).catch(() => undefined)

    return kept
  }

  const reply = await $.model.complete({
    model: MODEL,
    system: NAME_SYSTEM,
    prompt: samples.map(text => `«${text}»`).join('\n'),
    maxTokens: 60,
    timeoutMs: TIMEOUT_MS,
  })
  const named = reply.isAnswered ? languageIn(reply.text) : null

  if (named !== null) {
    await $.store.set(LANGUAGE, { ...named, script, since: 0 }).catch(() => undefined)
  }

  return named
}

type Kept = Readonly<Record<string, { of: string; table: Table; at: number }>>

// The words in a language: the translation kept for this English, else one
// asked for now. Null when there is none to be had.
async function tableFor($: EngineInterface, code: string, name: string, english: Table): Promise<Table | null> {
  const of = hashOf(JSON.stringify(english))
  const stored: unknown = await $.store.get(TABLES).catch(() => null)
  const kept: Kept = typeof stored === 'object' && stored !== null ? (stored as Kept) : {}
  const found = kept[code]

  if (found?.of === of && tableIn(JSON.stringify(found.table), english) !== null) {
    return found.table
  }

  const now = await $.clock.now()

  if (now - (failedAt.get(code) ?? -Infinity) < RETRY_MS) {
    return null
  }

  const text = JSON.stringify(english)
  const reply = await $.model.complete({
    model: MODEL,
    system: translateSystem(name),
    prompt: text,
    maxTokens: 400 + text.length * 2,
    timeoutMs: TIMEOUT_MS,
  })
  const table = reply.isAnswered ? tableIn(reply.text, english) : null

  if (table === null) {
    failedAt.set(code, now)

    return null
  }

  // The languages used last stay; the oldest goes.
  const all = Object.entries({ ...kept, [code]: { of, table, at: now } })
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, KEPT)

  await $.store.set(TABLES, Object.fromEntries(all)).catch(() => undefined)

  return table
}

// The words follow the language: of the messages, or the one the person set
// (a name or a code; `auto` goes by the messages). Called after the samples
// change; a call while one runs is taken up once it ends.
export async function learnLanguage($: EngineInterface, english: Table, option = 'auto'): Promise<void> {
  if (asking) {
    isAskedAgain = true

    return
  }

  asking = true

  try {
    const set = option.trim()
    const named = set === '' || set.toLowerCase() === 'auto' ? await nameLanguage($) : { code: set.toLowerCase(), name: set }

    if (named === null) {
      return
    }

    if (isEnglish(named.code) || /^english$/i.test(named.name)) {
      await update($, speech, () => ({ code: 'en', name: 'English', table: null }))

      return
    }

    const table = await tableFor($, named.code, named.name, english)

    // Without a translation the words stay as they were.
    if (table !== null) {
      await update($, speech, () => ({ code: named.code, name: named.name, table }))
    }
  } catch {
    // No model to ask: the words stay as they were.
  } finally {
    asking = false
  }

  if (isAskedAgain) {
    isAskedAgain = false
    await learnLanguage($, english, option)
  }
}
