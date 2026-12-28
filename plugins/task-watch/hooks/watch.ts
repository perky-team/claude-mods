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
  isStalled,
  isLeftBehind,
  isService,
  isUnreal,
  labelOf,
  mayAlert,
  nameOf,
  needsWatcher,
  outcomeOf,
  outputAt,
  outputPathIn,
  parseReport,
  plain,
  replyTokens,
  silentFor,
  systemPrompt,
  tail,
  usual,
  wakeText,
  withRun,
  WATCHER_TIMEOUT_MS,
  FIRST_LOOK_MS,
  startedBy,
  stoppedBy,
} from './logic'
import type { Call, Durations, Facts, Settings } from './logic'
import { probe, seenOf } from './processes'
import { readLanguage } from './speech'

const watched = atom({ plugin: 'task-watch', key: 'watched' } as const, [])
const ended = atom({ plugin: 'task-watch', key: 'ended' } as const, [])
// Agents whose end was already shown. One that ended with background work of
// its own still lists as waiting, which is not work at hand: it is followed
// again only when a turn of its own starts.
const settled = atom({ plugin: 'task-watch', key: 'settled' } as const, [])
// The last row of the main transcript read for calls, with none in flight at
// or before it; '' until the first read sets it.
const cursor = atom({ plugin: 'task-watch', key: 'cursor' } as const, '')

const DURATIONS = 'durations'
// How much of an output's end is read: a log may be of any size.
const READ_LIMIT = 64 * 1024
// How long the row of ended work stays.
export const LINGER_MS = 60 * 1000

async function durationsOf($: EngineInterface): Promise<Durations> {
  const stored: unknown = await $.store.get(DURATIONS)

  return typeof stored === 'object' && stored !== null ? (stored as Durations) : {}
}

// Whether the work is new: work already followed, or whose end was already
// shown, is not followed again.
export async function follow($: EngineInterface, work: Omit<Watched, 'startedAt' | 'alertedAt'>, startedAt?: number): Promise<boolean> {
  if ((await read($, settled)).includes(work.id)) {
    return false
  }

  const now = startedAt ?? (await $.clock.now())
  const before = work.kind === 'command' ? usual(await durationsOf($), work.command) : null
  const entry: Watched = { ...work, startedAt: now, alertedAt: 0, ackedAt: 0, outputAt: 0, usualMs: before?.ms ?? null }
  let isNew = false

  await update($, watched, list => {
    isNew = !list.some(w => w.id === entry.id)

    return isNew ? [...list, entry] : list
  })

  return isNew
}

// How many rows the first read of the transcript takes; later reads go on from
// the cursor.
const FIRST_READ = 20

// The main loop's answered calls the transcript gained since the last read.
// Where a mod of the organization keeps PostToolUse from this one, these are
// how it hears of work sent to the background. A call still in flight holds
// the cursor before its row, so its answer is read the next time.
export async function newCalls($: EngineInterface): Promise<Call[]> {
  const from = await read($, cursor)
  let rows = await $.session.messages(from ? { after: from } : { last: FIRST_READ })

  // The row read on from is gone (a compaction): the newest rows instead.
  if ('deny' in rows) {
    rows = await $.session.messages({ last: FIRST_READ })
  }

  if ('deny' in rows || !Array.isArray(rows)) {
    return []
  }

  const calls: Call[] = []
  let next = from
  let isHeld = false

  for (const row of rows) {
    for (const use of row.toolUses ?? []) {
      if (use.text === undefined && use.result === undefined) {
        isHeld = true
      } else if (!use.isError) {
        calls.push({ tool: use.tool, input: use.input ?? {}, result: use.result ?? null, text: use.text ?? '', toolUseId: use.tool_use_id })
      }
    }

    if (!isHeld && row.uuid) {
      next = row.uuid
    }
  }

  if (next !== from) {
    await update($, cursor, () => next)
  }

  return calls
}

// What a call of the main loop says of background work: a command sent
// there, which the watcher first looks at a moment later, or a stop that ran.
export async function heard($: EngineInterface, settings: Settings, call: Call): Promise<void> {
  const work = startedBy(call)

  // The name the main model gave the work stands for a moment; then the
  // watcher says in the person's language what is going on.
  if (work && (await follow($, work))) {
    $.clock.after(FIRST_LOOK_MS, () => look($, settings))
  }

  const stopped = stoppedBy(call)

  if (stopped) {
    await finish($, stopped, 'stopped')
    $.clock.after(LINGER_MS, () => clearStale($))
  }
}

// The calls the transcript gained: the way to hear of them where PostToolUse
// does not reach the mod.
export async function readCalls($: EngineInterface, settings: Settings): Promise<void> {
  let calls: Call[]

  try {
    calls = await newCalls($)
  } catch {
    // A host with no transcript to read: PostToolUse alone tells.
    return
  }

  for (const call of calls) {
    await heard($, settings, call)
  }
}

// The transcript as it stands is read: what is in it already is no new work.
// A reload goes on from the cursor the session keeps.
export async function skipCalls($: EngineInterface): Promise<void> {
  if (await read($, cursor)) {
    return
  }

  const rows = await $.session.messages({ last: 1 })
  const last = 'deny' in rows || !Array.isArray(rows) ? undefined : rows.at(-1)?.uuid

  await update($, cursor, () => last ?? '')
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

// A command the main loop waits on gets a row once it has run this long: the
// many short ones would only flicker.
export const FOREGROUND_MS = 30 * 1000

// A call of the main loop as `tool.call` gives it.
export type ForegroundCall = { id: string; command: string; description: string }

// The command still runs after half a minute: a row from its start.
export async function followForeground($: EngineInterface, call: ForegroundCall, startedAt: number): Promise<void> {
  await follow(
    $,
    { kind: 'command', id: call.id, label: labelOf(call.description) || labelOf(call.command), command: call.command, outputPath: null, foreground: true },
    startedAt,
  )
}

// The command the main loop waited on is answered: a row says how it ended.
// One sent to the background (ctrl+b, its timeout) goes on as background work,
// from the time it started.
export async function endForeground($: EngineInterface, settings: Settings, call: ForegroundCall, answer: { result?: unknown; text?: string; isError?: boolean; deny?: string } | null): Promise<void> {
  const work = (await read($, watched)).find(w => w.id === call.id)
  const moved = answer?.result === undefined ? null : startedBy({ tool: 'Bash', input: { command: call.command, description: call.description }, result: answer.result, text: answer.text ?? '', toolUseId: call.id })

  if (moved) {
    await update($, watched, list => list.filter(w => w.id !== call.id))
    await heard($, settings, { tool: 'Bash', input: { command: call.command, description: call.description }, result: answer!.result, text: answer!.text ?? '', toolUseId: call.id })

    if (work) {
      await update($, watched, list => list.map(w => (w.id === moved.id ? { ...w, startedAt: Math.min(w.startedAt, work.startedAt) } : w)))
    }

    return
  }

  if (!work) {
    return
  }

  const record = typeof answer?.result === 'object' && answer.result !== null ? (answer.result as Record<string, unknown>) : {}
  const exit = /exit code (\d+)/i.exec(answer?.text ?? '')

  if (answer === null || answer.deny !== undefined || record.interrupted === true) {
    await finish($, call.id, 'stopped')
  } else if (answer.isError) {
    await finish($, call.id, exit ? 'completed' : 'failed', exit ? Number(exit[1]) : null)
  } else {
    await finish($, call.id, 'completed')
  }

  $.clock.after(LINGER_MS, () => clearStale($))
}

// Rows of commands the main loop waited on, left by a load of the mod that
// was replaced while they ran: no one is left to see them end.
// Rows of a command whose id is no task's either, which 1.8.0 and before took
// from a command's output that quoted an engine's answer.
export async function dropForeground($: EngineInterface): Promise<void> {
  await update($, watched, list => (list.some(isLeftBehind) ? list.filter(w => !isLeftBehind(w)) : list))
}

// An id whose end was shown: a command whose call the transcript is read for
// after its end, or an agent still listed as waiting, is not new work.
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
    activity: work.activity ?? null,
  }

  const before = work.kind === 'command' ? usual(durations, work.command) : null

  facts.usualMs = before?.ms ?? null
  facts.usualIsExact = before?.isExact ?? true

  try {
    if (work.kind === 'agent') {
      const messages = await $.session.messages({ agentId: work.id, last: 20 })

      if (Array.isArray(messages)) {
        const spoken = [...messages].reverse().find(m => m.role === 'assistant' && m.text.trim())

        facts.last = tail(plain(spoken?.text ?? ''), 800)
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
        tail(plain(await $.fs.read(work.outputPath, { offset: Math.max(0, stat.size - READ_LIMIT), length: READ_LIMIT })), 2500)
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

// What the processes of the commands are at, by the system's own word: silence
// alone does not tell a queue from a hang. Services are not asked about, as
// their silence is no alarm. With `isRefresh` only the ones last seen waiting
// are looked at, between the looks: the row says when the wait is over.
export async function learnActivity($: EngineInterface, isRefresh = false): Promise<void> {
  const isWanted = (w: Watched): boolean =>
    w.kind === 'command' && !w.foreground && Boolean(w.outputPath) && !isService(w) && (!isRefresh || w.activity === 'queue' || w.activity === 'wait')

  if (!(await read($, watched)).some(isWanted)) {
    return
  }

  const found = await probe($)

  if (found === null) {
    return
  }

  const now = await $.clock.now()

  await update($, watched, all =>
    all.map(w => {
      if (!isWanted(w)) {
        return w
      }

      const { activity, sample } = seenOf(found, w, now)

      return { ...w, activity, ...(sample ? { sample } : {}), ...(activity ? { activeAt: now } : {}) }
    }),
  )
}

// One look at the work: the line rewritten, the main model woken if need be.
async function check($: EngineInterface, settings: Settings): Promise<void> {
  await syncAgents($)

  await findOutputPaths($, await read($, watched))
  await learnActivity($)

  const now = await $.clock.now()
  // A command the main loop waits on has its row and its time alone.
  const list = (await read($, watched)).filter(w => !w.foreground)

  if (list.length === 0) {
    await clearStale($)

    return
  }

  const durations = await durationsOf($)
  const gathered: Facts[] = []

  for (const work of list) {
    gathered.push(await gather($, work, now, durations))
  }

  // The engine writes a background command's output file as it starts it: a
  // command whose file no look ever found was no background work, words
  // that a command's output quoted, say. Its row goes, with no word of an end.
  const unreal = gathered.filter(f => isUnreal(f, now)).map(f => f.watched.id)

  for (const id of unreal) {
    await settle($, id)
  }

  if (unreal.length > 0) {
    await update($, watched, all => all.filter(w => !unreal.includes(w.id)))
  }

  const facts = gathered.filter(f => !unreal.includes(f.watched.id))

  // A service whose output has not moved since the last look gives the
  // watcher nothing to read: it is not asked about it.
  const asked = facts.filter(f => needsWatcher(f, now))
  let report: ReturnType<typeof parseReport> = null

  if (asked.length > 0) {
    try {
      const reply = await $.model.complete({
        model: settings.model,
        system: systemPrompt(settings.language.toLowerCase() === 'auto' ? ((await readLanguage($))?.name ?? 'English') : settings.language),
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
        ...(seen && seen.silentMs !== null ? { outputSeen: true } : {}),
        ...(titles[w.id] ? { title: titles[w.id] } : {}),
        ...(status ? { status } : {}),
        ...(seen?.last.trim() ? { tail: lastLines(seen.last, 5) } : {}),
      }
    }),
  )

  const known = await read($, watched)
  const current = (f: Facts): Facts => ({ ...f, watched: known.find(w => w.id === f.watched.id) ?? f.watched })
  // Work that ended while the watcher was asked has its own row by now.
  const looked = facts.filter(f => known.some(w => w.id === f.watched.id)).map(current)
  // What looks wrong: work silent for the stall time, in the row as ⏸ and its
  // span; and the work the watcher named, with its reason. A name that matches
  // nothing falls on the only work it was asked about, or on none.
  const named = report?.verdict === 'suspect'
    ? (looked.find(f => f.watched.id === report.subject) ?? (asked.length === 1 ? (looked.find(f => f.watched.id === asked[0]!.watched.id) ?? null) : null))
    : null
  // Silence or a long run is no fault of work that waits or is at work.
  const isExcused = report?.isStall === true && Boolean(named?.activity)
  const wrong = new Map<string, { facts: Facts; why: string; wakeWhy: string }>()

  for (const f of looked.filter(f => isStalled(f, settings.stallMs, settings.waitMs))) {
    wrong.set(f.watched.id, { facts: f, why: `⏸ ${formatShort(f.silentMs ?? 0)}`, wakeWhy: silentFor(f.silentMs ?? 0, f.activity) })
  }

  if (named && !isExcused && !wrong.has(named.watched.id)) {
    wrong.set(named.watched.id, { facts: named, why: report?.reason || WARN_ONLY, wakeWhy: report?.reason || 'the watcher found it suspicious' })
  }

  // Work the main model said is fine stays quiet until its output moves again.
  const accepted = (f: Facts): boolean => {
    const ackedAt = f.watched.ackedAt ?? 0
    const changedAt = outputAt(f, now)

    return ackedAt > 0 && !(changedAt !== null && changedAt > ackedAt)
  }
  const open = [...wrong.values()].filter(w => !accepted(w.facts))
  // Work the watcher said nothing of, as it gave no report or was not asked
  // about it, keeps its earlier warning. Silence the look can still tell.
  const isUntold = (id: string): boolean => report === null || !asked.some(f => f.watched.id === id)

  await update($, watched, all =>
    all.map(w => {
      const mine = open.find(o => o.facts.watched.id === w.id)
      const earlier = isUntold(w.id) && w.warn && !w.warn.startsWith('⏸') ? w.warn : ''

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
