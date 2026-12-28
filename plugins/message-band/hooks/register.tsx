import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { isQueued, pressCompact, restCompact } from './compact'
import { askText, dayOf, oneLine, whenOf } from './logic'
import { listed } from './tooltip'
import { MARK_GLYPH, PIN_GLYPH, SEPARATOR, WAIT_GLYPH, markSvg, trayGlyph } from './icons'
import { closeAny, readPanel, togglePanel } from './panel'
import { armedLabel, buttonLabel, commandOf, flushQuick, heardQuick, pressTwice, quickAnswered, quickCarried, readArmed, readQuick, sendQuick, startQuick } from './quick'
import { forget, noteAsk, readRecent, recall } from './recent'
import { carryDrafts, draftLabel, loadDrafts, pressStash, readDrafts, readNotice, restore } from './stash'
import { isTyped } from './samples'
import { everyIn } from './naming'
import { nameAnswered, nameSaid, nameWithMessage } from './title'
import { wordsFor } from './words'
import { readCode } from './speech'

// Today's date: its change alone redraws the row between messages.
const day = atom({ plugin: 'message-band', key: 'day' } as const, '')

// Whether the main loop's turn runs, from its own start and end: read at the
// press, not from a drawing that may be older than the turn's end.
const inTurn = atom({ plugin: 'message-band', key: 'inTurn' } as const, false)

// By then the process is on the new session's id.
const AFTER_CLEAR_MS = 1000

const DAY_CHECK_MS = 10 * 60 * 1000

// A button's address, and the name of the group its hint lights with.
const quickKey = (item: { text: string }, i: number): string => (item.text === '/compact' ? 'compact' : `quick-${i}`)

export const register: Register = (on, options) => {
  let checking: { cancel: () => void } | undefined
  const every = everyIn(options?.nameEvery)

  on('session.start', async ($, e, next) => {
    const result = await next(e)

    // The drafts and the buttons do not wait on a transcript that cannot be told of.
    await recall($).catch(() => undefined)
    await loadDrafts($)
    // The row starts closed and /compact at rest: a timer or a command of an
    // earlier load is not this one's.
    await closeAny($)
    await update($, inTurn, () => false)
    await restCompact($)
    await startQuick($, options?.quickMessages)
    checking?.cancel()
    checking = $.clock.every(DAY_CHECK_MS, async () => {
      const today = dayOf(await $.clock.now())

      if ((await read($, day)) !== today) {
        await update($, day, () => today)
      }
    })

    return result
  })

  // A /clear begins another conversation in the same process, and no
  // session.start tells of it: the last message goes, the drafts stay.
  on('session.end', async ($, e, next) => {
    if (e.reason !== 'clear') {
      return next(e)
    }

    const held = await readDrafts($)
    const result = await next(e)

    await forget($)
    $.clock.after(AFTER_CLEAR_MS, () => carryDrafts($, held, e.sessionId))

    return result
  })

  on('prompt.submit', async ($, e, next) => {
    const { origin } = e
    const isByHand = isTyped(e)
    const isMessage = isByHand || (origin.kind === 'plugin' && origin.asUser === true && !e.command && !e.isMeta)
    const text = isMessage ? askText(e.text, (e.attachments?.length ?? 0) > 0) : ''
    const takeBack = text ? await noteAsk($, text) : undefined

    // What the person typed says their language.
    if (isByHand) {
      await heardQuick($, e.text)
    }

    const result = await next(e)

    // Another mod or a settings hook kept it from Claude.
    if (result.drop !== undefined) {
      await takeBack?.()
    } else if (text && every > 0) {
      await nameSaid($, text)
    }

    return result
  })

  // The session's name follows the conversation.
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const result = await next(e)

    return every > 0 ? nameWithMessage($, e.session_title, result) : result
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

    if (e.agentId === undefined) {
      await update($, inTurn, () => false)
      await flushQuick($, e.isAborted)

      if (e.reason === 'answer' && every > 0) {
        await nameAnswered($, result.text, every)
      }
    }

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { asks } = await readRecent($)
    // Read for the redraw alone.
    await read($, day)
    const last = asks.at(-1)

    const drafts = await readDrafts($)
    // An option set empty leaves no quick messages.
    const items = await readQuick($)

    if (e.props.hasSurvey || (last === undefined && drafts.length === 0 && items.length === 0)) {
      return next(e)
    }

    const table = $.ui.resolve(e)
    const { Box, Button, Text } = table
    // A button stands bare in the row, and on a ground of its own while what it
    // opens is open: a bare one draws no other mark.
    const bare = (isLit: boolean) => (isLit ? {} : { plain: true as const })
    const language = await readCode($)
    const said = await wordsFor($)
    const armed = await readArmed($)
    // What each button in the row now does, by its key.
    const hints = [
      ...items.map((item, i) => {
        const key = quickKey(item, i)
        const isMessage = commandOf(item.text) === null
        const does = isMessage ? said.sends(item.text) : said.runs(item.text)

        return {
          key,
          text: `${buttonLabel(item)} ${said.twice(does)}`,
          // A card has room for two lines: what goes, and how.
          card: [isMessage ? `"${item.text}"` : item.text, isMessage ? said.toSend : said.toRun],
        }
      }),
      { key: 'stash', text: `${trayGlyph(0)} ${said.drafts}`, card: [said.drafts] },
      ...(last !== undefined ? [{ key: 'toggle', text: `${PIN_GLYPH} ${said.pin}`, card: [said.pin] }] : []),
    ]
    // The desktop app floats a card over its button: one with no `scope`, in a
    // keyed Box. A group there is lit by a Button only if its hover restyles it.
    const isFloating = e.surface === 'desktop'
    const withCard = (key: string, button: ReturnType<typeof Button>) =>
      isFloating ? (
        <Box key={`tip-${key}`} flexShrink={0}>
          {button}
          <Box position="absolute" display="none" hover={{ display: 'flex' }} flexDirection="column">
            {hints
              .find(hint => hint.key === key)
              ?.card.map((line, i) => (
                <Text key={`tip-${key}-${i}`} dimColor={i > 0}>
                  {line}
                </Text>
              ))}
          </Box>
        </Box>
      ) : (
        button
      )
    let mark = <Text dimColor>{MARK_GLYPH}</Text>

    if (e.surface !== 'terminal' && 'Svg' in table) {
      const { Svg } = table
      const { about } = said
      const sign = markSvg(listed(about, hints.map(hint => hint.text)))

      mark = <Svg source={sign.source} alt={about} isInteractive width={sign.width} height={sign.height} />
    }

    const now = await $.clock.now()
    const opened = await readPanel($)
    const isOpen = opened === 'message'
    const notice = await readNotice($)
    const before = isOpen ? asks.slice(0, -1) : []
    const isPicking = opened === 'drafts'
    const isWaiting = await isQueued($)
    const separator = <Text dimColor>{SEPARATOR}</Text>

    return (
      <Box flexDirection="column">
        <Box key="last" flexDirection="row" alignItems={isOpen ? 'flex-start' : 'center'} gap={1}>
          <Box flexDirection="column" flexShrink={0}>
            {/* As many empty lines as messages stand above the last: the buttons stay beside it. */}
            {before.map((_, i) => (
              <Text key={`beside-${i}`}>{'\u00A0'}</Text>
            ))}
            <Box flexDirection="row" alignItems="center" gap={1}>
              {mark}
              {items.map((item, i) => {
                const isCompact = item.text === '/compact'
                const isQueuedNow = isCompact && isWaiting
                const key = quickKey(item, i)

                return withCard(
                  key,
                  <Button
                    key={key}
                    hover={{ scope: key }}
                    label={isQueuedNow ? WAIT_GLYPH : key === armed ? armedLabel(item) : buttonLabel(item)}
                    {...bare(isQueuedNow)}
                    // /compact has its own hourglass and its own way round a refusal.
                    // While a compaction waits a press only says so: no second one is needed.
                    onPress={async () => {
                      const compact = async () => pressCompact($, await read($, inTurn))

                      return isCompact && (await isQueued($)) ? compact() : pressTwice($, key, isCompact ? compact : () => sendQuick($, i))
                    }}
                  />,
                )
              })}
              {items.length === 0 ? null : separator}
              {withCard('stash', <Button key="stash" hover={{ scope: 'stash' }} label={trayGlyph(drafts.length)} {...bare(isPicking)} onPress={() => pressStash($)} />)}
              {last === undefined ? null : separator}
              {last === undefined ? null : withCard('toggle', <Button key="toggle" hover={{ scope: 'toggle' }} label={PIN_GLYPH} {...bare(isOpen)} onPress={() => togglePanel($, 'message')} />)}
            </Box>
          </Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            {before.map((ask, i) => (
              <Text key={`before-${i}`} dimColor wrap="truncate-end">{`${whenOf(ask.at, now, language)} · ${oneLine(ask.text)}`}</Text>
            ))}
            {notice ? (
              <Text color="success" wrap="truncate-end">{`✓ ${notice}`}</Text>
            ) : last === undefined ? (
              // Holds the line that a hint is drawn on.
              <Text>{'\u00A0'}</Text>
            ) : (
              <Text wrap={isOpen ? 'wrap' : 'truncate-end'}>
                <Text dimColor>{`${whenOf(last.at, now, language)} · `}</Text>
                {isOpen ? last.text : oneLine(last.text)}
              </Text>
            )}
            {/* A terminal draws nothing above the band. So the hint covers the line beside the buttons while the
                pointer is on one, and moves nothing. */}
            {(isFloating ? [] : hints).map(hint => (
              <Box
                key={`hint-${hint.key}`}
                position="absolute"
                top={before.length}
                left={0}
                right={0}
                display="none"
                hover={{ scope: hint.key, display: 'flex' }}
                backgroundColor="userMessageBackground"
                paddingX={1}
              >
                <Text wrap="truncate-end">{hint.text}</Text>
              </Box>
            ))}
          </Box>
        </Box>
        {isPicking
          ? drafts.map(draft => (
              <Box key={`draft-${draft.id}`} flexDirection="row" marginTop="sm" paddingLeft={3}>
                <Button key={`restore-${draft.id}`} label={draftLabel(draft, e.props.bodyColumns)} onPress={() => restore($, draft.id)} />
              </Box>
            ))
          : null}
      </Box>
    )
  })
}
