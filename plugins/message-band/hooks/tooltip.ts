// A tooltip as a list, a line for each fact. The mods that draw tooltips each
// hold this same file.

// A name, then its facts.
export const listed = (name: string, facts: readonly string[]): string => [name, ...facts.map(fact => `• ${fact}`)].join('\n')

// The desktop app turns a line break in a picture's text into a space, so a
// list would run together in its tooltip. That wraps at 800 px (640 px was seen on
// a screen of 1280) and only at a plain space: with none inside a line, and each
// line padded past half of that, no two fit side by side and each fact gets a
// line of its own. Widths are of the tooltip's font as measured on Linux, with
// room to spare.
const NBSP = '\u00A0'
// Unbreakable too, and as wide as a digit: the tooltip is cut at 2048 signs, so
// the padding takes the widest blank there is.
const PAD = '\u2007'
const LINE = 680
const LINE_MOST = 700
const SIGN = 8.3
const WIDE_SIGN = 15
const BLANK = 3.8
// The blanks at the end of the whole text are cut off, and a short last line
// would then join the one before it: this sign shows nothing and is no space.
const END = '\u2800'

// A tooltip wraps inside a word too: after a hyphen, a slash and some other
// signs, and at any ideograph or emoji. The piece before such a place would
// climb to the line above, so a hyphen and a slash give way to their unbreakable
// twins, and the rest get a hair of an unbreakable space.
const GLUE = '\u202F'
const isWide = (sign: string): boolean => sign >= '\u2E80' && !/[\uFE00-\uFE0F]|[\u{1F3FB}-\u{1F3FF}]/u.test(sign)
const isLoose = (before: string, after: string): boolean =>
  !/[\s\u00A0\u200D\uFE00-\uFE0F\u{1F3FB}-\u{1F3FF}]/u.test(after) &&
  !/[\s\u00A0\u200D]/.test(before) &&
  (/[?!|}\u2026\u2013\u2014]/.test(before) || /[\u2013\u2014]/.test(after) || isWide(before) || isWide(after) || /[\uFE00-\uFE0F\u{1F3FB}-\u{1F3FF}]/u.test(before))
const glued = (line: string): string => {
  const signs = [...line.replaceAll('-', '\u2011').replaceAll('/', '\u2215').replaceAll(' ', NBSP)]

  return signs.map((sign, i) => (i > 0 && isLoose(signs[i - 1]!, sign) ? GLUE + sign : sign)).join('')
}

const signWidth = (sign: string): number => (sign === ' ' ? BLANK : sign >= '\u2E80' ? WIDE_SIGN : SIGN)
const widthOf = (text: string): number => [...text].reduce((all, sign) => all + signWidth(sign), 0)

// A word too long for a line (a path, a hash), cut into ones that fit.
const pieces = (word: string): string[] =>
  [...word].reduce<string[]>((parts, sign) => {
    const last = parts.at(-1) ?? ''

    return parts.length === 0 || widthOf(last + sign) > LINE_MOST ? [...parts, sign] : [...parts.slice(0, -1), last + sign]
  }, [])

// A line too long for the tooltip, cut at its spaces into ones that fit.
const wrapped = (line: string): string[] =>
  line
    .split(' ')
    .flatMap(word => (widthOf(word) > LINE_MOST ? pieces(word) : [word]))
    .reduce<string[]>((lines, word) => {
      const last = lines.at(-1)

      return last === undefined || widthOf(`${last} ${word}`) > LINE_MOST ? [...lines, word] : [...lines.slice(0, -1), `${last} ${word}`]
    }, [])

export const tooltip = (text: string): string => {
  if (!text.includes('\n')) {
    return text
  }

  return text
    .replaceAll('\t', ' ')
    .split('\n')
    .flatMap(wrapped)
    .map(line => glued(line) + PAD.repeat(Math.max(1, Math.ceil((LINE - widthOf(line)) / SIGN))))
    .join(' ')
    .replace(/\u2007$/, END)
}
