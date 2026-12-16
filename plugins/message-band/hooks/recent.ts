// The person's latest messages of this session.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Recent } from '../types'
import { readBack, withAsk } from './logic'
import { closePanel } from './panel'

const NONE: Recent = { path: '', asks: [] }

const recent = atom({ plugin: 'message-band', key: 'recent' } as const, NONE)

export async function readRecent($: EngineInterface) {
  return read($, recent)
}

// What the session held before the mod was loaded: a resumed one shows its
// last message at once.
export async function recall($: EngineInterface) {
  const path = (await $.session.info()).transcriptPath

  try {
    const { size } = await $.fs.stat(path)
    const asks = await readBack(size, (offset, length) => $.fs.read(path, { offset, length }))

    // One that lies too far from the end is not found: what was heard live stays.
    await update($, recent, held => (asks.length === 0 && held.path === path ? held : { path, asks }))
  } catch {
    // No file yet, or none on this computer: what was heard live stays, unless
    // it is another conversation's.
    await update($, recent, held => (held.path === path ? held : { ...NONE, path }))
  }
}

export async function forget($: EngineInterface) {
  await update($, recent, () => NONE)
  await closePanel($, 'message')
}

// The person sent a message, typed or by a button of the menu.
// Answers what takes it back, for a message that did not reach Claude.
export async function noteAsk($: EngineInterface, text: string): Promise<() => Promise<void>> {
  const at = await $.clock.now()
  const { asks } = await read($, recent)

  await update($, recent, held => ({ ...held, asks: withAsk(held.asks, { text, at }) }))
  await closePanel($, 'message')

  return async () => {
    await update($, recent, held => {
      const last = held.asks.at(-1)

      return last?.text === text && last.at === at ? { ...held, asks } : held
    })
  }
}
