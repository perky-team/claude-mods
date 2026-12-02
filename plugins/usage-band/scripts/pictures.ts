// Draws the pictures in docs/ with the mod's own svg.ts, on sample figures:
//
//   node scripts/pictures.ts        (from plugins/usage-band, Node 23.6 or later)
//
// Each picture is the row as Claude Code Desktop draws it under a dark or a
// light color scheme: the activity mark, then the meters and the notes. The
// compact button is a native button of the app, not part of the SVG, so the
// pictures leave it out.

import { registerHooks } from 'node:module'
import { writeFileSync } from 'node:fs'

// The hooks import one another without an extension, as the engine's bundler
// takes them; Node needs `.ts` spelled out.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && !/\.[a-z]+$/.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context)
      } catch {
        // Not a file of that name: resolved as written below.
      }
    }

    return nextResolve(specifier, context)
  },
})

const { activitySvg, barsSvg, BLUE, HEX_LEVEL } = await import('../hooks/svg.ts')
const { cacheColor, formatPercent } = await import('../hooks/format.ts')

type Sample = {
  file: string
  activity: 'working' | 'done'
  context: number
  fiveHour: { percent: number; delta: number; left: string; minutesLeft: number }
  weekly: { percent: number; delta: number; left: string; minutesLeft: number }
  cache: number
  agents: number
  commands: number
}

const FIVE_HOURS = 5 * 60
const WEEK = 7 * 24 * 60

const SAMPLES: Sample[] = [
  {
    file: 'band.svg',
    activity: 'done',
    context: 38,
    fiveHour: { percent: 46, delta: 9, left: '03:08', minutesLeft: 3 * 60 + 8 },
    weekly: { percent: 61, delta: -6, left: '2:07:15', minutesLeft: (2 * 24 + 7) * 60 + 15 },
    cache: 94,
    agents: 0,
    commands: 0,
  },
  {
    file: 'state-calm.svg',
    activity: 'done',
    context: 12,
    fiveHour: { percent: 18, delta: -9, left: '03:40', minutesLeft: 3 * 60 + 40 },
    weekly: { percent: 34, delta: -8, left: '4:02:10', minutesLeft: (4 * 24 + 2) * 60 + 10 },
    cache: 97,
    agents: 0,
    commands: 0,
  },
  {
    file: 'state-fast.svg',
    activity: 'working',
    context: 74,
    fiveHour: { percent: 92, delta: 20, left: '01:25', minutesLeft: 85 },
    weekly: { percent: 81, delta: 22, left: '2:20:30', minutesLeft: (2 * 24 + 20) * 60 + 30 },
    cache: 41,
    agents: 0,
    commands: 0,
  },
  {
    file: 'state-agents.svg',
    activity: 'working',
    context: 55,
    fiveHour: { percent: 63, delta: -21, left: '00:48', minutesLeft: 48 },
    weekly: { percent: 96, delta: -1, left: '0:05:12', minutesLeft: 5 * 60 + 12 },
    cache: 88,
    agents: 3,
    commands: 1,
  },
]

// A panel of the app's ground behind the row, light under a light scheme.
const PAD = 16
const GAP = 8

const draw = (s: Sample): string => {
  const mark = activitySvg(s.activity, s.activity === 'working' ? 'Working' : 'Done')
  const bars = barsSvg(
    [
      { percent: s.context, left: '', leftShare: null, pace: null },
      {
        percent: s.fiveHour.percent,
        left: s.fiveHour.left,
        leftShare: s.fiveHour.minutesLeft / FIVE_HOURS,
        pace: { expected: s.fiveHour.percent - s.fiveHour.delta, delta: s.fiveHour.delta },
      },
      {
        percent: s.weekly.percent,
        left: s.weekly.left,
        leftShare: s.weekly.minutesLeft / WEEK,
        pace: { expected: s.weekly.percent - s.weekly.delta, delta: s.weekly.delta },
      },
    ],
    [
      { text: formatPercent(s.cache), icon: 'cache', color: HEX_LEVEL[cacheColor(s.cache)] },
      { text: String(s.agents), icon: 'agents', ...(s.agents > 0 ? { color: BLUE } : {}) },
      { text: String(s.commands), icon: 'commands', ...(s.commands > 0 ? { color: BLUE } : {}) },
    ],
  )
  const width = PAD + mark.width + GAP + bars.width + PAD
  const height = 42
  const top = (height - bars.height) / 2

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">` +
    '<style>.panel{fill:#1f1f1e}@media (prefers-color-scheme: light){.panel{fill:#f5f4ef}}</style>' +
    `<rect class="panel" width="${width}" height="${height}" rx="10"/>` +
    `<g transform="translate(${PAD} ${top})">${mark.source}</g>` +
    `<g transform="translate(${PAD + mark.width + GAP} ${top})">${bars.source}</g>` +
    '</svg>\n'
  )
}

const docs = new URL('../docs/', import.meta.url)

for (const sample of SAMPLES) {
  writeFileSync(new URL(sample.file, docs), draw(sample))
  console.log(`docs/${sample.file}`)
}
