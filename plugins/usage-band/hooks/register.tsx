import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  ACTIVITY_GLYPH,
  MARK_GLYPH,
  CACHE_GLYPH,
  NO_CACHE,
  addCache,
  cacheColor,
  cacheOf,
  cacheShare,
  cacheTitle,
  EXPLAIN_GLYPH,
  FIVE_HOURS_MS,
  WEEK_MS,
  activityOf,
  barColor,
  BAR_CELLS,
  CONTEXT_CELLS,
  fillColor,
  barRuns,
  countActive,
  endedTasks,
  ageLine,
  formatAge,
  formatAgents,
  formatCommands,
  formatLeftDays,
  formatLeftHours,
  formatPace,
  leftTitle,
  paceTitle,
  formatPercent,
  formatReset,
  isFaded,
  isTimer,
  leftLevel,
  leftShare,
  live,
  readShared,
  withShared,
  paceColor,
  toSnapshot,
  contextFigures,
  windowPace,
  forecastOf,
  runsOutIn,
  runsOutTitle,
  formatSpanHours,
  formatSpanDays,
} from './format'
import { BLUE, CONTEXT_WIDTH, HEX_LEVEL, activitySvg, barsSvg, markSvg } from './svg'
import type { Meter, Note } from './svg'
import type { Compaction, Shared } from './format'
import { isTyped, loadSamples, remember } from './samples'
import { learnWords, wordsFor } from './words'

const snapshot = atom({ plugin: 'usage-band', key: 'snapshot' } as const, null)
// Moved every 30 seconds so the time left is redrawn in a quiet chat too.
const tick = atom({ plugin: 'usage-band', key: 'tick' } as const, 0)

// Subagents and teammates still at work: they spend the limits in the background.
const agents = atom({ plugin: 'usage-band', key: 'agents' } as const, 0)

// The prompt cache's share: the main loop's last turn, and the session's sum.
const cache = atom({ plugin: 'usage-band', key: 'cache' } as const, { last: null, session: NO_CACHE })
// The ids of the commands the main loop sent to the background and that the
// engine has not yet reported ended.
const commands = atom({ plugin: 'usage-band', key: 'commands' } as const, [])

// Whether the mobile app shows the lines that say what each part means.
const explaining = atom({ plugin: 'usage-band', key: 'explaining' } as const, false)

async function dropCommand($: EngineInterface, id: string): Promise<void> {
  await update($, commands, ids => ids.filter(held => held !== id))
}

// A host that keeps no agents refuses the list: the count stays as it was, and
// the hook that asked goes on.
async function countAgents($: EngineInterface): Promise<void> {
  try {
    const count = countActive(await $.agent.list())
    await update($, agents, () => count)
  } catch {
    // Nothing to count on this host.
  }
}

// The store key of the freshest limits any session read (Shared).
const SHARED = 'limits'

// The store is a file of the mod's: a failed read or write leaves the
// session's own figures as they are.
async function readStore($: EngineInterface): Promise<Shared | null> {
  try {
    return readShared(await $.store.get(SHARED))
  } catch {
    return null
  }
}

// Hands this session's reading to the others, when it is the newer one.
async function share($: EngineInterface): Promise<void> {
  const held = await read($, snapshot)

  if (held === null || held.limitsAt === null) {
    return
  }

  const stored = await readStore($)

  if (stored === null || stored.at < held.limitsAt) {
    try {
      await $.store.set(SHARED, { fiveHour: held.fiveHour, sevenDay: held.sevenDay, at: held.limitsAt })
    } catch {
      // Kept to this session.
    }
  }
}

// Takes a newer reading another session left in the store.
async function adopt($: EngineInterface): Promise<void> {
  const stored = await readStore($)

  if (stored !== null) {
    await update($, snapshot, held => (held === null ? held : withShared(held, stored)))
  }
}

// The context as /context counts it, against the auto-compact window, which
// the app's own indicator uses and which may be smaller than the model's
// window: a local estimate, no request. Null where the engine gives none;
// undefined where the call failed, which keeps the last count.
async function readCompaction($: EngineInterface): Promise<Compaction | null | undefined> {
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    const breakdown = usage.context.breakdown

    return breakdown && breakdown.rawMaxTokens > 0
      ? { tokens: breakdown.totalTokens, at: breakdown.rawMaxTokens, window: usage.context.window }
      : null
  } catch {
    return undefined
  }
}

// Bumped by each measure: a recount that started before one does not write
// its older figures over the measure's.
let measured = 0

// The context read again where no measure comes: a compaction is no turn,
// and /autocompact moves the auto-compact point without a word. Just after a
// compaction the engine has no percent until the next response: the bar then
// goes by the breakdown, or shows a dash where there is none.
async function recountContext($: EngineInterface): Promise<void> {
  const before = measured
  const [usage, compaction] = await Promise.all([$.session.usage().catch(() => null), readCompaction($)])

  if (before !== measured) {
    return
  }

  await update($, snapshot, held =>
    held === null
      ? held
      : {
          ...held,
          contextPercent: usage ? (usage.context.percent ?? null) : held.contextPercent,
          compaction: compaction === undefined ? held.compaction : compaction,
        },
  )
}

export const register: Register = on => {
  // The timer: a session that starts again must not add a second.
  let ticking: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // The limits a starting session holds are of an unknown age: of its last
    // response before a resume, say. They count as read at no known time, so
    // any reading in the store is taken over them and none is written.
    // A host that cannot tell them yet does not keep the row from starting.
    const usage = await $.session.usage().catch(() => ({ context: {}, rateLimits: [] }))
    const figures = { ...toSnapshot(usage, await $.clock.now()), limitsAt: null, compaction: (await readCompaction($)) ?? null }
    await update($, snapshot, () => figures)
    await adopt($)
    await loadSamples($)
    $.clock.after(0, () => learnWords($))
    ticking?.cancel()
    ticking = $.clock.every(30 * 1000, async () => {
      await countAgents($)
      await adopt($)
      await recountContext($)
      await update($, tick, n => (n + 1) % 2880)
    })
    await countAgents($)

    return result
  })

  // Pushed after each main-thread turn and when a rate-limit window moves a point.
  on('session.measure', async ($, e, next) => {
    measured += 1
    const at = await $.clock.now()
    // A measure that brings no limits keeps the last reading and its time.
    // The context moved: it is counted again against the auto-compact window.
    const compaction = e.changed.includes('context') ? await readCompaction($) : undefined

    await update($, snapshot, held => {
      const figures = { ...toSnapshot(e, at), compaction: compaction === undefined ? (held?.compaction ?? null) : compaction }

      return figures.limitsAt === null && held ? { ...figures, fiveHour: held.fiveHour, sevenDay: held.sevenDay, limitsAt: held.limitsAt } : figures
    })
    await share($)

    return next(e)
  })

  // The main conversation compacted: its context is counted again now, not
  // after the next turn, and once more 2 s later, since the engine may put the
  // new transcript in place only after the hooks return. A skipped compaction
  // left it as it was; one computed ahead of time is not in place yet.
  on('session.compact', async ($, e, next) => {
    const result = await next(e)

    if (e.agentId === undefined && e.trigger !== 'precompute' && result.skip === undefined) {
      await recountContext($)
      $.clock.after(2000, () => recountContext($))
    }

    return result
  })

  // /clear ends the conversation and goes on under a new session id with no
  // session.start: the cache's figures and the context were the old one's.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await update($, cache, () => ({ last: null, session: NO_CACHE }))
      await update($, snapshot, held => (held === null ? held : { ...held, contextPercent: null, compaction: null }))
    }

    return next(e)
  })

  // An agent is counted once it has started, and again when any turn ends: a
  // subagent's own turn ending is how it finishes. The engine may list it as
  // running for a moment after either, so each counts once more 2 s later.
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    $.clock.after(2000, () => countAgents($))

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await countAgents($)
    $.clock.after(2000, () => countAgents($))

    if (e.agentId === undefined) {
      const usage = result.usage ?? e.usage

      if (usage !== undefined) {
        const turn = cacheOf(usage)

        await update($, cache, held => ({ last: turn, session: addCache(held.session, turn) }))
      }
    }

    return result
  })

  // A command sent to the background is counted from the answer that says so,
  // until the engine's notification that it ended, or a stop. Read after the
  // call, from PostToolUse: a tool.call or tool.run hook that may match Bash
  // would turn off the move to the background (Ctrl+B) for it. A command moved
  // there by Ctrl+B is answered with its task id too, and counted alike.
  on('classic.PostToolUse', async ($, e, next) => {
    // Absent on the main thread: a subagent's commands are its own.
    if (e.agent_id === undefined) {
      const input = (e.tool_input ?? {}) as { command?: unknown; task_id?: unknown; shell_id?: unknown }

      if (e.tool_name === 'Bash') {
        const response = e.tool_response as { backgroundTaskId?: unknown } | null | undefined
        const id = typeof response?.backgroundTaskId === 'string' ? response.backgroundTaskId : ''
        const command = typeof input.command === 'string' ? input.command : ''

        if (id && !isTimer(command)) {
          await update($, commands, ids => (ids.includes(id) ? ids : [...ids, id]))
        }
      } else if (e.tool_name === 'TaskStop') {
        const id = typeof input.task_id === 'string' ? input.task_id : typeof input.shell_id === 'string' ? input.shell_id : ''

        if (id) {
          await dropCommand($, id)
        }
      }
    }

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    for (const id of e.origin.kind === 'task-notification' ? endedTasks(e.text) : []) {
      await dropCommand($, id)
    }

    // What the person typed says their language.
    if (isTyped(e)) {
      await remember($, e.text)
      $.clock.after(0, () => learnWords($))
    }

    return next(e)
  })

  // The desktop sets the rows of several mods far apart, with a line between,
  // when the band comes to it as a bare stack of them. Within a Box of one more
  // prop the stack is one piece to it, and the space between is this Box's: the
  // desktop's own step. Each row is drawn by itself, as
  // the engine's own stack of several has no space.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const { rows } = e.props

    if (e.surface !== 'desktop' || rows.length < 2) {
      return next(e)
    }

    const { Box } = $.ui.resolve(e)
    const bands = []

    for (const row of rows) {
      bands.push(await next({ ...e, props: { ...e.props, rows: [row] } }))
    }

    return (
      <Box flexDirection="column" gap="sm">
        {bands}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const figures = await read($, snapshot)
    // Read for the redraw alone: the write every 30 seconds brings the hook back.
    await read($, tick)

    if (e.props.hasSurvey || figures === null) {
      return next(e)
    }

    const table = $.ui.resolve(e)
    const { Box, Button, Text } = table
    const words = await wordsFor($)
    const now = await $.clock.now()
    const fiveHour = live(figures.fiveHour, now)
    const sevenDay = live(figures.sevenDay, now)
    const working = await read($, agents)
    const running = (await read($, commands)).length
    // First in the row: whether the session is at work or done.
    const activity = activityOf(e.props.isWorking, working, running)
    // Always there, grey at zero and blue while any works.
    const cached = await read($, cache)
    const share = cacheShare(cached.last)
    // The picture's colors are hex; the terminal's, theme keys.
    const notes: Note[] = [
      {
        text: formatPercent(share),
        icon: 'cache',
        title: cacheTitle(cached.last, cached.session, words),
        ...(share !== null ? { color: HEX_LEVEL[cacheColor(share)], ink: cacheColor(share) } : {}),
      },
      { text: String(working), icon: 'agents', title: words.agents(working), ...(working > 0 ? { color: BLUE, ink: 'suggestion' } : {}) },
      { text: String(running), icon: 'commands', title: words.commands(running), ...(running > 0 ? { color: BLUE, ink: 'suggestion' } : {}) },
    ]
    // Limits not read for five minutes, or of an unknown age, are drawn
    // faded, their age in the title.
    const stale = isFaded(figures, now)
    const said = (name: string, limit: typeof fiveHour) =>
      `${name} ${formatPercent(limit?.percentUsed ?? null)}${limit?.resetsAt ? ` · ${words.resets(formatReset(limit.resetsAt))}` : ''}${stale ? formatAge(figures.limitsAt, now, words) : ''}`
    const aged = (title: string | undefined) =>
      title === undefined || !stale ? title : `${title}\n${ageLine(figures.limitsAt, now, words)}`
    // A limit's bar: the pace mark and the forecast on it; where the limit runs
    // out before the reset at this rate, the time after it is the run-out.
    const limitMeter = (
      name: string,
      limit: typeof fiveHour,
      length: number,
      leftOf: (limit: typeof fiveHour, now: number) => string,
      spanOf: (ms: number) => string,
      said: string,
    ) => {
      const pace = windowPace(limit, length, now)
      const forecast = forecastOf(pace)
      const runsOut = runsOutIn(limit, length, now)
      const reset = leftTitle(name, limit, now, words)

      // The bar's tooltip says what its marks are, once there is a pace.
      const title = [said, ...(pace !== null ? [words.paceMark] : []), ...(forecast !== null ? [words.forecast(formatPercent(forecast))] : [])].join('\n')

      return {
        title,
        left: runsOut === null ? leftOf(limit, now) : spanOf(runsOut),
        leftShare: leftShare(limit, length, now),
        pace,
        ...(forecast !== null ? { forecast } : {}),
        ...(runsOut !== null ? { isRunOut: true } : {}),
        paceTitle: aged(paceTitle(name, limit, length, now, words)),
        leftTitle: aged(runsOut === null ? reset : [runsOutTitle(limit, length, now, words), reset?.split('\n')[0]].filter(Boolean).join('\n')),
        stale,
      }
    }
    const meters: Meter[] = [
      { ...contextFigures(figures.contextPercent, figures.compaction, words), left: '', leftShare: null, pace: null, width: CONTEXT_WIDTH },
      {
        percent: fiveHour?.percentUsed ?? null,
        ...limitMeter(words.inText.fiveHour, fiveHour, FIVE_HOURS_MS, formatLeftHours, formatSpanHours, said(words.fiveHour, fiveHour)),
      },
      {
        percent: sevenDay?.percentUsed ?? null,
        ...limitMeter(words.inText.sevenDay, sevenDay, WEEK_MS, formatLeftDays, formatSpanDays, said(words.sevenDay, sevenDay)),
      },
    ]

    // Where the surface draws Svg, the band is one picture of rounded bars.
    // Its colors are fixed, not the theme's. The terminal's table has no Svg:
    // it keeps the line of glyphs below.
    // A phone is narrow and has no pointer: each meter gets a row and a name,
    // and a button opens what the tooltips say elsewhere.
    if (e.surface === 'mobile' && 'Svg' in table) {
      const { Svg } = table
      const state = activitySvg(activity, words[activity])
      const sign = markSvg(words.about)
      const NAMES = ['ctx', '5h', '7d']
      const rows = [barsSvg([{ ...meters[0]!, label: NAMES[0] }], notes), ...meters.slice(1).map((m, i) => barsSvg([{ ...m, label: NAMES[i + 1] }]))]
      const isOpen = await read($, explaining)
      const lines = [
        `ctx · ${meters[0]!.title}: ${words.howFull}`,
        ...meters.slice(1).flatMap((m, i) => [`${NAMES[i + 1]} · ${m.title?.split('\n')[0]}`, ...[m.title?.split('\n').slice(1).join('\n'), m.paceTitle, m.leftTitle].filter(Boolean).flatMap(t => t!.split('\n')).filter(t => !t.startsWith(words.leftColors)).map(t => `   ${t}`)]),
        ...notes[0]!.title!.split('\n'),
        words.leftColors,
        words.signs,
      ]

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Svg source={sign.source} alt={words.about} width={sign.width} height={sign.height} />
            <Svg source={state.source} alt={words[activity]} width={state.width} height={state.height} />
            <Svg source={rows[0]!.source} alt={[meters[0]!.title, ...notes.map(n => n.title)].join(', ')} width={rows[0]!.width} height={rows[0]!.height} />
            <Button
              key="explain"
              label={EXPLAIN_GLYPH}
              plain
              {...(isOpen ? { variant: 'primary' as const } : {})}
              onPress={() => update($, explaining, open => !open)}
            />
          </Box>
          {rows.slice(1).map((row, i) => (
            <Box key={`limit-${i}`} paddingLeft={4}>
              <Svg source={row.source} alt={meters[i + 1]!.title ?? ''} width={row.width} height={row.height} />
            </Box>
          ))}
          {isOpen ? (
            <Box key="explained" flexDirection="column">
              {lines.map((line, i) => (
                <Text key={`line-${i}`} dimColor={line.startsWith('   ')} wrap="wrap">
                  {line.trim()}
                </Text>
              ))}
            </Box>
          ) : null}
        </Box>
      )
    }

    if (e.surface !== 'terminal' && 'Svg' in table) {
      const { Svg } = table
      const picture = barsSvg(meters, notes)
      const state = activitySvg(activity, words[activity])
      const sign = markSvg(words.about)
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Svg source={sign.source} alt={words.about} isInteractive width={sign.width} height={sign.height} />
            <Svg source={state.source} alt={words[activity]} isInteractive width={state.width} height={state.height} />
            <Svg
              source={picture.source}
              alt={[...meters.flatMap(m => [m.title, m.paceTitle, m.leftTitle]), ...notes.map(n => n.title)].filter(Boolean).join(', ')}
              isInteractive
              width={picture.width}
              height={picture.height}
            />
          </Box>
        </Box>
      )
    }

    // One Text of nested runs, so the whole band is one line: a bar is block
    // glyphs, then its pace and the time left until the reset in its color.
    // The percent is written over the bar's middle cells: inverse over the
    // fill, in the bar's color over the track.
    // A mark is a bright notch, the forecast faint shaded cells in the color
    // the bar would reach.
    const meter = ({ percent, left, leftShare: share, pace, stale: faded = false, fillShare, mark, forecast, isRunOut = false }: Meter, cells = BAR_CELLS) => {
      const color = fillColor(percent, pace)
      const marks = {
        ...(pace !== null ? { pace: pace.expected / 100 } : {}),
        ...(forecast !== undefined ? { forecast: forecast / 100 } : {}),
        cells,
        tags: {
          ...(pace !== null ? { pace: formatPace(pace) } : {}),
          ...(left ? { left: isRunOut ? `⚠ ${left}` : left } : {}),
        },
      }
      // A figure over the fill is inverse in the fill's color; over the track,
      // in its own.
      const own = (tag: 'pace' | 'left' | undefined) =>
        tag === 'pace' && pace !== null ? paceColor(pace) : tag === 'left' ? (isRunOut ? 'error' : share === null ? 'subtle' : leftLevel(share)) : color

      return barRuns(percent, fillShare, mark, marks).map(part =>
        part.notch ? (
          <Text bold dimColor={faded}>
            {part.text}
          </Text>
        ) : part.ahead ? (
          <Text color={barColor(Math.min(100, forecast ?? 0))} dimColor>
            {part.text}
          </Text>
        ) : part.label ? (
          <Text color={part.filled ? color : own(part.tag)} bold inverse={part.filled} dimColor={faded}>
            {part.text}
          </Text>
        ) : part.filled ? (
          <Text color={color} dimColor={faded}>
            {part.text}
          </Text>
        ) : (
          <Text dimColor>{part.text}</Text>
        ),
      )
    }

    const dot = <Text dimColor>{'  ·  '}</Text>

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          <Text dimColor>{MARK_GLYPH}</Text>
          <Text color={activity === 'working' ? 'suggestion' : 'success'} bold>
            {ACTIVITY_GLYPH[activity]}
          </Text>
          <Text wrap="truncate-end">
            {meter(meters[0]!, CONTEXT_CELLS)}
            {dot}
            {meter(meters[1]!)}
            {dot}
            {meter(meters[2]!)}
            {notes.map(note => [
              dot,
              <Text color={note.ink ?? 'subtle'}>
                {note.icon === 'cache'
                  ? `${CACHE_GLYPH} ${note.text}`
                  : note.icon === 'agents'
                  ? formatAgents(Number(note.text))
                  : note.icon === 'commands'
                    ? formatCommands(Number(note.text))
                    : note.text}
              </Text>,
            ])}
          </Text>
        </Box>
      </Box>
    )
  })
}
