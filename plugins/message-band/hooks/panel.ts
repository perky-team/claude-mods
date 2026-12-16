// What a button of the row has opened under it. One at a time: the band above
// the prompt is low, and two would push each other out of it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Panel } from '../types'

const panel = atom({ plugin: 'message-band', key: 'panel' } as const, '')

export async function readPanel($: EngineInterface): Promise<Panel> {
  return await read($, panel)
}

export async function togglePanel($: EngineInterface, name: Panel) {
  await update($, panel, held => (held === name ? '' : name))
}

// Closes the named one, and leaves another that is open.
export async function closePanel($: EngineInterface, name: Panel) {
  await update($, panel, held => (held === name ? '' : held))
}

export async function closeAny($: EngineInterface) {
  await update($, panel, () => '')
}
