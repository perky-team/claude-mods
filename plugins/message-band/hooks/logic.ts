import type { Ask } from '../types'

// How many messages are kept: the last, and the ones shown above it when open.
export const KEPT = 3
export const ASK_LIMIT = 2000

const PICTURE = '🖼'

// A cut between the two halves of a sign (an emoji is two) drops the first too.
export const cut = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : text

// Terminal colors and other control signs, pasted along with an output: a row
// that holds one is not drawn at all. Half an emoji goes too.
export const plain = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\-_])/g, '')
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|\p{Cs}/gu, '')

export const oneLine = (text: string, limit = 300): string => cut(plain(text).replace(/\s+/g, ' ').trim(), limit)

// The person's words out of a stored or a submitted message; empty for what
// is no message of theirs (a command, an event of the app's). The app's own
// wrappers have a dash or an underscore in their tag, so code in a message stays.
export const askText = (raw: string, hasPicture = false): string => {
  const pasted = [...raw.matchAll(/<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content\b[^>]*>/g)].map(found => found[1]!.trim()).join('\n')
  const bare = plain(raw)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<([a-z]+(?:[-_][a-z]+)+)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/g, '')
    .trim()
  // A quote the answer is to is not the person's words, unless it is all there is.
  const own = bare
    .split('\n')
    .filter(line => !line.trimStart().startsWith('>'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const text = own || bare || plain(pasted)

  if (/^\/[a-z][\w:-]*(\s|$)/i.test(text) || text.startsWith('[Request interrupted')) {
    return ''
  }

  return cut([hasPicture ? PICTURE : '', text].filter(Boolean).join(' '), ASK_LIMIT)
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const isOwn = (origin: unknown): boolean => {
  const { kind, asUser } = asRecord(origin)

  return kind === 'human' || (kind === 'plugin' && asUser === true)
}

type Block = { type?: unknown; text?: unknown }

const partsOf = (content: unknown): { text: string; hasPicture: boolean } => {
  if (typeof content === 'string') {
    return { text: content, hasPicture: false }
  }

  const blocks = Array.isArray(content) ? (content as Block[]) : []

  return {
    text: blocks.flatMap(block => (block?.type === 'text' && typeof block.text === 'string' ? [block.text] : [])).join('\n'),
    hasPicture: blocks.some(block => block?.type === 'image'),
  }
}

// What the model reads when a quick message reaches it inside a running turn.
// The engine hands it over as the mod's note, so the note says whose words it
// has; NOTED finds them in the transcript again.
export const noteOf = (text: string): string =>
  `The person pressed the quick-message button while you work. Their message: «${text}». Answer it now, before your next tool call: a short message of your own in the chat, in the language of their message. What you write in your thinking they do not see, so an answer there is no answer. Then go on with the work you were doing.`
const NOTED = /^The person pressed the quick-message button while you work\. Their message: «([\s\S]*?)»\. Answer it now/

// The person's message one line of the transcript holds; null for any other line.
export const readLine = (line: string): Ask | null => {
  // Most lines are none, and some are megabytes long: told without parsing.
  if (!/"origin":|"type":"plugin_note"/.test(line)) {
    return null
  }

  let row: Record<string, unknown>

  try {
    row = asRecord(JSON.parse(line))
  } catch {
    return null
  }

  if (row.isSidechain === true || row.isMeta === true || row.isCompactSummary === true) {
    return null
  }

  // A quick message handed to a running turn is kept as the mod's note.
  const noted = asRecord(row.attachment)

  if (noted.type === 'plugin_note' && noted.plugin === 'message-band') {
    const text = NOTED.exec(String(noted.content))?.[1]
    const at = Date.parse(String(row.timestamp))

    return text && !Number.isNaN(at) ? { text, at } : null
  }

  // A message typed while Claude works is kept as an attachment.
  const queued = asRecord(row.attachment)
  const isQueued = row.type === 'attachment' && queued.type === 'queued_command'

  if (!(isQueued ? isOwn(queued.origin) : row.type === 'user' && isOwn(row.origin))) {
    return null
  }

  const { text, hasPicture } = partsOf(isQueued ? queued.prompt : asRecord(row.message).content)
  const own = askText(text, hasPicture)
  const at = Date.parse(String(row.timestamp))

  return own && !Number.isNaN(at) ? { text: own, at } : null
}

export const byteLength = (text: string): number => new TextEncoder().encode(text).length

const STEP = 1024 * 1024
const LONGEST = 4 * STEP
// The last message lies within a megabyte or two of the end, as a rule.
const FAR = 32 * STEP

// The last messages, read from the file's end: a transcript can be hundreds of
// megabytes long. `readPart` reads `length` bytes from `offset`.
export const readBack = async (size: number, readPart: (offset: number, length: number) => Promise<string>): Promise<Ask[]> => {
  const asks: Ask[] = []
  let end = size
  let step = STEP

  while (end > 0 && asks.length < KEPT && size - end < FAR) {
    const from = Math.max(0, end - step)
    const part = await readPart(from, end - from)
    // A part begins inside a line, maybe inside a letter: that line is read
    // whole with the part before.
    const first = from === 0 ? 0 : part.indexOf('\n') + 1

    if (from > 0 && (first === 0 || first === part.length)) {
      if (step < LONGEST) {
        step *= 2
      } else {
        end = from
      }
      continue
    }

    const whole = part.slice(first)

    for (const line of whole.split('\n').reverse()) {
      const found = asks.length < KEPT ? readLine(line) : null

      // The same words twice in a row stand once, as in `withAsk`.
      if (found && asks[0]?.text !== found.text) {
        asks.unshift(found)
      }
    }

    end = from === 0 ? 0 : end - byteLength(whole)
    step = STEP
  }

  return asks
}

// The same words as the last message stand once: a menu's message may be heard
// of twice, as a note in a running turn and as a message after it.
export const withAsk = (asks: readonly Ask[], ask: Ask): Ask[] => [...(asks.at(-1)?.text === ask.text ? asks.slice(0, -1) : asks), ask].slice(-KEPT)

const two = (n: number): string => String(n).padStart(2, '0')

export const dayOf = (at: number): string => {
  const date = new Date(at)

  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

// A language the runtime has dates in; a malformed code is none.
const isKnownLocale = (code: string): boolean => {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([code]).length > 0
  } catch {
    return false
  }
}

// A clock time, not an age: an age would change the row every minute. The month
// is named in the person's language (a BCP 47 code), or the computer's where
// the runtime knows no such language.
export const whenOf = (at: number, now: number, language: string): string => {
  const date = new Date(at)
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`

  if (dayOf(at) === dayOf(now)) {
    return time
  }

  const isThisYear = date.getFullYear() === new Date(now).getFullYear()
  const locale = language !== 'en' && isKnownLocale(language) ? language : undefined
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(isThisYear ? {} : { year: 'numeric' }) }).format(date)

  return `${day.replace(/\.$/, '')}, ${time}`
}
