// The person's latest messages, kept as samples of the language they write in.
// The same in each mod of this marketplace but for the mod's name.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { withSample } from './language'

const samples = atom({ plugin: 'message-band', key: 'samples' } as const, [])

// The last ones any session of the person's kept.
const STORE = 'samples'

// Whether the samples are of another session: the first message of this one
// takes their place, or a change of language would wait for several.
let isBorrowed = false

export async function readSamples($: EngineInterface): Promise<string[]> {
  return await read($, samples)
}

// What is known before the person types: their messages in the transcript, or
// the ones another session kept. Whether they are this conversation's own.
export async function loadSamples($: EngineInterface, isOwn: (text: string) => boolean = () => true): Promise<boolean> {
  if ((await read($, samples)).length > 0) {
    return !isBorrowed
  }

  let found: string[] = []

  try {
    const rows = await $.session.messages({ last: 200 })

    for (const row of Array.isArray(rows) ? rows : []) {
      found = row.role === 'user' && isOwn(row.text) ? withSample(found, row.text) : found
    }
  } catch {
    // No transcript to read.
  }

  const isHeard = found.length > 0

  if (!isHeard) {
    const kept: unknown = await $.store.get(STORE).catch(() => null)

    found = (Array.isArray(kept) ? kept : []).reduce((all: string[], text: unknown) => (typeof text === 'string' ? withSample(all, text) : all), [])
  }

  // What was typed meanwhile stands.
  await update($, samples, now => {
    isBorrowed = now.length === 0 && !isHeard

    return now.length > 0 ? now : found
  })

  return isHeard
}

// The person wrote something of their own, here or over Remote Control.
export async function remember($: EngineInterface, text: string): Promise<void> {
  if (withSample([], text).length === 0) {
    return
  }

  await update($, samples, all => withSample(isBorrowed ? [] : all, text))
  isBorrowed = false

  // A store that fails leaves the language to this session.
  await $.store.set(STORE, await read($, samples)).catch(() => undefined)
}

// Whether a prompt is the person's own typing: at the terminal, over Remote
// Control, or in an app that runs Claude Code as its host.
export const isTyped = (e: { origin: { kind: string }; command?: unknown; isMeta?: unknown }): boolean =>
  (e.origin.kind === 'composer' || e.origin.kind === 'bridge' || e.origin.kind === 'sdk') && !e.command && !e.isMeta
