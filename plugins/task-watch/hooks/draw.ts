// What each row of the band shows, and the small picture a desktop draws at
// its start. Nothing here touches the engine.

import type { Ended, Watched } from '../types'
import { formatShort, isService, nameOf, plain, progressOf } from './logic'
import type { Progress } from './logic'
import { listed, tooltip } from './tooltip'
import { ENGLISH_WORDS } from './words'
import type { Words } from './words'

// The state a row is in: its mark and its color.
export type Tone = 'running' | 'warn' | 'service' | 'ok' | 'bad' | 'stopped'

export const MARK: Record<Tone, string> = {
  running: '▸',
  warn: '⚠',
  service: '◆',
  ok: '✓',
  bad: '✗',
  stopped: '■',
}

// Theme keys, for the terminal's text.
export const THEME: Record<Tone, string> = {
  running: 'subtle',
  warn: 'warning',
  service: 'merged',
  ok: 'success',
  bad: 'error',
  stopped: 'subtle',
}

export type Row = {
  id: string
  tone: Tone
  name: string
  // Against the usual time of earlier runs; null for none, a service, or ended work.
  progress: Progress | null
  // The time part: "11m / ~27m · ⏳16m", "1h 20m", "26m · exit 1".
  time: string
  // That it stands in a queue or waits, in a word or two; empty otherwise.
  wait: string
  // The watcher's line on what it is doing now.
  status: string
  // Why it looks wrong; empty when it does not.
  warn: string
  // What the pointer's tooltip says: the name, then a list of the figures in
  // words, the command and the end of its output.
  tip: string
}

// The warning of a suspect verdict that gave no reason: the row draws the mark.
export const WARN_ONLY = '⚠'

// What the row's figures mean, in words, for the pointer's tooltip: the row
// itself has none of the mod's own.
export const explain = (work: Watched, now: number, words: Words = ENGLISH_WORDS): string[] => {
  const elapsed = now - work.startedAt
  const running = formatShort(elapsed)
  const lines: string[] = []

  if (isService(work)) {
    lines.push(words.service(running))
  } else if (work.kind === 'agent') {
    lines.push(words.agent(running))
  } else if (!work.usualMs) {
    lines.push(words.running(running), words.first)
  } else {
    const usual = formatShort(work.usualMs)
    const progress = progressOf(elapsed, work.usualMs)!

    lines.push(
      words.running(running),
      progress.over
        ? words.over(usual, formatShort(elapsed - work.usualMs))
        : words.left(usual, progress.percent, formatShort(work.usualMs - elapsed)),
    )
  }

  if (work.activity) {
    lines.push({ queue: words.atQueue, wait: words.atWait, busy: words.atWork }[work.activity])
  }

  if (work.warn) {
    const silent = /^⏸ (.+)$/.exec(work.warn)?.[1]

    lines.push(words.wrong(silent ? words.silent(silent) : work.warn === WARN_ONLY ? words.suspicious : work.warn))
  }

  if (work.status) {
    lines.push(words.now(work.status))
  }

  return lines
}

export const rowOf = (work: Watched, now: number, words: Words = ENGLISH_WORDS): Row => {
  const elapsed = now - work.startedAt
  const service = isService(work)
  const progress = service ? null : progressOf(elapsed, work.usualMs)
  const tone: Tone = work.warn ? 'warn' : service ? 'service' : 'running'
  const name = nameOf(work)
  const head = work.kind === 'command' ? `$ ${plain(work.command.slice(0, 300))}` : ''

  return {
    id: work.id,
    tone,
    name,
    progress,
    time: progress?.text ?? formatShort(elapsed),
    wait: work.activity === 'queue' ? words.queued : work.activity === 'wait' ? words.waits : '',
    status: work.status && work.status !== name ? work.status : '',
    // A warning with no reason is the mark alone.
    warn: work.warn === WARN_ONLY ? '' : (work.warn ?? ''),
    tip: [listed(name, [...explain(work, now, words), head, work.tail ? words.output : ''].filter(Boolean)), work.tail ?? ''].filter(Boolean).join('\n'),
  }
}

export const endedRowOf = (work: Ended, words: Words = ENGLISH_WORDS): Row => {
  const ran = formatShort(work.ranMs)

  return {
    id: work.id,
    tone: work.ok ? 'ok' : work.stopped ? 'stopped' : 'bad',
    name: work.name,
    progress: null,
    // The row shows an exit code, which reads in any language; the engine's
    // own word for a failure stays in the tooltip.
    time: work.detail.startsWith('exit ') ? `${ran} · ${work.detail}` : ran,
    wait: '',
    status: '',
    warn: '',
    tip: listed(work.name, [work.ok ? words.ended(ran) : work.stopped ? words.stopped(ran) : words.failed(ran, work.detail)]),
  }
}

// The rows of the band: work still running in the order it started, then
// work that ended a moment ago.
export const rowsOf = (watched: readonly Watched[], ended: readonly Ended[], now: number, words: Words = ENGLISH_WORDS): Row[] => [
  ...watched.map(work => rowOf(work, now, words)),
  ...ended.filter(work => !watched.some(w => w.id === work.id)).map(work => endedRowOf(work, words)),
]

// The terminal's bar: ten cells, the percent over the middle ones.
const BAR_CELLS = 10

// The bar's cells as runs of one look: `filled` whether a cell stands in the
// fill, `label` whether it holds the percent.
export type BarRun = { text: string; filled: boolean; label: boolean }

export const barRuns = (percent: number): BarRun[] => {
  const label = `${percent}%`
  const filled = Math.min(BAR_CELLS, Math.round((percent / 100) * BAR_CELLS))
  const start = Math.floor((BAR_CELLS - label.length) / 2)
  const runs: BarRun[] = []

  for (let i = 0; i < BAR_CELLS; i++) {
    const inLabel = i >= start && i < start + label.length
    const cell = { filled: i < filled, label: inLabel }
    const char = inLabel ? label[i - start]! : cell.filled ? '█' : '░'
    const last = runs[runs.length - 1]

    if (last && last.filled === cell.filled && last.label === cell.label) {
      last.text += char
    } else {
      runs.push({ text: char, ...cell })
    }
  }

  return runs
}

// --- The desktop's picture: the mark and, for a task with a usual time, the bar.

const HEX: Record<Tone, string> = {
  running: '#8b93a1',
  warn: '#f59e0b',
  service: '#a78bfa',
  ok: '#22c55e',
  bad: '#ef4444',
  stopped: '#8b93a1',
}
const BAR_FILL: Record<Tone, string> = { ...HEX, running: '#60a5fa' }
const TRACK = '#8b93a1'
const INK = '#111827'
// Each color's darker twin for a light app, as usage-band draws them.
const LIGHT: Readonly<Record<string, string>> = {
  '#8b93a1': '#6b7280',
  '#f59e0b': '#b45309',
  '#a78bfa': '#7c3aed',
  '#22c55e': '#15803d',
  '#ef4444': '#dc2626',
  '#60a5fa': '#2563eb',
  [INK]: '#ffffff',
}

const BAR = 96
const BAR_HEIGHT = 14
const MARK_WIDTH = 14
const GAP = 8
const HEIGHT = 18

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Every fill gets its light twin, read under a light color scheme.
const twinned = (body: string): string =>
  body.replace(/<[a-z]+ [^>]*>/g, tag => {
    const fill = /\sfill="(#[0-9a-f]{6})"/.exec(tag)?.[1]
    const twin = fill ? LIGHT[fill] : undefined

    return twin ? tag.replace(/^<([a-z]+) /, `<$1 class="f" style="--lf:${twin}" `) : tag
  })

const STYLE = '<style>@media (prefers-color-scheme: light){.f{fill:var(--lf)}}</style>'
const FONT = 'font-family="ui-sans-serif, system-ui, sans-serif"'

// An eye at the start of each row: which mod the row is of, and in its tooltip
// what the row shows.
export const MARK_GLYPH = '◎'
export const markSvg = (about: string): { source: string; width: number; height: number } => ({
  source:
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="18" viewBox="0 0 16 18"><style>.eye{fill:none;stroke:${TRACK};stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}@media (prefers-color-scheme: light){.eye{stroke:${LIGHT[TRACK]}}}</style>` +
    `<g><title>${escape(about)}</title><rect width="16" height="18" fill="#000" fill-opacity="0"/><path class="eye" d="M1.2 9S3.7 4.4 8 4.4 14.8 9 14.8 9 12.3 13.6 8 13.6 1.2 9 1.2 9z"/><circle class="eye" cx="8" cy="9" r="2"/></g></svg>`,
  width: 16,
  height: 18,
})

export const rowSvg = (row: Row): { source: string; width: number; height: number } => {
  const color = HEX[row.tone]
  let body = `<text x="${MARK_WIDTH / 2}" y="13.5" text-anchor="middle" ${FONT} font-size="13" font-weight="700" fill="${color}">${MARK[row.tone]}</text>`
  let width = MARK_WIDTH

  if (row.progress !== null) {
    const x = MARK_WIDTH + GAP
    const y = (HEIGHT - BAR_HEIGHT) / 2
    const fill = Math.max(BAR_HEIGHT, (BAR * row.progress.percent) / 100)
    const paint = BAR_FILL[row.tone]
    const id = `tw-${Math.round(fill * 10)}-${row.tone}`
    const label = (ink: string, clip: string) =>
      `<text x="${x + BAR / 2}" y="${y + 10}" text-anchor="middle" ${FONT} font-size="10" font-weight="700" fill="${ink}"${clip}>${row.progress!.percent}%</text>`

    body += `<rect x="${x}" y="${y}" width="${BAR}" height="${BAR_HEIGHT}" rx="${BAR_HEIGHT / 2}" fill="${TRACK}" fill-opacity="0.3"/>`
    body += `<rect x="${x}" y="${y}" width="${fill}" height="${BAR_HEIGHT}" rx="${BAR_HEIGHT / 2}" fill="${paint}"/>`
    body += label(paint, '')
    body += `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${fill}" height="${BAR_HEIGHT}"/></clipPath>`
    body += label(INK, ` clip-path="url(#${id})"`)
    width = x + BAR
  }

  // The tooltip covers the whole picture, its gaps too.
  const tip = row.tip ? `<title>${escape(tooltip(row.tip))}</title><rect width="${width}" height="${HEIGHT}" fill="#000" fill-opacity="0"/>` : ''
  width = Math.ceil(width + 1)

  return {
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">${STYLE}<g>${tip}${twinned(body)}</g></svg>`,
    width,
    height: HEIGHT,
  }
}
