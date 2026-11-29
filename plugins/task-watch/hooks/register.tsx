import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { MARK, THEME, barRuns, rowSvg, rowsOf } from './draw'
import type { Row } from './draw'
import { ACK_DESCRIPTION, ACK_TOOL, FIRST_LOOK_MS, isTimer, notified, outputPathIn, readSettings, sampleOf } from './logic'
import { LINGER_MS, acknowledge, clearStale, finish, follow, look, remember, syncAgents } from './watch'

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

    ticking?.cancel()
    ticking = $.clock.every(settings.intervalMs, () => look($, settings))
    redrawing?.cancel()
    redrawing = $.clock.every(TICK_MS, async () => {
      if ((await read($, watched)).length > 0 || (await read($, ended)).length > 0) {
        await clearStale($)
        await update($, tick, n => (n + 1) % 2880)
      }
    })

    // The main model's way to answer a wake-up: the work is fine.
    await $.tool.register({
      name: ACK_TOOL,
      description: ACK_DESCRIPTION,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The id task-watch gave for the work' },
          service: { type: 'boolean', description: 'True when the work is meant to keep running until stopped' },
        },
        required: ['id'],
      },
    })

    return result
  })

  on('tool.run', { tool: 'mcp__task-watch__acknowledge' }, async ($, e) => {
    return { result: await acknowledge($, e.id, e.service === true) }
  })

  // A command sent to the background is followed from the answer that says so.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const answer = await next(e)
    const input = asRecord(e)
    const command = asText(input.command)
    const result = asRecord(asRecord(answer).result)
    const id = asText(result.backgroundTaskId)

    // The main loop's own commands alone, and no pacing timer of the session's.
    if (id && e.agentId === undefined && !isTimer(command)) {
      await follow($, {
        kind: 'command',
        id,
        label: asText(input.description) || command.slice(0, 60),
        command,
        outputPath: asText(result.backgroundOutputPath) || outputPathIn(asText(asRecord(answer).text)),
      })
      // The name the main model gave the work stands for a moment; then the
      // watcher says in the person's language what is going on.
      $.clock.after(FIRST_LOOK_MS, () => look($, settings))
    }

    return answer
  })

  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const answer = await next(e)
    const input = asRecord(e)
    const id = asText(input.task_id) || asText(input.shell_id)

    if (id) {
      await finish($, id, 'stopped')
      $.clock.after(LINGER_MS, () => clearStale($))
    }

    return answer
  })

  // The engine's own word that a background task ended.
  on('prompt.submit', async ($, e, next) => {
    // What the person typed, here or through Remote Control, says which
    // language they read.
    if ((e.origin.kind === 'composer' || e.origin.kind === 'bridge') && sampleOf(e.text)) {
      await remember($, sampleOf(e.text))
    }

    if (e.origin.kind === 'task-notification') {
      const done = notified(e.text)

      if (done) {
        await finish($, done.id, done.status, done.exitCode)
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
    const rows = rowsOf(running, recent, await $.clock.now())
    // The words after the mark and the bar: the name, the time, what it does,
    // and why it looks wrong.
    const words = (row: Row) => [
      <Text>{row.name}</Text>,
      <Text dimColor>{` · ${row.time}`}</Text>,
      row.status ? <Text dimColor>{` · ${row.status}`}</Text> : null,
      row.warn ? <Text color="warning">{` — ${row.warn}`}</Text> : null,
    ]

    // A desktop draws the mark and the bar as a picture, whose tooltip shows
    // the command and the end of its output; the terminal, glyphs.
    if (e.surface !== 'terminal' && 'Svg' in table) {
      const { Svg } = table

      return (
        <Box flexDirection="column">
          {rows.map(row => {
            const picture = rowSvg(row)

            return (
              <Box key={row.id} flexDirection="row" alignItems="center" gap={1}>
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
            <Text color={THEME[row.tone]} bold>{`${MARK[row.tone]} `}</Text>
            {bar(row)}
            {words(row)}
          </Text>
        ))}
      </Box>
    )
  })
}
