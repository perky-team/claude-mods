// The items of the button's menu: short texts the person sends with a
// click, put into the language they write in.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { QuickItem } from '../types'
import { noteOf, oneLine } from './logic'
import { ownWords } from './language'
import { noteAsk } from './recent'
import { loadSamples, readSamples, remember } from './samples'
import { wordsFor } from './words'

export const QUICK_DEFAULT =
  "📦 Compact = /compact; 📊 Status = Brief status; 🧭 What's next = What's next?; ❓ Ask me = Ask me questions if you have any; 💡 Simpler = Explain it more simply; 🚀 Release = Make the release"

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

// What the button shows.
export const buttonLabel = (item: QuickItem): string => (item.icon ? `${item.icon} ${item.label}` : item.label)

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

const SCRIPTS = { Latin: /\p{Script=Latin}/gu, Cyrillic: /\p{Script=Cyrillic}/gu, Greek: /\p{Script=Greek}/gu, Arabic: /\p{Script=Arabic}/gu, Hebrew: /\p{Script=Hebrew}/gu, Han: /\p{Script=Han}/gu, Kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu, Hangul: /\p{Script=Hangul}/gu, Devanagari: /\p{Script=Devanagari}/gu, Thai: /\p{Script=Thai}/gu }

// The alphabet most of a text is in: a change of it is a change of language,
// told without asking a model.
export const scriptOf = (text: string): string =>
  Object.entries(SCRIPTS)
    .map(([name, letters]) => [name, text.match(letters)?.length ?? 0] as const)
    .reduce((most, next) => (next[1] > most[1] ? next : most), ['', 0] as readonly [string, number])[0]

// The model names the language before it writes in it: asked for the texts
// alone, it often kept to the language they came in.
export const TRANSLATE_SYSTEM = [
  'You put buttons of a chat into the language a person writes in. Each has a "label", its name, and a "text", the message it sends.',
  'Answer with one JSON object and nothing else: {"language": string, "buttons": [{"label": string, "text": string}]}.',
  '"language": first, the English name of the language the person writes in, judged by their latest messages alone, never by the buttons, which may be in another. Words of another language inside them (names, terms, pasted logs) do not count.',
  '"buttons": every button given, in the same order and number, each with both its "label" and its "text" written in that language.',
  'A button in another language is translated whole: the label and the text, never one without the other. The label is translated word for word, with none of its words left out, and starts with a capital letter. The text is short and natural, as that person would type it to an assistant.',
  'Only a button that is in that language already is given back exactly as it is.',
].join('\n')

export const translatePrompt = (samples: readonly string[], items: readonly QuickItem[]): string =>
  `The person's latest messages:\n${samples.map(text => `- «${text}»`).join('\n')}\n\nButtons:\n${JSON.stringify(items.map(({ label, text }) => ({ label, text })))}`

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

// A double click is one message.
const AGAIN_MS = 1500
// So many messages of the person's after the last look, the language is looked
// at again: two languages may share an alphabet.
const LOOK_EVERY = 10

// The items as the menu shows them now.
export async function readQuick($: EngineInterface): Promise<QuickItem[]> {
  return await read($, shown)
}

// What this load of the mod holds; a session that starts again begins anew.
let source: QuickItem[] = []
// Whether the person's language is known by this conversation: the menu is not
// translated anew for what another session kept.
let isHeard = false
let askedScript = ''
let sinceAsked = 0
let asking = false
let sentAt = -Infinity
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

async function translate($: EngineInterface): Promise<void> {
  const samples = await readSamples($)
  const script = scriptOf(samples.join(' '))
  const messages = source.filter(item => commandOf(item.text) === null)

  if (messages.length === 0 || !isHeard || asking || (script === askedScript && sinceAsked < LOOK_EVERY)) {
    return
  }

  asking = true

  try {
    const reply = await $.model.complete({
      model: 'haiku',
      system: TRANSLATE_SYSTEM,
      prompt: translatePrompt(samples, messages),
      maxTokens: 200 + JSON.stringify(messages).length * 2,
      timeoutMs: 30 * 1000,
    })
    const items = reply.isAnswered ? withWords(source, parseButtons(reply.text)) : null

    if (items !== null) {
      askedScript = script
      sinceAsked = 0
      await update($, shown, () => items)
      await $.store.set(STORE, { source, buttons: items.filter(item => commandOf(item.text) === null) })
    }
  } catch {
    // The texts stay as they are; the next message asks again.
  } finally {
    asking = false
  }

  // The person changed languages while the model was asked.
  if (askedScript !== '' && askedScript === script && scriptOf((await readSamples($)).join(' ')) !== script) {
    await translate($)
  }
}

// The last translation of these same texts stands until this session's
// language is known; without one, the texts as the option has them.
export async function startQuick($: EngineInterface, option: unknown): Promise<void> {
  source = quickItems(option)
  askedScript = ''
  sinceAsked = 0
  sentAt = -Infinity
  waiting = null

  const stored = (await $.store.get(STORE).catch(() => null)) as { source?: unknown; buttons?: unknown } | null | undefined
  const kept = JSON.stringify(stored?.source) === JSON.stringify(source) ? withWords(source, stored?.buttons) : null

  await update($, shown, () => kept ?? source)

  // A message this menu sent is in the language the menu had, not a sign of
  // the person's.
  const sent = new Set([...source, ...(kept ?? [])].map(item => item.text))

  isHeard = await loadSamples($, text => !sent.has(text.trim()))
  $.clock.after(0, () => translate($))
}

// The person sent a message of their own.
export async function heardQuick($: EngineInterface, text: string): Promise<void> {
  if (ownWords(text) === '') {
    return
  }

  await remember($, text)
  isHeard = true
  sinceAsked += 1
  $.clock.after(0, () => translate($))
}

// Sends one of the menu's messages, or runs its command.
export async function sendQuick($: EngineInterface, index: number): Promise<void> {
  const now = await $.clock.now()
  const text = (await read($, shown))[index]?.text

  if (text === undefined || now - sentAt < AGAIN_MS) {
    return
  }

  sentAt = now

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
