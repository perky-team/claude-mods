// The quick messages, each a button of the row: short texts the person sends
// with two presses, put into the language they write in.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { QuickItem } from '../types'
import { AGAIN_GLYPH } from './icons'
import { noteOf, oneLine } from './logic'
import { ownWords } from './language'
import { noteAsk } from './recent'
import { loadSamples, remember } from './samples'
import { isEnglish, readLanguage } from './speech'
import { learnWords, wordsFor } from './words'

export const QUICK_DEFAULT =
  '📊 Status = Brief status. Ask me your questions if you have any, and suggest what to do next; 💡 Simpler = Explain it briefly and more simply; ▶️ Go = Do it'

// The same three in Russian, as they were first asked for: a small model has
// "Сделай это" for the last. English needs none, any other language is asked for.
const RUSSIAN = [
  { label: 'Статус', text: 'Краткий статус. Задай вопросы, если они есть, и предложи, что делать дальше' },
  { label: 'Проще', text: 'Объясни кратко и проще' },
  { label: 'Делай', text: 'Делай' },
]

// A button as wide as a long message would push the others off the row.
const LABEL_LIMIT = 30

// `📊 Status`: an emoji before the name is the button's icon, kept apart so a
// translation neither drops nor changes it. A desktop's button takes no color;
// an emoji brings its own.
const ICON = /^(\p{RI}\p{RI}|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{EMod}?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*(\S.*)$/u

const iconedName = (name: string): { label: string; icon?: string } => {
  const found = ICON.exec(name)

  return found ? { icon: found[1]!, label: found[2]! } : { label: name }
}

// What the button shows: its icon alone, so several fit in the row, or its name
// where it has none.
export const buttonLabel = (item: QuickItem): string => item.icon ?? item.label

// After the first press another icon stands in its place. A name stays, so the
// button does not shrink from under the pointer.
export const armedLabel = (item: QuickItem): string => (item.icon ? AGAIN_GLYPH : `${AGAIN_GLYPH} ${item.label}`)

// The option's items, a semicolon between them, each `name =
// message`: the button's label and what it sends. A message with no name is its own. The
// equals sign counts with spaces around it, so one inside a message stays.
export const quickItems = (option: unknown): QuickItem[] => {
  const items = new Map<string, QuickItem>()

  for (const part of (typeof option === 'string' ? option : QUICK_DEFAULT).split(';')) {
    const line = part.replace(/\s+/g, ' ').trim()
    const at = line.indexOf(' = ')
    const text = oneLine(at < 0 ? line : line.slice(at + 3), 300)
    const name = at < 0 ? { label: text } : iconedName(line.slice(0, at).trim())
    const label = oneLine(name.label, LABEL_LIMIT)

    if (text !== '' && label !== '' && !items.has(text)) {
      items.set(text, { ...name, label, text })
    }
  }

  return [...items.values()]
}

// A slash command an item runs; null for a message.
export const commandOf = (text: string): { command: string; args: string } | null => {
  const found = /^\/(\S+)\s*(.*)$/.exec(text)

  return found ? { command: found[1]!, args: found[2]! } : null
}

// Into the language the mod's words are in: the language is named once, for
// all of them (speech.ts), not again by each request.
export const buttonsSystem = (name: string): string =>
  [
    `You put buttons of a chat into ${name}. Each has a "label", its name, and a "text", the message it sends.`,
    'Answer with one JSON object and nothing else: {"buttons": [{"label": string, "text": string}]}: every button given, in the same order and number, each with both its "label" and its "text" written in that language.',
    'A button in another language is translated whole: the label and the text, never one without the other. The label is translated word for word, with none of its words left out, and starts with a capital letter. The text is short and natural, as a person would type it to an assistant.',
    'Only a button that is in that language already is given back exactly as it is.',
  ].join('\n')

export const buttonsPrompt = (items: readonly QuickItem[]): string => JSON.stringify(items.map(({ label, text }) => ({ label, text })))

// The items with the words of the model's answer, or of the store; null where
// it has not one for each message. A command and its name stay as written, and
// a message that is its own name still is.
export const withWords = (items: readonly QuickItem[], buttons: unknown): QuickItem[] | null => {
  const asked = items.filter(item => commandOf(item.text) === null)

  if (!Array.isArray(buttons) || buttons.length !== asked.length) {
    return null
  }

  const words = buttons.map((button: { label?: unknown; text?: unknown } | null) => ({
    label: typeof button?.label === 'string' ? oneLine(button.label, LABEL_LIMIT) : '',
    text: typeof button?.text === 'string' ? oneLine(button.text, 300) : '',
  }))

  if (words.some(word => word.label === '' || word.text === '' || word.text.startsWith('/'))) {
    return null
  }

  let next = 0

  return items.map(item => {
    if (commandOf(item.text) !== null) {
      return item
    }

    const word = words[next++]!

    // A name that is an icon alone has no words to translate.
    if (!/\p{L}/u.test(item.label)) {
      return { ...item, text: word.text }
    }

    return item.label === oneLine(item.text, LABEL_LIMIT) ? { ...item, label: oneLine(word.text, LABEL_LIMIT), text: word.text } : { ...item, ...word }
  })
}

export const parseButtons = (reply: string): unknown => {
  try {
    return (JSON.parse(/\{[\s\S]*\}/.exec(reply)?.[0] ?? '') as { buttons?: unknown }).buttons
  } catch {
    return null
  }
}

const shown = atom({ plugin: 'message-band', key: 'quick' } as const, quickItems(undefined))
// The main loop's turn, as register.tsx keeps it.
const inTurn = atom({ plugin: 'message-band', key: 'inTurn' } as const, false)
const STORE = 'quick'

// The button that was pressed once and waits for the second press, by its key;
// empty for none.
const armed = atom({ plugin: 'message-band', key: 'armed' } as const, '')
// How long it waits.
export const ARMED_MS = 3000

// A press too many of a fast hand arms nothing anew.
const AGAIN_MS = 1500

// The items as the row shows them now.
export async function readQuick($: EngineInterface): Promise<QuickItem[]> {
  return await read($, shown)
}

// What this load of the mod holds; a session that starts again begins anew.
let source: QuickItem[] = []
// The language the row has its messages in, by code; empty for none known.
let shownCode = ''
let asking = false
let isAskedAgain = false
let ranAt = -Infinity
// The first press, kept here too: two quick ones may both come before the row
// is drawn again.
let first = { key: '', at: -Infinity }
// A message handed to the running turn and not yet answered.
let waiting: string | null = null
// Whether a request has carried it.
let isCarried = false

// As a message of the person's own: it starts a turn once the session is idle.
async function submit($: EngineInterface, text: string): Promise<void> {
  try {
    const result = await $.prompt.submit({ text, asUser: true })

    if (result.drop !== undefined) {
      $.ui.toast((await wordsFor($)).notSent(result.drop))

      return
    }

    // The mod's own prompt.submit hook is skipped for a prompt sent from a press.
    await noteAsk($, text)
  } catch (error) {
    $.ui.toast((await wordsFor($)).notSent(error instanceof Error ? error.message : String(error)))
  }
}

type Stored = { source?: unknown; code?: unknown; buttons?: unknown } | null | undefined

// What the next session opens with, until its language is named.
async function keep($: EngineInterface, code: string, items: readonly QuickItem[]): Promise<void> {
  await $.store.set(STORE, { source, code, buttons: items.filter(item => commandOf(item.text) === null) }).catch(() => undefined)
}

// The messages follow the language the mod's words are in: the translation the
// store keeps for these texts in it, else one asked for now. A call while one
// runs is taken up once it ends.
async function translate($: EngineInterface): Promise<void> {
  if (asking) {
    isAskedAgain = true

    return
  }

  asking = true

  try {
    const language = await readLanguage($)
    const messages = source.filter(item => commandOf(item.text) === null)

    // Until a language is named the messages stay as they began.
    if (language === null || messages.length === 0 || language.code === shownCode) {
      return
    }

    const { code, name } = language

    // The mod's own messages have their words here, with no request.
    const own = JSON.stringify(source) !== JSON.stringify(quickItems(undefined)) ? null : isEnglish(code) ? source : /^ru\b/.test(code) ? withWords(source, RUSSIAN) : null

    if (own !== null) {
      shownCode = code
      await update($, shown, () => own)
      await keep($, code, own)

      return
    }

    const stored = (await $.store.get(STORE).catch(() => null)) as Stored
    const kept = stored?.code === code && JSON.stringify(stored.source) === JSON.stringify(source) ? withWords(source, stored.buttons) : null

    if (kept !== null) {
      shownCode = code
      await update($, shown, () => kept)

      return
    }

    const reply = await $.model.complete({
      model: 'haiku',
      system: buttonsSystem(name),
      prompt: buttonsPrompt(messages),
      maxTokens: 200 + JSON.stringify(messages).length * 2,
      timeoutMs: 30 * 1000,
    })
    const items = reply.isAnswered ? withWords(source, parseButtons(reply.text)) : null

    // A failed answer leaves the texts as they are; the next message asks again.
    if (items !== null) {
      shownCode = code
      await update($, shown, () => items)
      await keep($, code, items)
    }
  } catch {
    // No model to ask: the texts stay as they are.
  } finally {
    asking = false
  }

  if (isAskedAgain) {
    isAskedAgain = false
    await translate($)
  }
}

// The words of the mod, then the messages, follow the language of the messages.
export async function learnQuick($: EngineInterface): Promise<void> {
  await learnWords($)
  await translate($)
}

// The last translation of these same texts stands until this session's
// language is known; without one, the texts as the option has them.
export async function startQuick($: EngineInterface, option: unknown): Promise<void> {
  source = quickItems(option)
  shownCode = ''
  ranAt = -Infinity
  first = { key: '', at: -Infinity }
  waiting = null
  await update($, armed, () => '')

  const stored = (await $.store.get(STORE).catch(() => null)) as Stored
  const kept = JSON.stringify(stored?.source) === JSON.stringify(source) ? withWords(source, stored?.buttons) : null

  await update($, shown, () => kept ?? source)

  // A message a button sent is in the language the row had, not a sign of
  // the person's.
  const sent = new Set([...source, ...(kept ?? [])].map(item => item.text))

  await loadSamples($, text => !sent.has(text.trim()))
  $.clock.after(0, () => learnQuick($))
}

// The person sent a message of their own.
export async function heardQuick($: EngineInterface, text: string): Promise<void> {
  if (ownWords(text) === '') {
    return
  }

  await remember($, text)
  $.clock.after(0, () => learnQuick($))
}

export async function readArmed($: EngineInterface): Promise<string> {
  return await read($, armed)
}

// The first press arms a button, the second within three seconds does what it
// is for: it may start work, so a stray press does nothing. A press on another
// button arms that one instead.
export async function pressTwice($: EngineInterface, key: string, run: () => Promise<void>): Promise<void> {
  const now = await $.clock.now()

  if (now - ranAt < AGAIN_MS) {
    return
  }

  if (first.key === key && now - first.at < ARMED_MS) {
    ranAt = now
    first = { key: '', at: -Infinity }
    await update($, armed, () => '')
    await run()

    return
  }

  const mine = { key, at: now }

  first = mine
  await update($, armed, () => key)
  $.clock.after(ARMED_MS, async () => {
    // A later press has its own wait.
    if (first === mine) {
      first = { key: '', at: -Infinity }
      await update($, armed, () => '')
    }
  })
}

// Sends one of the messages, or runs its command.
export async function sendQuick($: EngineInterface, index: number): Promise<void> {
  const text = (await read($, shown))[index]?.text

  if (text !== undefined) {
    await send($, text)
  }
}

async function send($: EngineInterface, text: string): Promise<void> {
  const words = await wordsFor($)
  const command = commandOf(text)

  // As the person would type it: the engine runs it once the session is idle.
  if (command !== null) {
    if (await read($, inTurn)) {
      $.ui.toast(words.willRun(text))
    }

    void $.command.run(command).catch((error: unknown) => $.ui.toast(words.notRun(error instanceof Error ? error.message : String(error))))

    return
  }

  // Into the running turn: its next request carries the note, so the answer
  // comes after the tool call at hand, not after the whole turn.
  if (await read($, inTurn)) {
    const note = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: noteOf(text) }] } }).catch(() => ({ deny: 'failed' }))

    if (note.deny === undefined && (await read($, inTurn))) {
      waiting = text
      isCarried = false
      $.ui.toast(words.sent(text))
      // A note is no prompt: the row hears of it here.
      await noteAsk($, text)

      return
    }
  }

  // Not awaited: it resolves only once the prompt entered the session.
  void submit($, text)
}

// The message the main loop's request about to be made is the first to carry.
export const quickCarried = (): string | null => {
  const text = isCarried ? null : waiting

  isCarried = true

  return text
}

// What that request came back with: words the person sees are the answer. A
// model may answer in its thinking alone, or go on without a word; the message
// then waits for the turn's end, whatever a later request says of the work.
export const quickAnswered = (asked: string | null, answer: string): void => {
  if (asked !== null && asked === waiting && answer.trim() !== '') {
    waiting = null
  }
}

// The turn ended with no answer to the note: the message goes as one of the
// person's own instead. A turn the person stopped starts no other.
export async function flushQuick($: EngineInterface, isAborted: boolean): Promise<void> {
  const text = waiting

  waiting = null

  if (text !== null && !isAborted) {
    void submit($, text)
  }
}
