// /compact among the quick messages: asked for once, with an hourglass until it has run.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { wordsFor } from './words'

// From the press on /compact until the compaction is done or refused.
const queued = atom({ plugin: 'message-band', key: 'compactQueued' } as const, false)
// A compaction whose command never settles does not hold the button for good.
const QUEUED_MS = 5 * 60 * 1000
// Each compaction carries a number of its own, so a timer left from an
// earlier one changes nothing of a later one.
let compaction = 0

export async function isQueued($: EngineInterface) {
  return read($, queued)
}

export async function restCompact($: EngineInterface) {
  compaction += 1
  await update($, queued, () => false)
}

const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^message-band:\s*/, '')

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
        $.ui.toast((await wordsFor($)).notCompacted(result.skip))
      }
    } catch {
      $.ui.toast((await wordsFor($)).notCompacted(reasonOf(refused)))
    }
  } finally {
    if (token === compaction) {
      await update($, queued, () => false)
    }
  }
}

export async function pressCompact($: EngineInterface, isInTurn: boolean): Promise<void> {
  const words = await wordsFor($)

  // Already asked for: it runs once the turn ends, or runs now.
  if (await read($, queued)) {
    $.ui.toast(isInTurn ? words.compactQueued : words.compactRuns)

    return
  }

  const token = ++compaction

  await update($, queued, () => true)
  $.clock.after(QUEUED_MS, async () => {
    if (token === compaction) {
      await update($, queued, () => false)
    }
  })

  if (isInTurn) {
    $.ui.toast(words.compactQueued)
  }

  // Not awaited: a queued command resolves only once it has run.
  void runCompact($, token)
}
