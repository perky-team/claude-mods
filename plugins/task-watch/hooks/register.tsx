import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { MARK_GLYPH, MARK, THEME, barRuns, markSvg, rowSvg, rowsOf } from './draw'
import type { Row } from './draw'
import { ACK_DESCRIPTION, ACK_TOOL, FIRST_LOOK_MS, isTimer, notices, readSettings } from './logic'
import { FOREGROUND_MS, LINGER_MS, acknowledge, clearStale, dropForeground, endForeground, finish, followForeground, heard, learnActivity, look, readCalls, resumed, skipCalls, syncAgents } from './watch'
import { isTyped, loadSamples, remember } from './samples'
import { learnWords, wordsFor } from './words'

// The same values `watch.ts` writes: an atom is named where it is read.
const watched = atom({ plugin: 'task-watch', key: 'watched' } as const, [])
const ended = atom({ plugin: 'task-watch', key: 'ended' } as const, [])
// Moved every 30 seconds while there are rows, so the time and the bar move.
const tick = atom({ plugin: 'task-watch', key: 'tick' } as const, 0)
const TICK_MS = 30 * 1000

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '')

export const register: Register = (on, options) => {
  const settings = readSettings(options)
  // The watch's timer, and the redraw's.
  let ticking: { cancel: () => void } | undefined
  let redrawing: { cancel: () => void } | undefined


  on('session.start', async ($, e, next) => {
    const result = await next(e)

    await loadSamples($)
    $.clock.after(0, () => learnWords($, settings.language))

    // Calls made before the mod started are not new work; a reload keeps
    // reading from where the last load left off.
    await skipCalls($).catch(() => undefined)
    await dropForeground($)

    ticking?.cancel()
    ticking = $.clock.every(settings.intervalMs, () => look($, settings))
    redrawing?.cancel()
    redrawing = $.clock.every(TICK_MS, async () => {
      // A long turn sends work to the background between its steps.
      await readCalls($, settings)

      if ((await read($, watched)).length > 0 || (await read($, ended)).length > 0) {
        await clearStale($)
        await learnActivity($, true)
        await update($, tick, n => (n + 1) % 2880)
      }
    })

    // The main model's way to answer a wake-up: the work is fine. Loaded with
    // the session, so a woken model calls it without looking it up first; the
    // id is checked by the hook, which also takes it under a guessed name.
    await $.tool.register({
      name: ACK_TOOL,
      description: ACK_DESCRIPTION,
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The id task-watch gave for the work' },
          service: { type: 'boolean', description: 'True when the work is meant to keep running until stopped' },
        },
      },
    })

    return result
  })

  // The id under the schema's name, or under a name a model guessed for it.
  on('tool.run', { tool: 'mcp__task-watch__acknowledge' }, async ($, e) => {
    const input = asRecord(e)
    const id = asText(input.id) || asText(input.task_id) || asText(input.taskId) || asText(input.work_id)

    return { result: await acknowledge($, id, input.service === true) }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      await resumed($, e.agentId)
    }

    return next(e)
  })

  // A command sent to the background is heard of from the answer that says
  // so, read after the call: a hook around a Bash call would keep it from
  // being moved to the background (ctrl+b), so the mod only listens. An
  // organization's mod may keep PostToolUse from it: then the transcript tells.
  on('classic.PostToolUse', async ($, e, next) => {
    // The main loop's own calls alone.
    if (e.agent_id === undefined) {
      await heard($, settings, { tool: e.tool_name, input: asRecord(e.tool_input), result: e.tool_response, text: '', toolUseId: e.tool_use_id })
    }

    return next(e)
  })

  // A command the main loop waits on: a row once it has run half a minute,
  // which says how it ended. One sent to the background goes on as such.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (e.tool !== 'Bash' || e.agentId !== undefined || e.run_in_background === true || !e.tool_use_id || isTimer(e.command)) {
      return next(e)
    }

    const call = { id: e.tool_use_id, command: e.command, description: e.description ?? '' }
    const startedAt = await $.clock.now()
    const timer = $.clock.after(FOREGROUND_MS, () => followForeground($, call, startedAt))
    let answer: Awaited<ReturnType<typeof next>> | null = null

    try {
      answer = await next(e)

      return answer
    } finally {
      timer.cancel()
      await endForeground($, settings, call, answer).catch(() => undefined)
    }
  })

  // Each request of the main loop comes after the answers of the calls before
  // it, which the transcript then holds.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      await readCalls($, settings)
    }

    return yield* next(e)
  })

  // The engine's own word that a background task ended.
  on('prompt.submit', async ($, e, next) => {
    // What the person typed says their language.
    if (isTyped(e)) {
      await remember($, e.text)
      $.clock.after(0, () => learnWords($, settings.language))
    }

    if (e.origin.kind === 'task-notification') {
      // Work that ends is known first, so its end has a row to show.
      await readCalls($, settings)

      const done = notices(e.text)

      for (const notice of done) {
        await finish($, notice.id, notice.status, notice.exitCode)
      }

      if (done.length > 0) {
        $.clock.after(LINGER_MS, () => clearStale($))
      }
    }

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    // The agent is listed a moment after its spawn is answered.
    $.clock.after(2000, () => syncAgents($))
    $.clock.after(FIRST_LOOK_MS, () => look($, settings))

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    await readCalls($, settings)
    await syncAgents($)
    $.clock.after(LINGER_MS, () => clearStale($))

    return result
  })

  // A row for each piece of work while it runs, and for a minute after it
  // ends; no row while there is none.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const running = await read($, watched)
    const recent = await read($, ended)
    // Read for the redraw alone: its write brings the hook back.
    await read($, tick)

    if (e.props.hasSurvey || (running.length === 0 && recent.length === 0)) {
      return next(e)
    }

    const table = $.ui.resolve(e)
    const { Box, Text } = table
    const said = await wordsFor($)
    const rows = rowsOf(running, recent, await $.clock.now(), said)
    // The words after the mark and the bar: the name, the time, what it does,
    // and why it looks wrong.
    const words = (row: Row) => [
      <Text>{row.name}</Text>,
      <Text dimColor>{` · ${row.time}`}</Text>,
      row.wait ? <Text dimColor>{` · ⏳ ${row.wait}`}</Text> : null,
      row.status ? <Text dimColor>{` · ${row.status}`}</Text> : null,
      row.warn ? <Text color="warning">{` — ${row.warn}`}</Text> : null,
    ]

    // A desktop draws the mark and the bar as a picture, whose tooltip shows
    // the command and the end of its output; the terminal, glyphs.
    if (e.surface !== 'terminal' && 'Svg' in table) {
      const { Svg } = table
      const sign = markSvg(said.about)

      return (
        <Box flexDirection="column">
          {rows.map(row => {
            const picture = rowSvg(row)

            return (
              <Box key={row.id} flexDirection="row" alignItems="center" gap={1}>
                <Svg source={sign.source} alt={said.about} isInteractive width={sign.width} height={sign.height} />
                <Svg source={picture.source} alt={`${row.name}: ${row.time}`} isInteractive width={picture.width} height={picture.height} />
                <Text wrap="truncate-end">{words(row)}</Text>
              </Box>
            )
          })}
        </Box>
      )
    }

    const bar = (row: Row) => {
      if (row.progress === null) {
        return []
      }

      // A running task's bar is blue, as the desktop draws it; a warned one amber.
      const paint = row.tone === 'running' ? 'suggestion' : THEME[row.tone]

      return [
        ...barRuns(row.progress.percent).map(part =>
          part.label ? (
            <Text color={paint} bold inverse={part.filled}>
              {part.text}
            </Text>
          ) : part.filled ? (
            <Text color={paint}>{part.text}</Text>
          ) : (
            <Text dimColor>{part.text}</Text>
          ),
        ),
        <Text> </Text>,
      ]
    }

    return (
      <Box flexDirection="column">
        {rows.map(row => (
          <Text key={row.id} wrap="truncate-end">
            <Text dimColor>{`${MARK_GLYPH} `}</Text>
            <Text color={THEME[row.tone]} bold>{`${MARK[row.tone]} `}</Text>
            {bar(row)}
            {words(row)}
          </Text>
        ))}
      </Box>
    )
  })
}
