// The person's own words, kept as samples of the language they write in, and
// the alphabet they are in. The same file in each mod of this marketplace.

const LETTERS = /\p{L}/gu
const CYRILLIC = /\p{Script=Cyrillic}/gu
// Scripts that say in two or three signs what takes a word elsewhere.
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

const count = (text: string, signs: RegExp): number => text.match(signs)?.length ?? 0

// Texts the app or a mod puts in the person's place: the summary of a
// compacted conversation, a skill's text, a mod's message, and the desktop
// app's own word to go on after a failure (its start alone, as a sample keeps).
const NOT_OWN = /^([/<[]|This session is being continued from|Base directory for this skill|The \S+ plugin sent a message|(⚠ )?task-watch\b|Something went wrong while you were)/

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

const SCRIPTS = {
  Latin: /\p{Script=Latin}/gu,
  Cyrillic: /\p{Script=Cyrillic}/gu,
  Greek: /\p{Script=Greek}/gu,
  Arabic: /\p{Script=Arabic}/gu,
  Hebrew: /\p{Script=Hebrew}/gu,
  Han: /\p{Script=Han}/gu,
  Kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu,
  Hangul: /\p{Script=Hangul}/gu,
  Devanagari: /\p{Script=Devanagari}/gu,
  Thai: /\p{Script=Thai}/gu,
}

// The alphabet most of a text is in: a change of it is a change of language,
// told without asking a model.
export const scriptOf = (text: string): string =>
  Object.entries(SCRIPTS)
    .map(([name, letters]) => [name, text.match(letters)?.length ?? 0] as const)
    .reduce((most, next) => (next[1] > most[1] ? next : most), ['', 0] as readonly [string, number])[0]
