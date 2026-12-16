import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Recent } from '../types'
import { ANSWER_LIMIT, askText, dayOf, oneLine, readBack, whenOf, withAsk } from './logic'

const NONE: Recent = { path: '', asks: [], answer: '' }

const recent = atom({ plugin: 'last-ask', key: 'recent' } as const, NONE)
const open = atom({ plugin: 'last-ask', key: 'open' } as const, false)
// Today's date: its change alone redraws the row between messages.
const day = atom({ plugin: 'last-ask', key: 'day' } as const, '')

const DAY_CHECK_MS = 10 * 60 * 1000

// What the session held before the mod was loaded: a resumed one shows its
// last message at once.
const recall = async ($: EngineInterface) => {
  const path = (await $.session.info()).transcriptPath

  try {
    const { size } = await $.fs.stat(path)
    const found = await readBack(size, (offset, length) => $.fs.read(path, { offset, length }))

    await update($, recent, () => ({ path, ...found }))
  } catch {
    // No file yet, or none on this computer: what was heard live stays, unless
    // it is another conversation's.
    await update($, recent, held => (held.path === path ? held : { ...NONE, path }))
  }
}

export const register: Register = on => {
  let checking: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)

    await recall($)
    checking?.cancel()
    checking = $.clock.every(DAY_CHECK_MS, async () => {
      const today = dayOf(await $.clock.now())

      if ((await read($, day)) !== today) {
        await update($, day, () => today)
      }
    })

    return result
  })

  on('prompt.submit', async ($, e, next) => {
    const { origin } = e
    const isOwn = origin.kind === 'composer' || origin.kind === 'bridge' || origin.kind === 'sdk' || (origin.kind === 'plugin' && origin.asUser === true)
    const text = isOwn && !e.command && !e.isMeta ? askText(e.text, (e.attachments?.length ?? 0) > 0) : ''

    if (text) {
      const at = await $.clock.now()

      await update($, recent, held => ({ ...held, asks: withAsk(held.asks, { text, at }), answer: '' }))
      await update($, open, () => false)
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const answer = e.agentId === undefined ? e.answer.trim() : ''

    if (answer) {
      await update($, recent, held => ({ ...held, answer: answer.length > ANSWER_LIMIT ? `${answer.slice(0, ANSWER_LIMIT - 1)}…` : answer }))
    }

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { asks, answer } = await read($, recent)
    // Read for the redraw alone.
    await read($, day)
    const last = asks.at(-1)

    if (e.props.hasSurvey || last === undefined) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await $.clock.now()
    const isOpen = await read($, open)
    const words = asks.map(ask => ask.text).join(' ')

    return (
      <Box flexDirection="column">
        {isOpen
          ? asks.slice(0, -1).map((ask, i) => (
              <Box key={`before-${i}`} paddingLeft={3}>
                <Text dimColor wrap="truncate-end">{`${whenOf(ask.at, now, words)} · ${oneLine(ask.text)}`}</Text>
              </Box>
            ))
          : null}
        <Box key="last" flexDirection="row" alignItems="flex-start" gap={1}>
          <Button key="toggle" label="📌" plain {...(isOpen ? { variant: 'primary' as const } : {})} onPress={() => update($, open, was => !was)} />
          <Box flexShrink={1}>
            <Text wrap={isOpen ? 'wrap' : 'truncate-end'}>
              <Text dimColor>{`${whenOf(last.at, now, words)} · `}</Text>
              {isOpen ? last.text : oneLine(last.text)}
            </Text>
          </Box>
        </Box>
        {isOpen && answer ? (
          <Box key="answer" paddingLeft={3} marginTop={1}>
            <Text dimColor wrap="wrap" maxLines={6}>{`✳ ${answer}`}</Text>
          </Box>
        ) : null}
      </Box>
    )
  })
}
