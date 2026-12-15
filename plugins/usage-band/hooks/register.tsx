import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  ACTIVITY_GLYPH,
  ACTIVITY_TITLE,
  MENU_GLYPH,
  MENU_TIP,
  EXPLAIN_FOOT,
  CACHE_GLYPH,
  NO_CACHE,
  addCache,
  cacheColor,
  cacheOf,
  cacheShare,
  cacheTitle,
  EXPLAIN_GLYPH,
  LEFT_COLORS,
  TIP_GROUND,
  TIP_INK,
  COMPACT_QUEUED,
  COMPACT_QUEUED_GLYPH,
  COMPACT_RUNNING,
  notCompacted,
  FIVE_HOURS_MS,
  WEEK_MS,
  activityOf,
  barColor,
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
} from './format'
import { buttonLabel, flushQuick, heardQuick, quickAnswered, quickCarried, readQuick, sendQuick, startQuick } from './quick'
import { BLUE, HEX_LEVEL, activitySvg, barsSvg } from './svg'
import type { Meter, Note } from './svg'
import type { Compaction, Shared } from './format'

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

// The button left of the context bar opens a menu: /compact and the quick
// messages. A press opens it and a second one picks, so a stray click runs nothing.
const menu = atom({ plugin: 'usage-band', key: 'menu' } as const, false)
// From the press on /compact until the compaction is done or refused.
const queued = atom({ plugin: 'usage-band', key: 'compactQueued' } as const, false)
// Whether the main loop's turn runs, from its own start and end: read at the
// press, not from a drawing that may be older than the turn's end.
const inTurn = atom({ plugin: 'usage-band', key: 'inTurn' } as const, false)
// A compaction whose command never settles does not hold the button for good.
const QUEUED_MS = 5 * 60 * 1000
// Each compaction carries a number of its own, so a timer left from an
// earlier one changes nothing of a later one.
let compaction = 0
// Whether the mobile app shows the lines that say what each part means.
const explaining = atom({ plugin: 'usage-band', key: 'explaining' } as const, false)

const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^usage-band:\s*/, '')

// /compact as the person would type it: the engine queues it while a turn
// runs and runs it once the session is idle, in a desktop's session too, where
// `$.session.compact` is not available. Where the command is refused, the
// direct call; where both are, the first refusal's reason.
async function runCompact($: EngineInterface, token: number): Promise<void> {
  try {
    await $.command.run({ command: 'compact' })
  } catch (refused) {
    try {
      const result = await $.session.compact()

      if (result.skip !== undefined) {
        $.ui.toast(notCompacted(result.skip))
      }
    } catch {
      $.ui.toast(notCompacted(reasonOf(refused)))
    }
  } finally {
    if (token === compaction) {
      await update($, queued, () => false)
    }
  }
}

async function pressCompact($: EngineInterface): Promise<void> {
  // Already asked for: it runs once the turn ends, or runs now.
  if (await read($, queued)) {
    $.ui.toast((await read($, inTurn)) ? COMPACT_QUEUED : COMPACT_RUNNING)

    return
  }

  const token = ++compaction

  await update($, queued, () => true)
  $.clock.after(QUEUED_MS, async () => {
    if (token === compaction) {
      await update($, queued, () => false)
    }
  })

  if (await read($, inTurn)) {
    $.ui.toast(COMPACT_QUEUED)
  }

  // Not awaited: a queued command resolves only once it has run.
  void runCompact($, token)
}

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

export const register: Register = (on, options) => {
  // The timer: a session that starts again must not add a second.
  let ticking: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // The limits a starting session holds are of an unknown age: of its last
    // response before a resume, say. They count as read at no known time, so
    // any reading in the store is taken over them and none is written.
    const figures = { ...toSnapshot(await $.session.usage(), await $.clock.now()), limitsAt: null, compaction: (await readCompaction($)) ?? null }
    await update($, snapshot, () => figures)
    await adopt($)
    // The menu starts closed and /compact at rest: a timer or a command of an
    // earlier load is not this one's.
    compaction += 1
    await update($, menu, () => false)
    await update($, queued, () => false)
    await update($, inTurn, () => false)

    ticking?.cancel()
    ticking = $.clock.every(30 * 1000, async () => {
      await countAgents($)
      await adopt($)
      await recountContext($)
      await update($, tick, n => (n + 1) % 2880)
    })
    await countAgents($)
    await startQuick($, options?.quickMessages)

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

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, inTurn, () => true)
    }

    return next(e)
  })

  // A request of the main loop carries what was handed to the turn before it.
  on('turn.step', async function* ($, e, next) {
    const asked = e.agentId === undefined ? quickCarried() : null
    const result = yield* next(e)

    quickAnswered(asked, result.answer)

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await countAgents($)
    $.clock.after(2000, () => countAgents($))

    if (e.agentId === undefined) {
      await update($, inTurn, () => false)
      await flushQuick($, e.isAborted)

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

    // What the person typed, here or over Remote Control, says their language.
    if ((e.origin.kind === 'composer' || e.origin.kind === 'bridge') && !e.command) {
      await heardQuick($, e.text)
    }

    return next(e)
  })

  // The desktop sets the rows of several mods far apart, with a line between,
  // when the band comes to it as a bare stack of them. Within a Box of one more
  // prop the stack is one piece to it, and the space between is this Box's: the
  // same step as between the bars and the menu. Each row is drawn by itself, as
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
        title: cacheTitle(cached.last, cached.session),
        ...(share !== null ? { color: HEX_LEVEL[cacheColor(share)], ink: cacheColor(share) } : {}),
      },
      { text: String(working), icon: 'agents', title: `Agents at work: ${working}`, ...(working > 0 ? { color: BLUE, ink: 'suggestion' } : {}) },
      { text: String(running), icon: 'commands', title: `Background commands: ${running}`, ...(running > 0 ? { color: BLUE, ink: 'suggestion' } : {}) },
    ]
    // Limits not read for five minutes, or of an unknown age, are drawn
    // faded, their age in the title.
    const stale = isFaded(figures, now)
    const said = (name: string, limit: typeof fiveHour) =>
      `${name} ${formatPercent(limit?.percentUsed ?? null)}${limit?.resetsAt ? ` · resets ${formatReset(limit.resetsAt)}` : ''}${stale ? formatAge(figures.limitsAt, now) : ''}`
    const aged = (title: string | undefined) =>
      title === undefined || !stale ? title : `${title}\n${ageLine(figures.limitsAt, now)}`
    const meters: Meter[] = [
      { ...contextFigures(figures.contextPercent, figures.compaction), left: '', leftShare: null, pace: null },
      {
        percent: fiveHour?.percentUsed ?? null,
        left: formatLeftHours(fiveHour, now),
        leftShare: leftShare(fiveHour, FIVE_HOURS_MS, now),
        pace: windowPace(fiveHour, FIVE_HOURS_MS, now),
        title: said('5-hour limit', fiveHour),
        paceTitle: aged(paceTitle('5-hour limit', fiveHour, FIVE_HOURS_MS, now)),
        leftTitle: aged(leftTitle('5-hour limit', fiveHour, now)),
        stale,
      },
      {
        percent: sevenDay?.percentUsed ?? null,
        left: formatLeftDays(sevenDay, now),
        leftShare: leftShare(sevenDay, WEEK_MS, now),
        pace: windowPace(sevenDay, WEEK_MS, now),
        title: said('Weekly limit', sevenDay),
        paceTitle: aged(paceTitle('weekly limit', sevenDay, WEEK_MS, now)),
        leftTitle: aged(leftTitle('weekly limit', sevenDay, now)),
        stale,
      },
    ]

    // Where the surface draws Svg, the band is one picture of rounded bars.
    // Its colors are fixed, not the theme's. The terminal's table has no Svg:
    // it keeps the line of glyphs below.
    // Always left of the context bar: a bubble, and an hourglass while a
    // compaction waits. The glyph is the label, which every
    // surface draws (a desktop draws a Button's label alone, without color).
    const isOpenMenu = await read($, menu)
    const isQueued = await read($, queued)
    // Under the pointer a card says what it opens, while closed, laid over the row beside
    // the button so nothing moves: a band's card cannot rise above its row.
    const items = await readQuick($)
    // An option set empty leaves no menu, and no button for one.
    const menuButton = items.length === 0 ? null : (
      <Box key="menu-tip">
        <Button
          key="menu"
          label={isQueued ? COMPACT_QUEUED_GLYPH : MENU_GLYPH}
          plain
          {...(isOpenMenu || isQueued ? { variant: 'primary' as const } : {})}
          onPress={() => update($, menu, open => !open)}
        />
        {isOpenMenu ? null : (
          <Box position="absolute" left={4} top={0} display="none" hover={{ display: 'flex' }} backgroundColor={TIP_GROUND} paddingX={1}>
            <Text color={TIP_INK}>{MENU_TIP}</Text>
          </Box>
        )}
      </Box>
    )
    // Under the row, a button for each, set apart from the bars by the desktop's
    // own step of space (none in the terminal): a pick runs and closes the menu.
    const menuRow = isOpenMenu && items.length > 0 ? (
      <Box key="menu-row" flexDirection="row" flexWrap="wrap" alignItems="center" columnGap="sm" rowGap="sm" marginTop="sm" paddingLeft={3}>
        {items.map((item, i) => (
          <Button
            key={item.text === '/compact' ? 'compact' : `quick-${i}`}
            label={buttonLabel(item)}
            onPress={async () => {
              await update($, menu, () => false)
              // /compact has its own hourglass and its own way round a refusal.
              await (item.text === '/compact' ? pressCompact($) : sendQuick($, i))
            }}
          />
        ))}
      </Box>
    ) : null

    // A phone is narrow and has no pointer: each meter gets a row and a name,
    // and a button opens what the tooltips say elsewhere.
    if (e.surface === 'mobile' && 'Svg' in table) {
      const { Svg } = table
      const state = activitySvg(activity, ACTIVITY_TITLE[activity])
      const NAMES = ['ctx', '5h', '7d']
      const rows = [barsSvg([{ ...meters[0]!, label: NAMES[0] }], notes), ...meters.slice(1).map((m, i) => barsSvg([{ ...m, label: NAMES[i + 1] }]))]
      const isOpen = await read($, explaining)
      const lines = [
        `ctx · ${meters[0]!.title}: how full this conversation is; ${MENU_GLYPH} opens the quick messages and commands.`,
        ...meters.slice(1).flatMap((m, i) => [`${NAMES[i + 1]} · ${m.title}`, ...[m.paceTitle, m.leftTitle].filter(Boolean).flatMap(t => t!.split('\n')).filter(t => !t.startsWith(LEFT_COLORS)).map(t => `   ${t}`)]),
        ...notes[0]!.title!.split('\n'),
        LEFT_COLORS,
        EXPLAIN_FOOT,
      ]

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Svg source={state.source} alt={ACTIVITY_TITLE[activity]} width={state.width} height={state.height} />
            {menuButton}
            <Svg source={rows[0]!.source} alt={[meters[0]!.title, ...notes.map(n => n.title)].join(', ')} width={rows[0]!.width} height={rows[0]!.height} />
            <Button
              key="explain"
              label={EXPLAIN_GLYPH}
              plain
              {...(isOpen ? { variant: 'primary' as const } : {})}
              onPress={() => update($, explaining, open => !open)}
            />
          </Box>
          {menuRow}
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
      const state = activitySvg(activity, ACTIVITY_TITLE[activity])
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Svg source={state.source} alt={ACTIVITY_TITLE[activity]} isInteractive width={state.width} height={state.height} />
            {menuButton}
            <Svg
              source={picture.source}
              alt={[...meters.flatMap(m => [m.title, m.paceTitle, m.leftTitle]), ...notes.map(n => n.title)].filter(Boolean).join(', ')}
              isInteractive
              width={picture.width}
              height={picture.height}
            />
          </Box>
          {menuRow}
        </Box>
      )
    }

    // One Text of nested runs, so the whole band is one line: a bar is block
    // glyphs, then its pace and the time left until the reset in its color.
    // The percent is written over the bar's middle cells: inverse over the
    // fill, in the bar's color over the track.
    const meter = ({ percent, left, leftShare: share, pace, stale: faded = false, fillShare, mark }: Meter) => {
      const color = barColor(percent)

      return [
        ...barRuns(percent, fillShare, mark).map(part =>
          part.label ? (
            <Text color={color} bold inverse={part.filled} dimColor={faded}>
              {part.text}
            </Text>
          ) : part.filled ? (
            <Text color={color} dimColor={faded}>
              {part.text}
            </Text>
          ) : (
            <Text dimColor>{part.text}</Text>
          ),
        ),
        pace ? (
          <Text color={paceColor(pace)} dimColor={faded}>
            {` ${formatPace(pace)}`}
          </Text>
        ) : null,
        left ? (
          <Text color={share === null ? 'subtle' : leftLevel(share)} dimColor={faded}>
            {` ${left}`}
          </Text>
        ) : null,
      ]
    }

    const dot = <Text dimColor>{'  ·  '}</Text>

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          <Text color={activity === 'working' ? 'suggestion' : 'success'} bold>
            {ACTIVITY_GLYPH[activity]}
          </Text>
          {menuButton}
          <Text wrap="truncate-end">
            {meter(meters[0]!)}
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
        {menuRow}
      </Box>
    )
  })
}
