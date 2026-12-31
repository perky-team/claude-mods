// The session's name follows the conversation. A small model looks at it after
// an answer, so no message waits for it; the new name goes out with the next
// message, as an event of a message is what lets a mod name the session.
// Whatever fails here leaves the name, and never the message or the row.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Naming } from '../types'
import { SYSTEM, fresh, isDue, isNamedByPerson, marked, promptFor, titleIn, withAnswer, withCurrent, withSaid } from './naming'

const naming = atom({ plugin: 'message-band', key: 'naming' } as const, null)

const MODEL = 'haiku'
const TIMEOUT_MS = 20_000

async function change($: EngineInterface, step: (now: Naming) => Naming): Promise<Naming> {
  const id = await $.session.id()
  let after = fresh(id)

  await update($, naming, now => (after = step(now?.session === id ? now : fresh(id))))

  return after
}

async function isPersonsName($: EngineInterface): Promise<boolean> {
  try {
    const { transcriptPath } = await $.session.info()

    return isNamedByPerson(await $.fs.read(transcriptPath.replace(/\.jsonl$/, '/custom-title.json')))
  } catch {
    // No such file: nobody named the session.
    return false
  }
}

async function check($: EngineInterface, of: Naming): Promise<void> {
  const reply = await $.model.complete({
    model: MODEL,
    system: SYSTEM,
    prompt: promptFor(of.current, of.recent),
    maxTokens: 100,
    timeoutMs: TIMEOUT_MS,
  })
  const title = reply.isAnswered ? titleIn(reply.text, of.current) : null

  // A name that is kept gets the mark once, and then there is nothing to give.
  if (title !== null && marked(title) !== of.current) {
    // /clear or a rename meanwhile: the name was for what was before it.
    await change($, now => (now.session !== of.session || now.current !== of.current ? now : { ...now, proposed: marked(title) }))
  }
}

// A message of the person's went to Claude.
export async function nameSaid($: EngineInterface, text: string): Promise<void> {
  await change($, now => withSaid(now, text)).catch(() => undefined)
}

// The main loop answered: the name is checked when its time has come.
export async function nameAnswered($: EngineInterface, text: string, every: number): Promise<void> {
  try {
    const now = await change($, was => withAnswer(was, text))

    if (isDue(now, every)) {
      await change($, was => ({ ...was, since: 0 }))
      // A check that fails is made up for a few messages later.
      $.session.waitUntil(check($, now).catch(() => undefined), { label: 'session name' })
    }
  } catch {
    // The name stays.
  }
}

// What the hooks of a message answer, with the new name if one waits.
export async function nameWithMessage<Result extends { sessionTitle?: string }>($: EngineInterface, title: string | undefined, result: Result): Promise<Result> {
  try {
    const { proposed } = await change($, was => withCurrent(was, title))

    if (proposed === null) {
      return result
    }

    const isTheirs = await isPersonsName($)
    // Another plugin or a settings hook named it: that name stands.
    const isFree = !isTheirs && result.sessionTitle === undefined

    await change($, was => ({ ...was, proposed: null, isTheirs, ...(isFree ? { given: proposed, current: proposed } : {}) }))

    return isFree ? { ...result, sessionTitle: proposed } : result
  } catch {
    return result
  }
}
