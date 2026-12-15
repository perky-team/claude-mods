// What the watch does through the engine: follows the work, asks the watcher
// model, keeps each piece of work's line, wakes the main model.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Ended, Watched } from '../types'
import { WARN_ONLY } from './draw'
import {
  ACTIVE,
  actionOf,
  describe,
  formatShort,
  isOwnWords,
  isSample,
  isService,
  isStalled,
  labelOf,
  mayAlert,
  nameOf,
  needsWatcher,
  outcomeOf,
  outputAt,
  outputPathIn,
  parseReport,
  replyTokens,
  silentFor,
  sampleOf,
  systemPrompt,
  tail,
  usual,
  wakeText,
  withSample,
  withRun,
  WATCHER_TIMEOUT_MS,
} from './logic'
import type { Durations, Facts, Settings } from './logic'

const watched = atom({ plugin: 'task-watch', key: 'watched' } as const, [])
const ended = atom({ plugin: 'task-watch', key: 'ended' } as const, [])
const samples = atom({ plugin: 'task-watch', key: 'samples' } as const, [])
// Agents whose end was already shown. One that ended with background work of
// its own still lists as waiting, which is not work at hand: it is followed
// again only when a turn of its own starts.
const settled = atom({ plugin: 'task-watch', key: 'settled' } as const, [])

const DURATIONS = 'durations'
const SAMPLES = 'samples'
// Where 1.4 kept the one message it went by.
const SAMPLE = 'sample'
// An output file past this is judged by its age alone: its end is not read.
const READ_LIMIT = 1_000_000
// How long the row of ended work stays.
export const LINGER_MS = 60 * 1000

// The samples in the store: a list, or the one message of an earlier version.
const keptSamples = (list: unknown, one: unknown): string[] =>
  (Array.isArray(list) ? list : [one])
    .filter((text): text is string => typeof text === 'string')
    .reduce((all: string[], text) => withSample(all, sampleOf(text)), [])

async function durationsOf($: EngineInterface): Promise<Durations> {
  const stored: unknown = await $.store.get(DURATIONS)

  return typeof stored === 'object' && stored !== null ? (stored as Durations) : {}
}

export async function follow($: EngineInterface, work: Omit<Watched, 'startedAt' | 'alertedAt'>): Promise<void> {
  const now = await $.clock.now()
  const before = work.kind === 'command' ? usual(await durationsOf($), work.command) : null
  const entry: Watched = { ...work, startedAt: now, alertedAt: 0, ackedAt: 0, outputAt: 0, usualMs: before?.ms ?? null }

  await update($, watched, list => (list.some(w => w.id === entry.id) ? list : [...list, entry]))
}

// The work has ended: a good run goes on record, and its row says for a
// minute how it ended: well, with an exit code, or stopped.
export async function finish($: EngineInterface, id: string, status: string, exitCode: number | null = null): Promise<void> {
  // An agent's end may come before any look followed it (a quick agent, a
  // reload of the mod): it is settled all the same, so a list that still says
  // waiting does not bring it back as new work.
  await settle($, id)

  const work = (await read($, watched)).find(w => w.id === id)

  if (!work) {
    return
  }

  const now = await $.clock.now()
  const ran = now - work.startedAt
  const outcome = outcomeOf(status, exitCode)

  if (work.kind === 'command' && outcome.ok) {
    await $.store.set(DURATIONS, withRun(await durationsOf($), work.command, ran))
  }

  await update($, watched, list => list.filter(w => w.id !== id))

  const row: Ended = { id, name: nameOf(work), ranMs: ran, ...outcome, at: now }

  await update($, ended, list => [...list.filter(e => e.id !== id), row])
}

// An id whose end was shown. Commands' ids land here too, which costs nothing:
// only agents are looked up in it.
async function settle($: EngineInterface, id: string): Promise<void> {
  await update($, settled, list => (list.at(-1) === id ? list : [...list.filter(known => known !== id), id].slice(-200)))
}

// An agent that ended runs a turn again, woken by a message: it is work again.
export async function resumed($: EngineInterface, agentId: string): Promise<void> {
  await update($, settled, list => (list.includes(agentId) ? list.filter(id => id !== agentId) : list))
}

// Agents come and go without a call of the mod's own: the list is the truth.
export async function syncAgents($: EngineInterface): Promise<void> {
  let agents: Awaited<ReturnType<EngineInterface['agent']['list']>>

  try {
    agents = await $.agent.list()
  } catch {
    // A host that keeps no agents: nothing to follow.
    return
  }

  // The main loop's own agents, as with commands: not one an agent started,
  // nor one another mod spawned for its own ends.
  const active = agents.filter(agent => ACTIVE.includes(agent.status) && !agent.parentId && !agent.spawnedBy)
  const known = await read($, watched)
  const done = await read($, settled)

  for (const agent of active) {
    if (!known.some(w => w.id === agent.id) && !done.includes(agent.id)) {
      await follow($, {
        kind: 'agent',
        id: agent.id,
        label: labelOf(agent.description || agent.type),
        command: '',
        outputPath: null,
      })
    }
  }

  // An agent's token count that grew since the last look is activity, words
  // or not.
  const now = await $.clock.now()

  await update($, watched, all =>
    all.map(w => {
      const agent = w.kind === 'agent' ? active.find(a => a.id === w.id) : undefined

      if (!agent || typeof agent.tokenCount !== 'number' || agent.tokenCount === w.tokens) {
        return w
      }

      return { ...w, tokens: agent.tokenCount, ...(w.tokens !== undefined ? { actedAt: now } : {}) }
    }),
  )

  for (const gone of known.filter(w => w.kind === 'agent' && !active.some(agent => agent.id === w.id))) {
    const last = agents.find(agent => agent.id === gone.id)?.status

    await finish($, gone.id, last === 'failed' || last === 'killed' ? last : 'finished')
  }
}

// The last few lines of an output, for the pointer's tooltip.
const lastLines = (text: string, count: number): string =>
  text
    .split('\n')
    .map(row => row.trimEnd())
    .filter(row => row.trim() !== '')
    .slice(-count)
    .join('\n')
    .slice(-600)

async function gather($: EngineInterface, work: Watched, now: number, durations: Durations): Promise<Facts> {
  const facts: Facts = {
    watched: work,
    elapsedMs: now - work.startedAt,
    usualMs: null,
    silentMs: null,
    last: '',
  }

  const before = work.kind === 'command' ? usual(durations, work.command) : null

  facts.usualMs = before?.ms ?? null
  facts.usualIsExact = before?.isExact ?? true

  try {
    if (work.kind === 'agent') {
      const messages = await $.session.messages({ agentId: work.id, last: 20 })

      if (Array.isArray(messages)) {
        const spoken = [...messages].reverse().find(m => m.role === 'assistant' && m.text.trim())

        facts.last = tail(spoken?.text ?? '', 800)
        facts.actions = messages
          .flatMap(m => (m.role === 'assistant' ? m.toolUses : []))
          .slice(-8)
          .map(actionOf)
        // No file to date: words that changed since the last look are news.
        facts.saidAt = work.tail !== undefined && facts.last.trim() !== '' && lastLines(facts.last, 5) !== work.tail ? now : null
      }

    } else if (work.outputPath) {
      const stat = await $.fs.stat(work.outputPath)

      facts.silentMs = Math.max(0, now - stat.mtimeMs)
      facts.last =
        stat.size <= READ_LIMIT ? tail(await $.fs.read(work.outputPath), 2500) : '(output too large to read)'
    }
  } catch {
    // An output file not written yet, or a conversation not readable: the
    // watcher judges by the time alone.
  }

  return facts
}

// Where a command's output goes, read from its result in the transcript: the
// tool's answer says it in words, and a hook after the call sees no words.
async function findOutputPaths($: EngineInterface, list: readonly Watched[]): Promise<void> {
  const missing = list.filter(w => w.kind === 'command' && !w.outputPath && w.toolUseId)

  if (missing.length === 0) {
    return
  }

  let found: Record<string, string> = {}

  try {
    const rows = await $.session.messages({ last: 60 })

    for (const row of Array.isArray(rows) ? rows : []) {
      for (const result of row.toolResults ?? []) {
        const work = missing.find(w => w.toolUseId === result.tool_use_id)
        const path = work ? outputPathIn(result.text) : null

        if (work && path) {
          found = { ...found, [work.id]: path }
        }
      }
    }
  } catch {
    return
  }

  if (Object.keys(found).length > 0) {
    await update($, watched, all => all.map(w => (found[w.id] ? { ...w, outputPath: found[w.id]! } : w)))
  }
}

// One look at the work: the line rewritten, the main model woken if need be.
async function check($: EngineInterface, settings: Settings): Promise<void> {
  await syncAgents($)

  await findOutputPaths($, await read($, watched))

  const now = await $.clock.now()
  const list = await read($, watched)

  if (list.length === 0) {
    await clearStale($)

    return
  }

  const durations = await durationsOf($)
  const facts: Facts[] = []

  for (const work of list) {
    facts.push(await gather($, work, now, durations))
  }

  // Before the person has typed anything since the mod loaded, their last own
  // messages in the transcript say which language they read; failing those, the
  // last ones any session of theirs kept.
  if ((await read($, samples)).length === 0) {
    let found: string[] = []

    try {
      const rows = await $.session.messages({ last: 200 })

      found = (Array.isArray(rows) ? rows : [])
        .filter(row => row.role === 'user' && isOwnWords(row.text))
        .reduce((all: string[], row) => withSample(all, sampleOf(row.text)), [])
    } catch {
      // No transcript to read.
    }

    if (found.length === 0) {
      found = keptSamples(await $.store.get(SAMPLES), await $.store.get(SAMPLE))
    }

    // What was typed while the store was read stands.
    await update($, samples, now => (now.length > 0 ? now : found))
  }

  // A service whose output has not moved since the last look gives the
  // watcher nothing to read: it is not asked about it.
  const asked = facts.filter(f => needsWatcher(f, now))
  let report: ReturnType<typeof parseReport> = null

  if (asked.length > 0) {
    try {
      const reply = await $.model.complete({
        model: settings.model,
        system: systemPrompt(settings.language, await read($, samples)),
        prompt: asked.map(describe).join('\n\n---\n\n'),
        maxTokens: replyTokens(asked.length),
        timeoutMs: WATCHER_TIMEOUT_MS,
      })

      report = reply.isAnswered ? parseReport(reply.text) : null

      if (report === null) {
        $.ui.log(`task-watch: no report from ${settings.model}: ${reply.isAnswered ? 'an answer of another shape' : reply.reason}`, {
          to: 'debug',
        })
      }
    } catch (error) {
      // A model the engine refuses to call: the line falls back to the bare facts.
      $.ui.log(`task-watch: ${settings.model} was not asked: ${error instanceof Error ? error.message : String(error)}`, {
        to: 'debug',
      })
    }
  }

  // What this look learned: which work is a service, what it is called in the
  // person's language, what it is doing, and when each output moved.
  const services = new Set(report?.services ?? [])
  const titles = report?.titles ?? {}
  const statuses = report?.statuses ?? {}

  await update($, watched, all =>
    all.map(w => {
      const seen = facts.find(f => f.watched.id === w.id)
      const changedAt = seen ? outputAt(seen, now) : null
      const status = statuses[w.id]

      return {
        ...w,
        // The usual time as this look reckons it, which the row draws too.
        ...(seen && w.kind === 'command' ? { usualMs: seen.usualMs } : {}),
        service: w.service === true || services.has(w.id),
        outputAt: changedAt ?? w.outputAt ?? 0,
        ...(titles[w.id] ? { title: titles[w.id] } : {}),
        ...(status ? { status } : {}),
        ...(seen?.last.trim() ? { tail: lastLines(seen.last, 5) } : {}),
      }
    }),
  )

  const known = await read($, watched)
  const current = (f: Facts): Facts => ({ ...f, watched: known.find(w => w.id === f.watched.id) ?? f.watched })
  const looked = facts.map(current)
  // What looks wrong: work silent for the stall time, in the row as ⏸ and its
  // span; and the work the watcher named, with its reason. A name that matches
  // nothing falls on the only work it was asked about, or on none.
  const named = report?.verdict === 'suspect'
    ? (looked.find(f => f.watched.id === report.subject) ?? (asked.length === 1 ? current(asked[0]!) : null))
    : null
  const wrong = new Map<string, { facts: Facts; why: string; wakeWhy: string }>()

  for (const f of looked.filter(f => isStalled(f, settings.stallMs))) {
    wrong.set(f.watched.id, { facts: f, why: `⏸ ${formatShort(f.silentMs ?? 0)}`, wakeWhy: silentFor(f.silentMs ?? 0) })
  }

  if (named && !wrong.has(named.watched.id)) {
    wrong.set(named.watched.id, { facts: named, why: report?.reason || WARN_ONLY, wakeWhy: report?.reason || 'the watcher found it suspicious' })
  }

  // Work the main model said is fine stays quiet until its output moves again.
  const accepted = (f: Facts): boolean => {
    const ackedAt = f.watched.ackedAt ?? 0
    const changedAt = outputAt(f, now)

    return ackedAt > 0 && !(changedAt !== null && changedAt > ackedAt)
  }
  const open = [...wrong.values()].filter(w => !accepted(w.facts))
  // A look with no report keeps the watcher's earlier warnings: it learned
  // nothing new of them. Silence it can still tell.
  const keep = report === null && asked.length > 0

  await update($, watched, all =>
    all.map(w => {
      const mine = open.find(o => o.facts.watched.id === w.id)
      const earlier = keep && w.warn && !w.warn.startsWith('⏸') ? w.warn : ''

      return { ...w, warn: mine ? mine.why : earlier }
    }),
  )

  // One wake-up a look, about the first wrong work not yet raised in this
  // state; others wait for the next look.
  const raise = settings.wake ? open.find(o => mayAlert(o.facts.watched, outputAt(o.facts, now))) : undefined

  if (raise) {
    await update($, watched, all => all.map(w => (w.id === raise.facts.watched.id ? { ...w, alertedAt: now } : w)))
    // A turn of its own once the session is idle; not awaited, as it resolves
    // only when that turn starts. The main model reads the reason in English
    // where the row shows a glyph.
    void $.prompt.submit({ text: wakeText(raise.facts, raise.wakeWhy) })
  }
}

// The main model's word that a piece of work is fine: no more wake-ups over it
// until its output moves. Answers what the model reads back.
export async function acknowledge($: EngineInterface, id: string, isServiceWork: boolean): Promise<string> {
  const now = await $.clock.now()
  const all = await read($, watched)
  const known = all.find(w => w.id === id)

  if (!known) {
    const followed = all.map(w => `"${w.id}" (${w.label})`)
    const head = id ? `task-watch follows no work with id "${id}" now.` : 'Give the id of the work, as the wake-up named it: { "id": "…" }.'

    return `${head} ${followed.length > 0 ? `It follows: ${followed.join(', ')}.` : 'It follows nothing now: the work has ended, and its row goes by itself.'}`
  }

  await update($, watched, all =>
    all.map(w => (w.id === id ? { ...w, ackedAt: now, warn: '', service: w.service === true || isServiceWork } : w)),
  )

  return `task-watch will not raise "${known.label}" again until its output shows something new.`
}

// Rows of ended work go a minute after the end.
export async function clearStale($: EngineInterface): Promise<void> {
  const now = await $.clock.now()

  await update($, ended, list => {
    const kept = list.filter(e => now - e.at < LINGER_MS)

    return kept.length === list.length ? list : kept
  })
}

// A look that is still under way is not overtaken by the next one; one asked
// for meanwhile (new work's first look) runs right after it.
let isLooking = false
let isAskedAgain = false

// One guarded look: what the timer runs, and what runs soon after work starts.
export async function look($: EngineInterface, settings: Settings): Promise<void> {
  if (isLooking) {
    isAskedAgain = true

    return
  }

  isLooking = true

  try {
    do {
      isAskedAgain = false

      try {
        await check($, settings)
      } catch (error) {
        // A failed look leaves the line as it was; the next one tries again.
        const said = error instanceof Error ? error.message : String(error)

        $.ui.log(`task-watch: a look at the work failed: ${said}`, { to: 'debug' })
      }
    } while (isAskedAgain)
  } finally {
    isLooking = false
  }
}

// The person's own message, kept among the samples of the language to write in,
// for this session and as the fallback of the next.
export async function remember($: EngineInterface, text: string): Promise<void> {
  if (!isSample(text)) {
    return
  }

  await update($, samples, all => withSample(all, text))
  await $.store.set(SAMPLES, await read($, samples))
}
