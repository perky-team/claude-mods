// The language a person writes in, told by their own latest messages without
// asking a model. The same file in each mod of this marketplace.

// The languages the mods have words in. Any other reads English.
export type Language = 'en' | 'ru' | 'uk'

const LETTERS = /\p{L}/gu
const CYRILLIC = /\p{Script=Cyrillic}/gu
// Scripts that say in two or three signs what takes a word elsewhere.
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

const count = (text: string, signs: RegExp): number => text.match(signs)?.length ?? 0

// Texts the app or a mod puts in the person's place: the summary of a
// compacted conversation, a skill's text, a mod's message.
const NOT_OWN = /^([/<[]|This session is being continued from|Base directory for this skill|The \S+ plugin sent a message|(⚠ )?task-watch\b)/

// The start of a message in the person's own words: what the app wraps around
// it, comments, quotes, code and links are often in another language. Empty
// for a command, or for a word too short to tell a language by: a short one in
// Cyrillic tells more than one in Latin letters, which many languages share.
export const ownWords = (text: string): string => {
  const own = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('>'))
    .join(' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // A cut inside an emoji leaves half of it, which goes too.
  return NOT_OWN.test(own) || (count(own, LETTERS) < 8 && count(own, CYRILLIC) < 3 && count(own, DENSE) < 4) ? '' : own.slice(0, 40).replace(/\p{Cs}/gu, '')
}

// How many messages the language is told by: one pasted or quoted in another
// language does not turn it, where a single message did.
const SAMPLES = 5

export const withSample = (samples: readonly string[], text: string): string[] => {
  const own = ownWords(text)

  return own === '' ? [...samples] : [...samples, own].slice(-SAMPLES)
}

// One message's language. Names, commands and paths keep their Latin letters
// in a Russian message, so a fifth of Cyrillic ones tells it.
const oneLanguage = (text: string): Language =>
  count(text, CYRILLIC) * 4 < Math.max(1, count(text, /\p{Script=Latin}/gu))
    ? 'en'
    : count(text, /[іїєґ]/gi) > count(text, /[ыэъё]/gi)
      ? 'uk'
      : 'ru'

// The language most of the messages are in; of two that tie, the later one's.
export const languageOf = (samples: readonly string[]): Language => {
  const said = samples.map(oneLanguage)
  const votes = (language: Language): number => said.filter(each => each === language).length

  return said.reduceRight<Language | null>((most, each) => (most === null || votes(each) > votes(most) ? each : most), null) ?? 'en'
}
