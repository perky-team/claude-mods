// The usage band as one SVG document, for the surfaces that draw Svg.

import { fillColor, formatPace, formatPercent } from './format'
import type { Level, Pace } from './format'

export type Meter = {
  // 0 to 100, or null while the engine has no figure.
  percent: number | null
  // The time left until the reset, "04:55" or "6:12:41"; '' for none.
  left: string
  // The use against an even plan, drawn as notches on the bar and a badge
  // after it; null for none.
  pace: Pace | null
  // What a pointer resting on the bar is told, where the surface shows it.
  title?: string
  // A reading too old to trust: the meter is drawn faded.
  stale?: boolean
  // A short name before the bar ("5h"), where nothing else says which it is.
  label?: string
  // The fill's share of the bar (0 to 1) when it is not `percent`'s, and where a
  // mark stands across the bar, past which the track is hatched: the context's
  // bar spans the model's window, the mark is the auto-compact point.
  fillShare?: number
  mark?: number
  // The bar's width where it is not a limit's: the context's bar holds the
  // percent alone, and is short.
  width?: number
  // Where the use stands at the reset at the rate so far, in percent: drawn
  // as a faint run of the fill past its end, in the fill's color.
  forecast?: number
  // `left` is when the limit runs out at this rate, before the reset: drawn
  // red.
  isRunOut?: boolean
}

// A short plain note after the meters, such as "94%"; grey unless colored.
// An icon is drawn before the text: `agents` a small robot head, `cache` a
// cylinder, `commands` a terminal window. `color` is the picture's hex;
// `ink`, the theme key the terminal draws the same note in.
export type Note = { text: string; color?: string; ink?: string; icon?: 'agents' | 'commands' | 'cache'; title?: string }

type Rgb = readonly [number, number, number]

const GREEN: Rgb = [34, 197, 94]
const AMBER: Rgb = [245, 158, 11]
const RED: Rgb = [239, 68, 68]
const GREY = '#8b93a1'
// The percent where it stands over the fill.
const INK = '#111827'
// The auto-compact mark across the context bar, and the pace mark across a limit's.
const MARK = '#f4f4f5'
export const BLUE = '#60a5fa'
const FONT = 'font-family="ui-sans-serif, system-ui, sans-serif"'

const hex = (rgb: Rgb): string => `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`

export const HEX_LEVEL: Record<Level, string> = { success: hex(GREEN), warning: hex(AMBER), error: hex(RED) }

const clamp = (n: number): number => Math.min(100, Math.max(0, n))

// The colors above are bright, for a dark app. A light app needs them darker:
// each paint gets a twin that reads on both, at least 3:1 against white and
// against the dark app's ground alike, and the picture switches to the twins
// where the surface reports a light color scheme.
const LIGHT: Readonly<Record<string, string>> = {
  [hex(GREEN)]: '#15803d',
  [hex(AMBER)]: '#b45309',
  [hex(RED)]: '#dc2626',
  [GREY]: '#6b7280',
  [BLUE]: '#2563eb',
  // Over the darker fills of a light app the figure reads in white.
  [INK]: '#ffffff',
  [MARK]: '#374151',
}

const channel = (c: number): number => {
  const v = c / 255

  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

const luminance = (rgb: Rgb): number => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])

const parse = (color: string): Rgb => [
  parseInt(color.slice(1, 3), 16),
  parseInt(color.slice(3, 5), 16),
  parseInt(color.slice(5, 7), 16),
]

// The light twin of a color: its own from the table, or the color darkened
// until its luminance is at most 0.17 (a gradient's shades between the stops).
export const lightTwin = (color: string): string => {
  const named = LIGHT[color.toLowerCase()]

  if (named) {
    return named
  }

  let rgb = parse(color)

  for (let step = 0; step < 40 && luminance(rgb) > 0.17; step++) {
    rgb = [rgb[0] * 0.94, rgb[1] * 0.94, rgb[2] * 0.94]
  }

  return hex(rgb)
}

// Gives every fill and stroke of six hex digits its light twin, as a custom
// property the style below reads under a light color scheme.
const twinned = (body: string): string =>
  body.replace(/<[a-z]+ [^>]*>/g, tag => {
    const fill = /\sfill="(#[0-9a-f]{6})"/.exec(tag)?.[1]
    const stroke = /\sstroke="(#[0-9a-f]{6})"/.exec(tag)?.[1]

    if (!fill && !stroke) {
      return tag
    }

    const classes = [fill ? 'f' : '', stroke ? 's' : ''].filter(Boolean).join(' ')
    const vars = [fill ? `--lf:${lightTwin(fill)}` : '', stroke ? `--ls:${lightTwin(stroke)}` : ''].filter(Boolean).join(';')

    return tag.replace(/^<([a-z]+) /, `<$1 class="${classes}" style="${vars}" `)
  })

const STYLE = '<style>@media (prefers-color-scheme: light){.f{fill:var(--lf)}.s{stroke:var(--ls)}}</style>'

// A hairline between the rows of two mods. Wider than any window: the desktop app
// cuts a picture to the width there is. Half-seen grey, so it is pale on a dark
// and on a light ground alike.
export const RULE = {
  source:
    '<svg xmlns="http://www.w3.org/2000/svg" width="4096" height="1" viewBox="0 0 4096 1" preserveAspectRatio="none"><rect width="4096" height="1" fill="#808080" fill-opacity="0.35"/></svg>',
  width: 4096,
  height: 1,
}

// A limit's bar: wide enough for the percent, the pace and the time inside it.
const WIDE = 180
// The context's bar holds the percent alone.
export const CONTEXT_WIDTH = 100
// A meter whose reading is too old to trust.
const STALE_OPACITY = 0.4
// Tall enough to hold the percent; the row is 22 high.
const BAR_HEIGHT = 14
const BAR_Y = 4
// On each side of a dot.
const AROUND_DOT = 11
// The column a meter's name takes, so the bars of rows one under another line up.
const LABEL = 24

// A picture cannot measure its text, so each run is given the width it is to
// take (`textLength`): what follows it then stands exactly where it is drawn.
const charWidth = (char: string): number =>
  char >= '0' && char <= '9' ? 6.9 : char === ':' || char === ' ' ? 3.6 : char === '%' ? 10 : 7.6

export const textWidth = (text: string): number =>
  Math.round([...text].reduce((sum, char) => sum + charWidth(char), 0) * 10) / 10

// The percent is drawn at 11 px, the other runs at 12.
const labelWidth = (text: string): number => Math.round(textWidth(text) * (11 / 12) * 10) / 10

const run = (x: number, y: number, text: string, color: string, anchor: 'start' | 'middle' = 'start'): string =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" textLength="${textWidth(text)}" lengthAdjust="spacing" ${FONT} font-size="12" font-weight="600" fill="${color}">${text}</text>`

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The desktop app turns a line break in a picture's text into a space, so a
// list would run together in its tooltip. That wraps at 800 px (640 px was seen on
// a screen of 1280) and only
// at a plain space: with none inside a line, and each line padded past half of
// that, no two fit side by side and each fact gets a line of its own. Widths
// are of the tooltip's font as measured on Linux, with room to spare.
const NBSP = '\u00A0'
const LINE = 680
const LINE_MOST = 700
const SIGN = 8.3
const WIDE_SIGN = 15
const BLANK = 3.8
// The blanks at the end of the whole text are cut off, and a short last line
// would then join the one before it: this sign shows nothing and is no space.
const END = '\u2800'

const tipWidth = (text: string): number =>
  [...text].reduce((all, sign) => all + (sign === ' ' ? BLANK : sign >= '\u2E80' ? WIDE_SIGN : SIGN), 0)

// A line too long for the tooltip, cut at its spaces into ones that fit.
const wrapped = (line: string): string[] =>
  line.split(' ').reduce<string[]>((lines, word) => {
    const last = lines.at(-1)

    return last === undefined || tipWidth(`${last} ${word}`) > LINE_MOST ? [...lines, word] : [...lines.slice(0, -1), `${last} ${word}`]
  }, [])

export const tooltip = (text: string): string => {
  if (!text.includes('\n')) {
    return text
  }

  return text
    .split('\n')
    .flatMap(wrapped)
    .map(line => line.replaceAll(' ', NBSP) + NBSP.repeat(Math.max(1, Math.ceil((LINE - tipWidth(line)) / BLANK))))
    .join(' ')
    .replace(/\u00A0$/, END)
}

// A part of the picture with a tooltip: the unseen rect makes the gaps between
// its marks answer the pointer too.
const titled = (title: string | undefined, from: number, to: number, height: number, marks: string): string =>
  title
    ? `<g><title>${escape(tooltip(title))}</title><rect x="${from}" y="0" width="${to - from}" height="${height}" fill="#000" fill-opacity="0"/>${marks}</g>`
    : marks

const AGENT_MARK = 13
// Between a bar's end and the figure next to it inside.
const INSIDE = 7

// A figure inside a bar, at 11 px, in a dark outline.
const inside = (x: number, text: string, color: string, anchor: 'start' | 'middle' | 'end'): string =>
  `<text x="${x}" y="${BAR_Y + 10.5}" text-anchor="${anchor}" textLength="${labelWidth(text)}" lengthAdjust="spacing" ${FONT} font-size="11" font-weight="700" fill="${color}" stroke="${INK}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${text}</text>`

const FORECAST_OPACITY = 0.35
// The width of a notch.
const NOTCH = 7

// A mark on a bar as two notches pointing at it from above and below, off the
// bar, so the percent in its middle is never crossed.
const notches = (at: number, height: number): string =>
  `<path d="M${at - NOTCH / 2} 0H${at + NOTCH / 2}L${at} ${BAR_Y}ZM${at - NOTCH / 2} ${height}H${at + NOTCH / 2}L${at} ${BAR_Y + BAR_HEIGHT}Z" fill="${MARK}"/>`

// A terminal window, 13 wide: its frame, a prompt chevron, a cursor line.
const commandMark = (x: number, color: string): string =>
  `<rect x="${x + 0.7}" y="5" width="11.6" height="11" rx="2.5" fill="none" stroke="${color}" stroke-width="1.4"/>` +
  `<polyline points="${x + 3.4},8.6 ${x + 5.6},10.6 ${x + 3.4},12.6" fill="none" stroke="${color}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<line x1="${x + 7}" y1="12.8" x2="${x + 9.6}" y2="12.8" stroke="${color}" stroke-width="1.3" stroke-linecap="round"/>`

// A cylinder, 13 wide, the sign of stored data: a top, a middle band, a base.
const cacheMark = (x: number, color: string): string =>
  `<ellipse cx="${x + 6.5}" cy="5.5" rx="5.6" ry="2.1" fill="none" stroke="${color}" stroke-width="1.4"/>` +
  `<path d="M${x + 0.9} 5.5v9c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1v-9" fill="none" stroke="${color}" stroke-width="1.4"/>` +
  `<path d="M${x + 0.9} 10c0 1.2 2.5 2.1 5.6 2.1s5.6-.9 5.6-2.1" fill="none" stroke="${color}" stroke-width="1.4"/>`

// A robot head, 13 wide: an antenna, a rounded face, two eyes.
const agentMark = (x: number, color: string): string =>
  `<line x1="${x + 6.5}" y1="3.6" x2="${x + 6.5}" y2="6" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>` +
  `<circle cx="${x + 6.5}" cy="3" r="1.2" fill="${color}"/>` +
  `<rect x="${x + 0.7}" y="6" width="11.6" height="10" rx="3" fill="none" stroke="${color}" stroke-width="1.4"/>` +
  `<circle cx="${x + 4.4}" cy="11" r="1.3" fill="${color}"/>` +
  `<circle cx="${x + 8.6}" cy="11" r="1.3" fill="${color}"/>`

// Rounded bars for the level, with the percent, the pace and the time left
// until the reset inside; a dot between one meter and the next, and before
// each note, with the same space on both sides of it.
export const barsSvg = (
  meters: readonly Meter[],
  notes: readonly Note[] = [],
): { source: string; width: number; height: number } => {
  const height = 22
  // `x` is the right edge of the last thing drawn.
  let x = 1
  let body = ''

  const dot = () => {
    body += `<circle cx="${x + AROUND_DOT}" cy="11" r="2" fill="${GREY}"/>`
    x += 2 * AROUND_DOT
  }

  meters.forEach((meter, i) => {
    if (i > 0) {
      dot()
    }

    let from = x
    const bar = meter.width ?? WIDE
    const color = HEX_LEVEL[fillColor(meter.percent, meter.pace)]
    let named = ''

    if (meter.label) {
      // Drawn at its own width: a short name needs no fixed run, its column is fixed.
      named = `<text x="${x}" y="15.5" ${FONT} font-size="12" font-weight="600" fill="${GREY}">${meter.label}</text>`
      x += Math.max(LABEL, textWidth(meter.label) + 6)
    }

    // A fill narrower than its own round caps would not draw as a bar.
    const share = meter.fillShare !== undefined ? meter.fillShare * 100 : meter.percent
    const fill = share !== null && share > 0 ? Math.max(BAR_HEIGHT, (bar * clamp(share)) / 100) : 0
    let marks = `${named}<rect x="${x}" y="${BAR_Y}" width="${bar}" height="${BAR_HEIGHT}" rx="${BAR_HEIGHT / 2}" fill="${GREY}" fill-opacity="0.3"/>`

    // Past the mark the track is hatched: room the conversation never reaches,
    // compacted first.
    if (meter.mark !== undefined && meter.mark > 0 && meter.mark < 1) {
      const at = x + bar * meter.mark
      const id = `ub-past-${Math.round(x * 10)}-${Math.round(at * 10)}`

      marks +=
        `<clipPath id="${id}"><rect x="${x}" y="${BAR_Y}" width="${bar}" height="${BAR_HEIGHT}" rx="${BAR_HEIGHT / 2}"/></clipPath>` +
        `<g clip-path="url(#${id})">` +
        Array.from({ length: Math.ceil((x + bar - at + BAR_HEIGHT) / 4) }, (_, i) => {
          const from = at + i * 4

          return `<line x1="${from}" y1="${BAR_Y + BAR_HEIGHT}" x2="${from + BAR_HEIGHT}" y2="${BAR_Y}" stroke="${GREY}" stroke-opacity="0.45" stroke-width="1.2"/>`
        }).join('') +
        `<rect x="${x}" y="${BAR_Y}" width="${at - x}" height="${BAR_HEIGHT}" fill="${GREY}" fill-opacity="0.3"/>` +
        `</g>`
    }

    // The forecast under the fill, in the fill's color: the fill covers its
    // start, the rest runs on to where the use would stand at the reset.
    if (meter.forecast !== undefined && meter.forecast > 0) {
      const ahead = Math.max(BAR_HEIGHT, (bar * clamp(meter.forecast)) / 100)

      marks += `<rect x="${x}" y="${BAR_Y}" width="${ahead}" height="${BAR_HEIGHT}" rx="${BAR_HEIGHT / 2}" fill="${color}" fill-opacity="${FORECAST_OPACITY}"/>`
    }

    marks += fill > 0 ? `<rect x="${x}" y="${BAR_Y}" width="${fill}" height="${BAR_HEIGHT}" rx="${BAR_HEIGHT / 2}" fill="${color}"/>` : ''

    // The auto-compact point, as notches like the pace mark's: the hatching
    // past it tells the two apart.
    if (meter.mark !== undefined && meter.mark > 0 && meter.mark < 1) {
      marks += notches(Math.round((x + bar * meter.mark) * 10) / 10, height)
    }

    // The pace mark: where an even spend would stand by now.
    if (meter.pace !== null && meter.pace.expected > 0 && meter.pace.expected < 100) {
      marks += notches(Math.round((x + (bar * meter.pace.expected) / 100) * 10) / 10, height)
    }

    // The figures inside the bar, so nothing stands after it: the percent at
    // its start, the pace in its middle, the time at its end, each in a dark
    // outline, which reads over the fill of any color, the track, its hatching
    // and the marks alike (in a white one in a light app). The percent and the
    // pace are light: the fill has the pace's color already, and a figure in
    // the color it stands on would fade. The time keeps its own.
    const start = x
    const end = x + bar
    const fade = (drawn: string) => (meter.stale && drawn ? `<g opacity="${STALE_OPACITY}">${drawn}</g>` : drawn)

    if (meter.percent !== null) {
      marks += inside(start + INSIDE, formatPercent(meter.percent), MARK, 'start')
    }

    if (meter.pace !== null) {
      marks += inside(start + bar / 2, formatPace(meter.pace), MARK, 'middle')
    }

    if (meter.left) {
      // The time to the reset is plain, as the other figures: red is kept for
      // a limit that runs out first.
      const color = meter.isRunOut ? HEX_LEVEL.error : MARK

      marks += inside(end - INSIDE, meter.left, color, 'end')
    }

    x = end
    // The whole bar answers the pointer with one title; a faded meter fades
    // every part.
    body += titled(meter.title, from, x, height, fade(marks))
  })

  for (const note of notes) {
    const color = note.color ?? GREY

    dot()

    const from = x
    let marks = ''

    if (note.icon !== undefined) {
      marks += note.icon === 'agents' ? agentMark(x, color) : note.icon === 'cache' ? cacheMark(x, color) : commandMark(x, color)
      x += AGENT_MARK + 5
    }

    marks += run(x, 15.5, note.text, color)
    x += textWidth(note.text)
    body += titled(note.title, from, x, height, marks)
  }

  const width = Math.ceil(x + 1)

  return {
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${STYLE}${twinned(body)}</svg>`,
    width,
    height,
  }
}

// A gauge at the row's start: which mod the row is of, and in its tooltip what
// the row shows.
export const markSvg = (about: string): { source: string; width: number; height: number } => ({
  source: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="22" viewBox="0 0 16 22">${STYLE}<g><title>${escape(about)}</title><rect width="16" height="22" fill="#000" fill-opacity="0"/>${twinned(
    `<path d="M3.2 15.8a6.6 6.6 0 1 1 9.6 0M8 11.2l2.8-3" fill="none" stroke="${GREY}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  )}</g></svg>`,
  width: 16,
  height: 22,
})

// The mark at the start of the row: a turning arc while the session works,
// a check once nothing runs. The arc turns by SMIL, which a desktop's
// interactive picture plays.
export const activitySvg = (activity: 'working' | 'done', title: string): { source: string; width: number; height: number } => {
  const size = 16
  const height = 22
  const mark =
    activity === 'working'
      ? `<circle cx="8" cy="11" r="5.5" fill="none" stroke="${GREY}" stroke-opacity="0.35" stroke-width="2"/>` +
        `<path d="M8 5.5 A5.5 5.5 0 0 1 13.5 11" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linecap="round">` +
        `<animateTransform attributeName="transform" type="rotate" from="0 8 11" to="360 8 11" dur="1s" repeatCount="indefinite"/></path>`
      : `<polyline points="3.5,11.5 6.8,14.8 12.5,7.5" fill="none" stroke="${HEX_LEVEL.success}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`

  return {
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${height}" viewBox="0 0 ${size} ${height}">${STYLE}<g><title>${escape(title)}</title><rect width="${size}" height="${height}" fill="#000" fill-opacity="0"/>${twinned(mark)}</g></svg>`,
    width: size,
    height,
  }
}
