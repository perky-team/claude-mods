// The arithmetic and the text of the watch: nothing here touches the engine.

import type { Activity, Watched } from '../types'

export type Settings = {
  intervalMs: number
  stallMs: number
  // How long silence is let pass while the processes wait or work.
  waitMs: number
  model: string
  language: string
  wake: boolean
}

const MINUTE = 60 * 1000

const positive = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback

export const readSettings = (options: Readonly<Record<string, unknown>>): Settings => ({
  // Under a minute would spend more on watching than the work is worth.
  intervalMs: Math.max(1, positive(options.intervalMinutes, 5)) * MINUTE,
  stallMs: positive(options.stallMinutes, 10) * MINUTE,
  waitMs: positive(options.waitMinutes, 60) * MINUTE,
  model: typeof options.model === 'string' && options.model.trim() ? options.model.trim() : 'haiku',
  // `auto`: the language of the person's own messages in the session.
  language: typeof options.language === 'string' && options.language.trim() ? options.language.trim() : 'auto',
  wake: options.wake !== false,
})

// A command meant to keep running until stopped: a dev server, a watcher, a
// follow. Its silence is no alarm. The watcher model may also say so.
const SERVICE =
  /\b(nodemon|http-server|live-server|uvicorn|gunicorn|hypercorn|webpack-dev-server)\b|\b(vite|storybook)\b(?! build\b)|\b(next|nuxt|astro|remix|svelte-kit|gatsby|ng) (dev|serve|start)\b|\b(npm|pnpm|yarn|bun) (run )?([\w-]+:)*(dev|start|serve|watch|preview)\b|\s--watch\b|(^|[;&|(]\s*)watch\s|\bcargo watch\b|\sserve(\s|$)|http\.server|runserver|\bflask run\b|\brails s(erver)?\b|\btail -[fF]\b|journalctl\b.* -f\b|\bkubectl\b.*\b(logs|port-forward)\b|\bdocker(-| )compose\b[^;&|]*\bup\b(?!.*(\s-d\b|--detach))/

// Parts of a command line that name a service or a watch and yet end: an
// install of one, a wait for a run in CI or for a rollout.
const ENDS = /\b(npm|pnpm|yarn|bun|pip3?) (i|install|add|ci)\b[^;&|]*|\bgh\b[^;&|]*|\bkubectl rollout\b[^;&|]*/g

export const looksLikeService = (command: string): boolean => SERVICE.test(command.replace(ENDS, ''))

// A timer the session starts for its own pacing is not work to watch.
export const isTimer = (command: string): boolean => /^\s*sleep\s+[\d.]+[smhd]?\s*$/.test(command)

// "Output is being written to: <path>." in a backgrounded command's result.
export const outputPathIn = (text: string): string | null => {
  const found = /Output is being written to:\s*(\S+)/.exec(text)

  return found?.[1] ? found[1].replace(/[.,;]+$/, '') : null
}

// One tool call of the main loop, as a PostToolUse or the transcript tells
// of it once it is answered.
export type Call = {
  tool: string
  input: Readonly<Record<string, unknown>>
  // The tool's record; null where none was kept.
  result: unknown
  // The result as the model read it; '' where it was not given.
  text: string
  toolUseId: string
}

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

// A Bash call's answer when it sent its command to the background, by the
// model's wish or by a press of ctrl+b, names the task's id: letters, digits,
// `_` and `-`.
const BACKGROUND_ID = /(?:running in background|manually backgrounded by user) with ID: ([\w-]+)[.,;]?(?:\s|$)/

// A row no one can end at a start of the mod: a command the main loop waited
// on under a load of the mod since replaced, or one whose id is no task's,
// which 1.8.0 and before took from a command's output that quoted an answer.
export const isLeftBehind = (work: { kind: string; id: string; foreground?: boolean }): boolean =>
  work.foreground === true || (work.kind === 'command' && !/^[\w-]+$/.test(work.id))

// The work a call sent to the background, or null: a Bash call whose answer
// names a task, and no pacing timer of the session's.
export const startedBy = (call: Call): Omit<Watched, 'startedAt' | 'alertedAt'> | null => {
  if (call.tool !== 'Bash') {
    return null
  }

  const record = recordOf(call.result)
  // With the tool's own record, the words are the command's output, which may
  // quote such an answer: the record alone tells.
  const hasRecord = typeof record.stdout === 'string' || typeof record.interrupted === 'boolean'
  const id = textOf(record.backgroundTaskId) || (hasRecord ? '' : (BACKGROUND_ID.exec(call.text)?.[1] ?? ''))
  const command = textOf(call.input.command)

  if (!id || isTimer(command)) {
    return null
  }

  return {
    kind: 'command',
    id,
    label: labelOf(textOf(call.input.description)) || labelOf(command),
    command,
    outputPath: textOf(record.backgroundOutputPath) || outputPathIn(call.text),
    toolUseId: call.toolUseId,
  }
}

// The task a stop that ran ended, or null. A stop refused or failed is no
// answered call; its id is under either name the tool has had.
export const stoppedBy = (call: Call): string | null =>
  call.tool === 'TaskStop' ? textOf(call.input.task_id) || textOf(call.input.shell_id) || null : null

export type Notice = { id: string; status: string; exitCode: number | null }

// One notice's task, how it ended, and its exit code: the engine writes the
// code last in the summary ("… completed (exit code 0)"), so the last match
// counts, not a number the command's own description may hold.
const noticeOf = (block: string): Notice | null => {
  const id = /<task-id>([^<]+)<\/task-id>/.exec(block)?.[1]?.trim()

  if (!id) {
    return null
  }

  const summary = /<summary>([\s\S]*?)<\/summary>/.exec(block)?.[1] ?? block
  const codes = [...summary.matchAll(/exit code (-?\d+)/g)]
  const code = codes.at(-1)?.[1]

  return {
    id,
    status: /<status>([^<]+)<\/status>/.exec(block)?.[1]?.trim() ?? 'finished',
    exitCode: code === undefined ? null : Number(code),
  }
}

// Every task a prompt of notices reports on: the engine may join several.
export const notices = (text: string): Notice[] => {
  const blocks = text.split(/(?=<task-notification>)/).filter(block => block.includes('<task-id>'))

  return blocks.map(noticeOf).filter((notice): notice is Notice => notice !== null)
}

// How a piece of work ended, as its row says it: well, badly, or stopped. The
// mark says which; `detail` adds the exit code, or the engine's own word for a
// failure it gives no code for, which only the tooltip shows.
export type Outcome = { ok: boolean; stopped: boolean; detail: string }

export const outcomeOf = (status: string, exitCode: number | null): Outcome => {
  if (status === 'stopped' || status === 'killed') {
    return { ok: false, stopped: true, detail: '' }
  }

  if (exitCode !== null && exitCode !== 0) {
    return { ok: false, stopped: false, detail: `exit ${exitCode}` }
  }

  return status === 'completed' || status === 'finished'
    ? { ok: true, stopped: false, detail: '' }
    : { ok: false, stopped: false, detail: status }
}

// The mark of the time left: an hourglass, asked for as plain text so it takes
// the row's color rather than an emoji's own.
export const LEFT = '⏳\uFE0E'

// How far along a task is against its usual time: the share, capped short of
// the end while it runs, and the time left or over. Null with no usual time.
export type Progress = { percent: number; text: string; over: boolean }

export const progressOf = (elapsedMs: number, usualMs: number | null | undefined): Progress | null => {
  if (!usualMs || usualMs <= 0) {
    return null
  }

  const over = elapsedMs > usualMs

  return {
    percent: Math.min(99, Math.max(0, Math.round((elapsedMs / usualMs) * 100))),
    over,
    // No words of the mod's own, which would be in no one's language: the
    // usual time after a slash, the time left after ⏳, the overrun with a plus.
    text: over
      ? `${formatShort(elapsedMs)} / ~${formatShort(usualMs)} · +${formatShort(elapsedMs - usualMs)}`
      : `${formatShort(elapsedMs)} / ~${formatShort(usualMs)} · ${LEFT}${formatShort(usualMs - elapsedMs)}`,
  }
}

// A span in the row's short form: "45s", "11m", "1h 20m".
export const formatShort = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))

  if (seconds < 60) {
    return `${seconds}s`
  }

  const minutes = Math.round(seconds / 60)

  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

// Runs are kept under two keys: the command itself, and the command with its
// numbers left out, which joins runs of similar commands.
const exactKey = (command: string): string => `=${command.trim().replace(/\s+/g, ' ').slice(0, 200)}`

export const signature = (command: string): string => command.trim().replace(/\d+/g, '#').replace(/\s+/g, ' ').slice(0, 120)

export type Durations = Readonly<Record<string, readonly number[]>>

const KEPT_RUNS = 5
// Two keys a command: some two hundred commands.
const KEPT_COMMANDS = 400

export const withRun = (durations: Durations, command: string, ms: number): Durations => {
  const next: Record<string, readonly number[]> = { ...durations }

  for (const key of [exactKey(command), signature(command)]) {
    // A key written again moves to the end, so the oldest are the first left out.
    const runs = [...(next[key] ?? []), ms].slice(-KEPT_RUNS)

    delete next[key]
    next[key] = runs
  }

  const keys = Object.keys(next)

  // The oldest commands go first once the record is full.
  for (const old of keys.slice(0, Math.max(0, keys.length - KEPT_COMMANDS))) {
    delete next[old]
  }

  return next
}

const middle = (runs: readonly number[] | undefined): number | null => {
  const sorted = [...(runs ?? [])].sort((a, b) => a - b)

  return sorted.length === 0 ? null : sorted[Math.floor(sorted.length / 2)]!
}

// The usual time of earlier runs: of this very command where it ran before,
// else of similar ones, whose numbers differ and may change the work's size.
export type Usual = { ms: number; isExact: boolean }

export const usual = (durations: Durations, command: string): Usual | null => {
  const exact = middle(durations[exactKey(command)])

  if (exact !== null) {
    return { ms: exact, isExact: true }
  }

  const similar = middle(durations[signature(command)])

  return similar === null ? null : { ms: similar, isExact: false }
}

export const formatSpan = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))

  if (seconds < 60) {
    return `${seconds}s`
  }

  const minutes = Math.floor(seconds / 60)

  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

// How soon after work starts it is first looked at.
export const FIRST_LOOK_MS = 20 * 1000

// An output as a terminal would show it: no colors nor other control signs, a
// row that holds one is not drawn at all, and of a line written over itself (a
// progress figure) its last state.
export const plain = (text: string): string =>
  text
    .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\-_])/g, '')
    .replace(/\r+\n/g, '\n')
    .replace(/[^\n]*\r(?=[^\n])/g, '')
    .replace(/[\0-\x08\x0b-\x1f\x7f-\x9f]|\p{Cs}/gu, '')

export const tail = (text: string, limit: number): string => (text.length > limit ? `…${text.slice(-limit)}` : text).replace(/\p{Cs}/gu, '')

// What the mod found out about one piece of work, for the watcher to read.
export type Facts = {
  watched: Watched
  elapsedMs: number
  usualMs: number | null
  // Since a command's output last changed; null when unknown.
  silentMs: number | null
  // When the work's last words changed, for work with no output file (an
  // agent): the last look's time when they differ from the look before.
  saidAt?: number | null
  // The end of a command's output, or an agent's last words.
  last: string
  // What a command's processes are at; absent or null for nothing known.
  activity?: Activity | null
  // Whether `usualMs` is of this very command, or of similar ones.
  usualIsExact?: boolean
  // An agent's latest tool calls, newest last ("Edit src/app.tsx").
  actions?: string[]
}

// The session's name for work on one line: a command with no description is
// named by its own start, whose line breaks would make the row taller.
export const labelOf = (text: string): string => plain(plain(text).replace(/\s+/g, ' ').trim().slice(0, 60))

// What the row calls the work: the watcher's name for it, in the person's
// language, once it gave one; until then the name the session gave it.
export const nameOf = (watched: { label: string; title?: string }): string => watched.title || watched.label

export const isService = (watched: { kind: string; command: string; service?: boolean }): boolean =>
  watched.kind === 'command' && (watched.service === true || looksLikeService(watched.command))

// What the watcher is told of the processes.
const AT: Record<Activity, string> = {
  queue: 'waiting for a lock that another process holds: it stands in a queue and goes on by itself',
  wait: 'waiting for something elsewhere, with pauses between two looks at it',
  busy: 'at work: they use the processor, though nothing is written to this output',
}

export const describe = (facts: Facts): string => {
  const { watched } = facts
  const lines = [
    `Id: ${watched.id}`,
    `${watched.kind === 'agent' ? 'Agent' : 'Command'}: ${watched.label}`,
    ...(isService(watched) ? ['Kind: a service, meant to keep running until stopped'] : []),
    ...(watched.kind === 'command' ? [`Command line: ${watched.command.slice(0, 300)}`] : []),
    `Running for: ${formatSpan(facts.elapsedMs)}`,
    `Usual duration of earlier runs: ${
      facts.usualMs === null
        ? 'unknown, first run on record'
        : facts.usualIsExact === false
          ? `${formatSpan(facts.usualMs)}, of similar commands whose numbers differ, which may change the amount of work`
          : formatSpan(facts.usualMs)
    }`,
    ...(facts.silentMs === null ? [] : [`Output last changed: ${formatSpan(facts.silentMs)} ago`]),
    ...(facts.activity ? [`Its processes: ${AT[facts.activity]}`] : []),
    ...(watched.kind === 'agent' && watched.actedAt ? [`Last activity (its token count grew): ${formatSpan(Math.max(0, watched.startedAt + facts.elapsedMs - watched.actedAt))} ago`] : []),
    ...(facts.actions && facts.actions.length > 0 ? ['Its latest actions, newest last:', ...facts.actions.map(a => `- ${a}`)] : []),
    watched.kind === 'agent' ? 'Its last words:' : 'End of its output:',
    facts.last.trim() ? facts.last.trim() : '(nothing yet)',
  ]

  return lines.join('\n')
}

// What the answer's "language" says: the one named, or with `auto` that of the
// person's latest messages; English where there is none to go by. Told to give
// "the English name of the language", a small model answered "English".
// The language is the one the mod's words are in (speech.ts), named once for
// all of them. The answer names it before anything is written in it: asked for
// the lines alone, a small model often kept to the language of the output it read.
export const systemPrompt = (language: string): string => {
  const tongue = 'in the language you named in "language"'

  return [
    'You watch background work for a coding assistant and report on it to the person waiting.',
    'You are given facts about each piece of work: what it is, how long it has run, how long such runs usually take, when its output last changed, and the end of its output.',
    'Answer with one JSON object and nothing else: {"language": string, "statuses": {"<Id>": string}, "verdict": "ok" | "suspect", "cause": "error" | "stall" | "", "reason": string, "subject": string, "services": string[], "titles": {"<Id>": string}}.',
    `"language": first, always ${language}.`,
    `"statuses": for each Id, one line, at most 80 characters, ${tongue}: what that work is doing right now and how far along it is, read from its output, such as "3 of 8 suites passed". No preamble, no quotes, no line breaks, no time figures (the row shows those).`,
    '"verdict": "suspect" only when the facts show a problem: errors or failures in the output, the same step or retry repeating, a run far longer than usual, or output that stopped changing where it should not. Work that is simply slow, or quiet while it builds or downloads, is "ok".',
    'Work whose processes are said to wait or to be at work is healthy however long it is silent or runs: it is "suspect" only on errors or failures in its output.',
    '"cause": for "suspect", "error" when the output shows errors, failures or the same step repeating, "stall" when it is only silent, slow or longer than usual; empty for "ok".',
    'An agent works through tool calls and may write no words for a long time: one whose latest actions move on and whose last activity is recent is at work, never "suspect" for silence. Judge an agent by its actions and activity, not by how old its last words are.',
    `"reason": empty for "ok"; for "suspect" one short sentence ${tongue} naming what looks wrong.`,
    '"subject": for "suspect", the Id of the work that looks wrong, one with errors before one that is only silent or slow; otherwise empty.',
    '"services": the Ids of the work meant to keep running until stopped, such as a dev server, a file watcher or a log follower. Silence or no end is normal for these: they are "suspect" only on errors in their output.',
    `"titles": for each Id, a short name for that work, at most 40 characters, ${tongue}, such as what a person would call it ("Vite dev server", "release build").`,
  ].join('\n')
}

export type Report = {
  // Each piece of work's own line, by its Id.
  statuses: Record<string, string>
  verdict: 'ok' | 'suspect'
  // Whether it is only the silence or the time that looks wrong.
  isStall: boolean
  reason: string
  subject: string
  services: string[]
  titles: Record<string, string>
}

const oneLine = (text: string, limit: number): string => {
  const flat = plain(text).replace(/\s+/g, ' ').trim()

  return flat.length > limit ? `${plain(flat.slice(0, limit - 1))}…` : flat
}

// An object of Id to text, each text one line, cut at `limit`; others left out.
const textsById = (value: unknown, limit: number): Record<string, string> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== '')
          .map(([id, text]) => [id, oneLine(text, limit)]),
      )
    : {}

// The watcher's answer, read leniently: a model may wrap its JSON in a fence
// or a sentence. Null when no status can be found in it.
export const parseReport = (text: string): Report | null => {
  const body = /\{[\s\S]*\}/.exec(text)?.[0]

  if (!body) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(body)

    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }

    const { statuses, verdict, cause, reason, subject, services, titles } = parsed as Record<string, unknown>
    const lines = textsById(statuses, 100)

    if (Object.keys(lines).length === 0) {
      return null
    }

    return {
      statuses: lines,
      verdict: verdict === 'suspect' ? 'suspect' : 'ok',
      isStall: cause === 'stall',
      reason: typeof reason === 'string' ? oneLine(reason, 200) : '',
      subject: typeof subject === 'string' ? subject.trim() : '',
      services: Array.isArray(services) ? services.filter((id): id is string => typeof id === 'string') : [],
      titles: textsById(titles, 40),
    }
  } catch {
    return null
  }
}

// A task whose output has not changed for the whole stall time, and that has
// itself run that long. A service may be silent for as long as it likes; a
// command whose processes wait or work, for the longer `waitMs`, and the stall
// time counts anew once they stop: a queue that has just opened is no stall.
export const isStalled = (facts: Facts, stallMs: number, waitMs: number = stallMs): boolean => {
  if (isService(facts.watched) || facts.silentMs === null) {
    return false
  }

  if (facts.activity) {
    return facts.silentMs >= Math.max(stallMs, waitMs)
  }

  const idleMs = facts.watched.activeAt ? facts.watched.startedAt + facts.elapsedMs - facts.watched.activeAt : facts.silentMs

  return Math.min(facts.silentMs, idleMs) >= stallMs && facts.elapsedMs >= stallMs
}

// When the output last changed: `now` less the silence, or when an agent's
// last words changed; null when unknown.
export const outputAt = (facts: Facts, now: number): number | null =>
  facts.silentMs !== null ? now - facts.silentMs : (facts.saidAt ?? null)

// The main model is woken over one piece of work once for one state of it: not
// again until its output has changed since the last wake-up, and not after it
// said the work is fine until the output has changed since then.
export const mayAlert = (watched: Watched, changedAt: number | null): boolean => {
  const after = Math.max(watched.alertedAt, watched.ackedAt ?? 0)

  return after === 0 || (changedAt !== null && changedAt > after)
}

// Whether the watcher has anything new to read about this work since the last
// look: any task or agent; a service only once its output has moved.
// How long a background command may go with no output file before it is
// taken for no background work at all.
export const NO_OUTPUT_MS = 5 * 60 * 1000

// A command whose output file the engine named and no look ever found.
export const isUnreal = (facts: Facts, now: number): boolean => {
  const work = facts.watched

  return work.kind === 'command' && Boolean(work.outputPath) && facts.silentMs === null && !work.outputSeen && now - work.startedAt >= NO_OUTPUT_MS
}

export const needsWatcher = (facts: Facts, now: number): boolean => {
  if (!isService(facts.watched)) {
    return true
  }

  const changedAt = outputAt(facts, now)

  return changedAt === null || changedAt > (facts.watched.outputAt ?? 0)
}

export const ACK_TOOL = 'acknowledge'
export const ACK_TOOL_FULL = 'mcp__task-watch__acknowledge'

// What the main model is told when it is woken: the facts in two lines, and
// what to do in one. The rest of how to answer is in the acknowledge tool's
// own description.
export const wakeText = (facts: Facts, why: string): string => {
  const running =
    facts.usualMs === null
      ? `running ${formatShort(facts.elapsedMs)}`
      : `running ${formatShort(facts.elapsedMs)} of usual ~${formatShort(facts.usualMs)}`

  return [
    `⚠ task-watch · ${facts.watched.id} · ${facts.watched.label}`,
    `${why} · ${running}`,
    `→ check it: wait, fix or stop · fine? ${ACK_TOOL_FULL} with id: "${facts.watched.id}" (service: true if it should keep running)`,
  ].join('\n')
}

// One tool call of an agent, in a few words: the tool and what it acted on.
export const actionOf = (use: { tool: string; input: Record<string, unknown> }): string => {
  const on = ['file_path', 'path', 'command', 'pattern', 'url', 'description', 'prompt']
    .map(key => use.input[key])
    .find((value): value is string => typeof value === 'string' && value.trim() !== '')

  return on ? `${use.tool} ${on.replace(/\s+/g, ' ').trim().slice(0, 80)}` : use.tool
}

const STILL: Record<Activity, string> = {
  queue: 'still waiting for a lock another process holds',
  wait: 'still waiting for something elsewhere',
  busy: 'its processes are at work',
}

// The reason a wake-up gives for silence: what the row shows as ⏸, and what
// the processes were at.
export const silentFor = (silentMs: number, activity?: Activity | null): string =>
  `silent ${formatShort(silentMs)}${activity ? `, ${STILL[activity]}` : ''}`

// The acknowledge tool's description: how to answer a wake-up, read once the
// model calls the tool or looks it up, rather than in every wake-up.
export const ACK_DESCRIPTION =
  'Answer a task-watch wake-up about a background command or agent. When woken, look at the work: if it is stuck or failing, wait, fix or stop it, and say so in a line or two. If it is fine (a server or watcher meant to keep running, or slow but healthy work), call this with its id, and service: true when it is meant to keep running until stopped; task-watch then stops raising it until its output shows something new. Never move the work out of the session to quiet the watch.'

export const ACTIVE: readonly string[] = ['pending', 'running', 'waiting']

// What the watcher may write: a line, a title and a share of the JSON for each
// piece of work, within a bound.
export const replyTokens = (works: number): number => Math.min(1500, 200 + 150 * works)

// How long the watcher is waited for before the look gives up on it.
export const WATCHER_TIMEOUT_MS = 60 * 1000
