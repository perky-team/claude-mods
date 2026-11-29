// What the watch does through the engine: follows the work, asks the watcher
// model, keeps each piece of work's line, wakes the main model.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Ended, Watched } from '../types'
import {
  ACTIVE,
  describe,
  formatSpan,
  isOwnWords,
  isService,
  isStalled,
  mayAlert,
  nameOf,
  needsWatcher,
  outcomeOf,
  outputAt,
  parseReport,
  silentFor,
  sampleOf,
  systemPrompt,
  tail,
  usual,
  wakeText,
  withRun,
} from './logic'
import type { Durations, Facts, Settings } from './logic'

const watched = atom({ plugin: 'task-watch', key: 'watched' } as const, [])
const ended = atom({ plugin: 'task-watch', key: 'ended' } as const, [])
const sample = atom({ plugin: 'task-watch', key: 'sample' } as const, '')

const DURATIONS = 'durations'
const SAMPLE = 'sample'
// An output file past this is judged by its age alone: its end is not read.
const READ_LIMIT = 1_000_000
// How long the row of ended work stays.
export const LINGER_MS = 60 * 1000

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

// Agents come and go without a call of the mod's own: the list is the truth.
export async function syncAgents($: EngineInterface): Promise<void> {
  let agents: Awaited<ReturnType<EngineInterface['agent']['list']>>

  try {
    agents = await $.agent.list()
  } catch {
    // A host that keeps no agents: nothing to follow.
    return
  }

  const active = agents.filter(agent => ACTIVE.includes(agent.status))
  const known = await read($, watched)

  for (const agent of active) {
    if (!known.some(w => w.id === agent.id)) {
      await follow($, {
        kind: 'agent',
        id: agent.id,
        label: agent.description || agent.type,
        command: '',
        outputPath: null,
      })
    }
  }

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
      const messages = await $.session.messages({ agentId: work.id })

      if (Array.isArray(messages)) {
        const spoken = [...messages].reverse().find(m => m.role === 'assistant' && m.text.trim())

        facts.last = tail(spoken?.text ?? '', 800)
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

// One look at the work: the line rewritten, the main model woken if need be.
export async function check($: EngineInterface, settings: Settings): Promise<void> {
  await syncAgents($)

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
  // message in the transcript says which language they read; failing that, the
  // last one any session of theirs kept.
  if ((await read($, sample)) === '') {
    let found = ''

    try {
      const rows = await $.session.messages()

      found = [...rows]
        .reverse()
        .filter(row => row.role === 'user' && isOwnWords(row.text))
        .map(row => sampleOf(row.text))
        .find(text => /\p{L}{3}/u.test(text)) ?? ''
    } catch {
      // No transcript to read.
    }

    if (found === '') {
      const kept: unknown = await $.store.get(SAMPLE)

      found = typeof kept === 'string' ? kept : ''
    }

    if (found !== '') {
      await update($, sample, () => found)
    }
  }

  // A service whose output has not moved since the last look gives the
  // watcher nothing to read: it is not asked about it.
  const asked = facts.filter(f => needsWatcher(f, now))
  let report: ReturnType<typeof parseReport> = null

  if (asked.length > 0) {
    try {
      const reply = await $.model.complete({
        model: settings.model,
        system: systemPrompt(settings.language, await read($, sample)),
        prompt: asked.map(describe).join('\n\n---\n\n'),
        maxTokens: 300,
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
  // An answer of the older shape gives one line for all: it is the line of
  // the work when there is only one.
  const statusOf = (id: string): string | undefined => statuses[id] ?? (asked.length === 1 && asked[0]!.watched.id === id ? statuses['*'] : undefined)

  await update($, watched, all =>
    all.map(w => {
      const seen = facts.find(f => f.watched.id === w.id)
      const changedAt = seen ? outputAt(seen, now) : null
      const status = statusOf(w.id)

      return {
        ...w,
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
  const stalled = looked.filter(f => isStalled(f, settings.stallMs))
  const longest = looked.reduce((a, b) => (b.elapsedMs > a.elapsedMs ? b : a))
  const suspect = report?.verdict === 'suspect' ? (looked.find(f => f.watched.id === report?.subject) ?? longest) : null
  const subject = stalled[0] ?? suspect
  // The row draws silence as a glyph, in no language; the watcher's reason is
  // in the person's language.
  const why = stalled[0] ? `⏸ ${formatSpan(stalled[0].silentMs ?? 0)}` : (report?.reason ?? '')
  // Work the main model said is fine stays quiet until its output moves again.
  const ackedAt = subject?.watched.ackedAt ?? 0
  const changedAt = subject ? outputAt(subject, now) : null
  const isAccepted = ackedAt > 0 && !(changedAt !== null && changedAt > ackedAt)
  const isWrong = subject !== null && !isAccepted

  // One warning at a time, on the work it is about.
  await update($, watched, all =>
    all.map(w => ({ ...w, warn: isWrong && w.id === subject?.watched.id ? why || '⚠' : '' })),
  )

  if (subject !== null && isWrong && settings.wake && mayAlert(subject.watched, changedAt)) {
    await update($, watched, all => all.map(w => (w.id === subject.watched.id ? { ...w, alertedAt: now } : w)))
    // A turn of its own once the session is idle; not awaited, as it resolves
    // only when that turn starts.
    // The main model reads the reason in English where the row shows a glyph.
    const reason = stalled[0] === subject ? silentFor(subject.silentMs ?? 0) : why

    void $.prompt.submit({ text: wakeText(subject, reason || 'the watcher found it suspicious') })
  }
}

// The main model's word that a piece of work is fine: no more wake-ups over it
// until its output moves. Answers what the model reads back.
export async function acknowledge($: EngineInterface, id: string, isServiceWork: boolean): Promise<string> {
  const now = await $.clock.now()
  const known = (await read($, watched)).find(w => w.id === id)

  if (!known) {
    return `task-watch follows no work with id "${id}" now.`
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

// A look that is still under way is not overtaken by the next one.
let isLooking = false

// One guarded look: what the timer runs, and what runs soon after work starts.
export async function look($: EngineInterface, settings: Settings): Promise<void> {
  if (isLooking) {
    return
  }

  isLooking = true

  try {
    await check($, settings)
  } catch (error) {
    // A failed look leaves the line as it was; the next one tries again.
    const said = error instanceof Error ? error.message : String(error)

    $.ui.log(`task-watch: a look at the work failed: ${said}`, { to: 'debug' })
  } finally {
    isLooking = false
  }
}

// The person's own message, kept as the sample of the language to write in,
// for this session and as the fallback of the next.
export async function remember($: EngineInterface, text: string): Promise<void> {
  if (!/\p{L}{3}/u.test(text)) {
    return
  }

  await update($, sample, () => text)
  await $.store.set(SAMPLE, text)
}
