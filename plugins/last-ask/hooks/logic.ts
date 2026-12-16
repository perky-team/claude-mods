import type { Ask } from '../types'

// How many messages are kept: the last, and the ones shown above it when open.
export const KEPT = 3
export const ASK_LIMIT = 2000
export const ANSWER_LIMIT = 700

const PICTURE = '🖼'

const cut = (text: string, limit: number): string => (text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text)

export const oneLine = (text: string): string => cut(text.replace(/\s+/g, ' ').trim(), 300)

// The person's words out of a stored or a submitted message; empty for what
// is no message of theirs (a command, an event of the app's). The app's own
// wrappers have a dash or an underscore in their tag, so code in a message stays.
export const askText = (raw: string, hasPicture = false): string => {
  const pasted = [...raw.matchAll(/<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content\b[^>]*>/g)].map(found => found[1]!.trim()).join('\n')
  const plain = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<([a-z]+(?:[-_][a-z]+)+)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/g, '')
    .trim()
  // A quote the answer is to is not the person's words, unless it is all there is.
  const own = plain
    .split('\n')
    .filter(line => !line.trimStart().startsWith('>'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const text = own || plain || pasted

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

export type Found = { ask: Ask } | { answer: string } | null

// What one line of the transcript holds: a message of the person's, words of
// Claude's, or neither.
export const readLine = (line: string): Found => {
  // Most lines are neither, and some are megabytes long: told without parsing.
  if (!/"origin":|"type":"assistant"/.test(line)) {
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

  if (row.type === 'assistant') {
    const answer = partsOf(asRecord(row.message).content).text.trim()

    return answer ? { answer: cut(answer, ANSWER_LIMIT) } : null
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

  return own && !Number.isNaN(at) ? { ask: { text: own, at } } : null
}

export const byteLength = (text: string): number => new TextEncoder().encode(text).length

const STEP = 1024 * 1024
const LONGEST = 4 * STEP
// The last message lies within a megabyte or two of the end, as a rule.
const FAR = 32 * STEP

// The last messages, read from the file's end: a transcript can be hundreds of
// megabytes long. `readPart` reads `length` bytes from `offset`.
export const readBack = async (size: number, readPart: (offset: number, length: number) => Promise<string>): Promise<{ asks: Ask[]; answer: string }> => {
  const asks: Ask[] = []
  let answer = ''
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

      if (found && 'ask' in found) {
        asks.unshift(found.ask)
      } else if (found && 'answer' in found && asks.length === 0 && answer === '') {
        answer = found.answer
      }
    }

    end = from === 0 ? 0 : end - byteLength(whole)
    step = STEP
  }

  return { asks, answer }
}

export const withAsk = (asks: readonly Ask[], ask: Ask): Ask[] => [...asks, ask].slice(-KEPT)

const two = (n: number): string => String(n).padStart(2, '0')

export const dayOf = (at: number): string => {
  const date = new Date(at)

  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

// The month is named in the language of the messages where their letters tell
// it, else in the computer's.
const localeOf = (text: string): string | undefined => (/[іїєґ]/i.test(text) ? 'uk' : /[а-яё]/i.test(text) ? 'ru' : undefined)

// A clock time, not an age: an age would change the row every minute.
export const whenOf = (at: number, now: number, words: string): string => {
  const date = new Date(at)
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`

  if (dayOf(at) === dayOf(now)) {
    return time
  }

  const isThisYear = date.getFullYear() === new Date(now).getFullYear()
  const day = new Intl.DateTimeFormat(localeOf(words), { day: 'numeric', month: 'short', ...(isThisYear ? {} : { year: 'numeric' }) }).format(date)

  return `${day.replace(/\.$/, '')}, ${time}`
}
