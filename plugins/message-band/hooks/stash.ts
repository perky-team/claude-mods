// Drafts set aside for later: taken out of the prompt box, put back into it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptFilled } from 'claude-code'

import type { Draft } from '../types'
import { oneLine } from './logic'
import { closePanel, togglePanel } from './panel'
import { remember } from './samples'
import { learnQuick } from './quick'
import { wordsFor } from './words'

const drafts = atom({ plugin: 'message-band', key: 'drafts' } as const, [])
// Stands in the row for a moment after a draft is set aside: the text has left
// the prompt box, and this says it is not lost.
const notice = atom({ plugin: 'message-band', key: 'notice' } as const, '')

const NOTICE_MS = 4000

// A picture of a draft is of no use after this long.
const FILES_KEPT_MS = 90 * 24 * 60 * 60 * 1000

// What goes back into the box: it takes text alone, so a picture an earlier
// version kept comes back as the path of its file, which Claude can open.
export const textOf = (draft: Draft): string => [draft.text, ...draft.files].filter(Boolean).join('\n')

// A draft in the list is one button, which puts it back. A button does not cut
// its label, so it is cut here, less the indent and the button's own sides.
export const draftLabel = (draft: Draft, columns: number): string =>
  [draft.files.length > 0 ? '🖼' : '', oneLine(draft.text, Math.max(20, columns - 10))].filter(Boolean).join(' ')

async function keyOf($: EngineInterface): Promise<string> {
  return `drafts/${await $.session.id()}`
}

const isDraft = (value: unknown): value is Draft => {
  const { id, text, at, files } = (value ?? {}) as Record<string, unknown>

  return typeof id === 'string' && typeof text === 'string' && typeof at === 'number' && Array.isArray(files) && files.every(file => typeof file === 'string')
}

// The drafts put back in this process.
const gone = new Set<string>()

// Whether the drafts are on the disk as they stand.
async function change($: EngineInterface, next: (held: Draft[]) => Draft[]): Promise<boolean> {
  await update($, drafts, held => next([...held]))

  const held = await read($, drafts)
  const key = await keyOf($)

  try {
    await (held.length > 0 ? $.store.set(key, held) : $.store.delete(key))

    return true
  } catch {
    // A failure here must not drop the draft.
    $.ui.toast((await wordsFor($)).notKept)

    return false
  }
}

export async function readDrafts($: EngineInterface) {
  return read($, drafts)
}

export async function readNotice($: EngineInterface) {
  return read($, notice)
}

let noticed = 0

async function tell($: EngineInterface, words: string) {
  noticed += 1

  const mine = noticed

  await update($, notice, () => words)
  // A later notice has its own time.
  $.clock.after(NOTICE_MS, async () => {
    if (mine === noticed) {
      await update($, notice, () => '')
    }
  })
}

async function folderOf($: EngineInterface): Promise<string> {
  return `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/drafts`
}

async function sweep($: EngineInterface) {
  const folder = await folderOf($)
  const now = await $.clock.now()

  for (const entry of await $.fs.list(folder)) {
    const path = `${folder}/${entry.name}`

    if (now - (await $.fs.stat(path)).mtimeMs > FILES_KEPT_MS) {
      await $.fs.remove(path)
    }
  }
}

export async function loadDrafts($: EngineInterface) {
  try {
    const stored: unknown = await $.store.get(await keyOf($))

    await update($, drafts, () => (Array.isArray(stored) ? stored.filter(isDraft) : []))
  } catch {
    // Not read: what the session holds stays, or the next draft would be
    // written over the ones on the disk.
  }

  await update($, notice, () => '')
  // No folder where an earlier version kept no picture.
  await sweep($).catch(() => undefined)
}

// After a /clear: the conversation is another, the drafts are still wanted.
export async function carryDrafts($: EngineInterface, held: readonly Draft[], from: string) {
  const to = await keyOf($)

  // One may have been set aside since, and stays;
  // nor does one put back since return.
  const isKept = await change($, now => [...held.filter(({ id }) => !gone.has(id) && !now.some(each => id === each.id)), ...now])

  // The old record goes once the new one stands.
  if (isKept && to !== `drafts/${from}`) {
    await $.store.delete(`drafts/${from}`)
  }
}

async function add($: EngineInterface, text: string): Promise<string> {
  const id = crypto.randomUUID()
  const at = await $.clock.now()

  await change($, held => [...held, { id, text, at, files: [] }])

  return id
}

// Which draft goes once the box was asked to take a text: the one put back;
// with a refusal, the copy made of what stands in the box still. An app that
// did not answer may have taken the text, so nothing goes then.
export const goneAfter = ({ isFilled, refusal }: Pick<PromptFilled, 'isFilled' | 'refusal'>, putBack?: string, copy?: string): string | undefined =>
  isFilled ? putBack : refusal === 'unanswered' ? undefined : copy

// Puts a draft back into the box, the last one unless named. What stands in
// the box is set aside first, so nothing typed is lost.
async function putBack($: EngineInterface, id?: string) {
  const held = await read($, drafts)
  const draft = id === undefined ? held.at(-1) : held.find(each => each.id === id)

  if (draft === undefined) {
    return
  }

  const standing = (await $.prompt.read()).text.trim()
  const aside = standing === '' ? undefined : await add($, standing)
  const filled = await $.prompt.fill({ text: textOf(draft), mode: 'replace' })
  const out = goneAfter(filled, draft.id, aside)

  if (filled.isFilled) {
    gone.add(draft.id)
  }

  await change($, all => all.filter(each => each.id !== out))
  await closePanel($, 'drafts')

  if (!filled.isFilled) {
    $.ui.toast((await wordsFor($)).notPutBack(filled.refusal ?? 'refused'))
  }
}

// One at a time: a second press before the first is done would act on the same
// box and the same draft.
let isBusy = false

async function alone(act: () => Promise<void>) {
  if (isBusy) {
    return
  }

  isBusy = true

  try {
    await act()
  } finally {
    isBusy = false
  }
}

export async function restore($: EngineInterface, id?: string) {
  await alone(() => putBack($, id))
}

// The button: sets aside what is in the box; with an empty one, puts the draft
// back, or opens the list of several.
export async function pressStash($: EngineInterface) {
  await alone(() => actOnPress($))
}

async function actOnPress($: EngineInterface) {
  const text = (await $.prompt.read()).text.trim()

  if (text !== '') {
    const id = await add($, text)
    const filled = await $.prompt.fill({ text: '', mode: 'replace' })

    if (!filled.isFilled) {
      const out = goneAfter(filled, undefined, id)

      await change($, held => held.filter(each => each.id !== out))
      $.ui.toast((await wordsFor($)).notTaken(filled.refusal ?? 'refused'))

      return
    }

    // A draft is the person's own words too.
    await remember($, text)
    $.clock.after(0, () => learnQuick($))
    await tell($, `${(await wordsFor($)).saved}: ${oneLine(text, 80)}`)

    return
  }

  const held = await read($, drafts)

  if (held.length === 0) {
    $.ui.toast((await wordsFor($)).emptyBox)
  } else if (held.length === 1) {
    await putBack($)
  } else {
    await togglePanel($, 'drafts')
  }
}
