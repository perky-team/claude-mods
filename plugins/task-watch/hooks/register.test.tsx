import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import {
  describe,
  formatSpan,
  looksLikeService,
  needsWatcher,
  systemPrompt,
  isStalled,
  isLeftBehind,
  isUnreal,
  NO_OUTPUT_MS,
  isTimer,
  mayAlert,
  notices,
  outputAt,
  replyTokens,
  outputPathIn,
  parseReport,
  readSettings,
  signature,
  usual,
  outcomeOf,
  progressOf,
  wakeText,
  withRun,
  labelOf,
  plain,
  startedBy,
  stoppedBy,
  tail,
} from './logic'
import { ownWords } from './language'
import { ENGLISH, ENGLISH_WORDS, wordsOf } from './words'
import { NAME_SYSTEM } from './speech'
import { barRuns, endedRowOf, explain, rowOf, rowSvg } from './draw'
import type { Facts } from './logic'

const BAND = {
  plugin: 'task-watch',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 160,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

// The engine's side of a background Bash call: its answer, the PostToolUse
// that follows it, and the result the transcript keeps, which names the
// output file. `bash` runs one call the way the engine does.
type Tested = Engine

const backgroundBash = (on: On, idOf: (command: string) => string, words: Record<string, string> = {}, saidOf: () => object[] | undefined = () => undefined) => {
  const results: { tool_use_id: string; text: string; isError: boolean; result: null }[] = []
  const answers = new Map<string, Record<string, unknown>>()

  on('tool.call', (_, e) => {
    if (e.tool !== 'Bash') {
      return { result: {} }
    }

    const id = idOf(String((e as { command?: unknown }).command ?? ''))
    const result = { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id }

    answers.set(id, result)
    results.push({ tool_use_id: `tu-${id}`, text: `Command running in background with ID: ${id}. Output is being written to: /tmp/x/${id}.output.`, isError: false, result: null })

    return { result }
  })
  on('classic.PostToolUse', () => ({}))
  on('session.messages', (_, e) =>
    e.agentId !== undefined
      ? { value: (saidOf() ?? [{ role: 'assistant', text: words[e.agentId] ?? '', toolUses: [] }]) as never }
      : { value: [{ role: 'user', text: '', toolUses: [], toolResults: results }] as never },
  )

  return async ($: Tested, input: Record<string, unknown>, agentId?: string) => {
    const answer = (await $.tool.call({ tool: 'Bash', ...input } as never)) as { result: Record<string, unknown> }

    await $.classic.PostToolUse({
      hook_event_name: 'PostToolUse',
      session_id: 's',
      transcript_path: '/t',
      cwd: '/',
      tool_name: 'Bash',
      tool_input: input,
      tool_response: answer.result,
      tool_use_id: `tu-${String(answer.result.backgroundTaskId)}`,
      ...(agentId ? { agent_id: agentId } : {}),
    } as never)
  }
}

const MINUTE = 60 * 1000
const START = new Date(2026, 10, 22, 14, 30).getTime()

const facts = (over: Partial<Facts> = {}): Facts => ({
  watched: {
    kind: 'command',
    id: 'b1',
    label: 'Build the app',
    command: 'npm run build',
    startedAt: START,
    outputPath: '/tmp/b1.output',
    alertedAt: 0,
  },
  elapsedMs: 14 * MINUTE,
  usualMs: 3 * MINUTE,
  silentMs: 11 * MINUTE,
  last: 'compiling…',
  ...over,
})


// The small model as the mod asks it about language, apart from the watcher's
// looks: a language named by the letters of the messages, and a translation
// that marks each text with its code. Null for a look.
const marked = (code: string, text: string): string => `[${code}] ${text}`

const speech = (e: { system?: unknown; prompt?: unknown }): { value: never } | null => {
  const system = String(e.system ?? '')
  const prompt = String(e.prompt ?? '')
  const answer = (text: string) => ({ value: { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } as never })

  if (system === NAME_SYSTEM) {
    const cyrillic = prompt.match(/\p{Script=Cyrillic}/gu)?.length ?? 0
    const latin = prompt.match(/\p{Script=Latin}/gu)?.length ?? 0

    return answer(JSON.stringify(cyrillic * 4 < latin ? { code: 'en', name: 'English' } : /[іїєґ]/i.test(prompt) ? { code: 'uk', name: 'Ukrainian' } : { code: 'ru', name: 'Russian' }))
  }

  const into = /^You translate the texts a plugin for Claude Code shows into (.+?)\./.exec(system)?.[1]

  if (into) {
    const code = /^(ru|russian|русский)$/i.test(into) ? 'ru' : /^(uk|ukrainian)$/i.test(into) ? 'uk' : into.toLowerCase()

    return answer(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(prompt) as Record<string, string>).map(([key, text]) => [key, marked(code, text)]))))
  }

  return null
}

// The words a language gets from that translation.
const wordsIn = (code: string) => wordsOf(Object.fromEntries(Object.entries(ENGLISH).map(([key, text]) => [key, marked(code, text)])))

test('the options are read with their defaults and floors', async () => {
  expect(readSettings({})).toEqual({
    intervalMs: 5 * MINUTE,
    stallMs: 10 * MINUTE,
    waitMs: 60 * MINUTE,
    model: 'haiku',
    language: 'auto',
    wake: true,
  })
  expect(readSettings({ intervalMinutes: 0.2, stallMinutes: -3, model: ' ', language: 'Russian', wake: false })).toEqual({
    intervalMs: MINUTE,
    stallMs: 10 * MINUTE,
    waitMs: 60 * MINUTE,
    model: 'haiku',
    language: 'Russian',
    wake: false,
  })
})

test('what the engine says of a background command is read', async () => {
  expect(isTimer('sleep 290')).toBe(true)
  expect(isTimer(' sleep 5m ')).toBe(true)
  expect(isTimer('sleep 5 && npm test')).toBe(false)
  expect(outputPathIn('Command running in background with ID: b1. Output is being written to: /tmp/x/b1.output. You will')).toBe(
    '/tmp/x/b1.output',
  )
  expect(outputPathIn('nothing here')).toBe(null)
  expect(notices('<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>')[0]).toEqual({
    id: 'b1',
    status: 'completed',
    exitCode: null,
  })
  expect(notices('<task-id> a9 </task-id>')[0]).toEqual({ id: 'a9', status: 'finished', exitCode: null })
  // The exit code where the notice gives one.
  expect(notices('<task-id>b2</task-id>\n<status>failed</status>\n<summary>Background command "x" failed (exit code 1)</summary>')[0]).toEqual({
    id: 'b2',
    status: 'failed',
    exitCode: 1,
  })
  expect(outcomeOf('completed', 0)).toEqual({ ok: true, stopped: false, detail: '' })
  expect(outcomeOf('completed', 2)).toEqual({ ok: false, stopped: false, detail: 'exit 2' })
  expect(outcomeOf('failed', null)).toEqual({ ok: false, stopped: false, detail: 'failed' })
  expect(outcomeOf('stopped', null)).toEqual({ ok: false, stopped: true, detail: '' })
  expect(notices('hello')).toEqual([])
})

test('earlier runs of a command give its usual time', async () => {
  expect(signature('  npm   run build --port 8080 ')).toBe('npm run build --port #')

  let runs = {}

  for (const ms of [100, 300, 200]) {
    runs = withRun(runs, 'npm test 1', ms)
  }

  // The numbers in a command do not make it another command.
  // A command never run before: the similar ones, said to be only similar.
  expect(usual(runs, 'npm test 22')).toEqual({ ms: 200, isExact: false })
  expect(usual(runs, 'npm run build')).toBe(null)
  // The very command, run before: its own runs, not the similar ones.
  runs = withRun(runs, 'npm test 22', 900)
  expect(usual(runs, 'npm test 22')).toEqual({ ms: 900, isExact: true })
  expect(usual(runs, 'npm test 1')).toEqual({ ms: 200, isExact: true })
  expect(usual(runs, 'npm test 7')).toEqual({ ms: 300, isExact: false })

  for (const ms of [1, 2, 3, 4, 5, 6]) {
    runs = withRun(runs, 'make', ms)
  }

  // Only the last five runs are kept.
  expect(usual(runs, 'make')).toEqual({ ms: 4, isExact: true })
})

test('the watcher is told which language to write in', async () => {
  expect(systemPrompt('German')).toContain('"language": first, always German.')
  // The answer names the language before it writes in it.
  expect(systemPrompt('English')).toContain('{"language": string, "statuses"')
})

test('servers and watchers are told from work that should end', async () => {
  for (const command of [
    'npx vite --host 127.0.0.1 --port 5199 --strictPort',
    'npm run dev',
    'pnpm dev',
    'next dev -p 3000',
    'python3 -m http.server 8000',
    'uvicorn app:app --reload',
    'tsc --watch',
    'tail -f /var/log/syslog',
    'docker compose up',
  ]) {
    expect([command, looksLikeService(command)]).toEqual([command, true])
  }

  for (const command of ['npm run build', 'npm test', 'cargo build --release', 'docker compose up -d', 'pytest -x']) {
    expect([command, looksLikeService(command)]).toEqual([command, false])
  }

  // A quiet service gives the watcher nothing new; a task always does.
  const server = facts({ watched: { ...facts().watched, command: 'npx vite', outputAt: START + 3 * MINUTE }, silentMs: 11 * MINUTE })
  expect(needsWatcher(server, START + 14 * MINUTE)).toBe(false)
  expect(needsWatcher({ ...server, silentMs: 0 }, START + 14 * MINUTE)).toBe(true)
  expect(needsWatcher(facts(), START + 14 * MINUTE)).toBe(true)
})

test('spans read as a person says them', async () => {
  expect(formatSpan(42 * 1000)).toBe('42s')
  expect(formatSpan(192 * 1000)).toBe('3m 12s')
  expect(formatSpan(134 * MINUTE)).toBe('2h 14m')
})

test("the watcher's answer is read leniently", async () => {
  // Each work's own line by its Id.
  expect(parseReport('{"statuses": {"b1": "3 of 8 suites passed", "b2": 4}, "verdict": "ok"}')?.statuses).toEqual({ b1: '3 of 8 suites passed' })
  expect(parseReport('{"statuses": {"b1": "Compiling, 60% done"}, "verdict": "ok", "reason": ""}')).toEqual({
    statuses: { b1: 'Compiling, 60% done' },
    verdict: 'ok',
    isStall: false,
    reason: '',
    subject: '',
    services: [],
    titles: {},
  })
  expect(parseReport('{"statuses": {"b1": "Dev server up"}, "verdict": "ok", "reason": "", "subject": "", "services": ["b1", 7]}')?.services).toEqual(['b1'])
  expect(
    parseReport('Here you go:\n```json\n{"statuses": {"b1": "Retrying\\nthe upload"}, "verdict": "suspect", "reason": "same error 5 times", "subject": "b1"}\n```'),
  ).toEqual({ statuses: { b1: 'Retrying the upload' }, verdict: 'suspect', isStall: false, reason: 'same error 5 times', subject: 'b1', services: [], titles: {} })
  expect(
    parseReport('{"statuses": {"b1": "Сборка"}, "verdict": "ok", "reason": "", "subject": "", "services": [], "titles": {"b1": "Сборка релиза", "b2": 5, "b3": " "}}')
      ?.titles,
  ).toEqual({ b1: 'Сборка релиза' })
  // An unknown verdict is no alarm; no status is no report, the older
  // one-line shape included.
  expect(parseReport('{"statuses": {"b1": "Working"}, "verdict": "maybe"}')?.verdict).toBe('ok')
  expect(parseReport('{"status": "Working", "verdict": "ok"}')).toBe(null)
  expect(parseReport('{"verdict": "ok"}')).toBe(null)
  expect(parseReport('no json at all')).toBe(null)
  expect(parseReport('{broken')).toBe(null)
})

test('the facts, the stall rule and the wake-up text', async () => {
  const text = describe(facts())

  expect(text.includes('Command: Build the app')).toBe(true)
  expect(text.includes('Running for: 14m 0s')).toBe(true)
  expect(text.includes('Usual duration of earlier runs: 3m 0s')).toBe(true)
  expect(text.includes('Output last changed: 11m 0s ago')).toBe(true)
  expect(describe(facts({ usualMs: null, silentMs: null, last: '' })).includes('unknown, first run on record')).toBe(true)

  expect(isStalled(facts(), 10 * MINUTE)).toBe(true)
  // Silent, but not yet running that long itself; or with no output to judge by.
  expect(isStalled(facts({ elapsedMs: 4 * MINUTE }), 10 * MINUTE)).toBe(false)
  expect(isStalled(facts({ silentMs: null }), 10 * MINUTE)).toBe(false)

  const { watched } = facts()

  // Once for one state of the work: again only after its output moved.
  expect(mayAlert(watched, START)).toBe(true)
  expect(mayAlert({ ...watched, alertedAt: START }, START - MINUTE)).toBe(false)
  expect(mayAlert({ ...watched, alertedAt: START }, null)).toBe(false)
  expect(mayAlert({ ...watched, alertedAt: START }, START + MINUTE)).toBe(true)
  // Said to be fine: quiet until the output moves after that.
  expect(mayAlert({ ...watched, ackedAt: START }, START - MINUTE)).toBe(false)
  expect(mayAlert({ ...watched, ackedAt: START }, START + MINUTE)).toBe(true)

  // A service may be silent: no stall.
  expect(isStalled(facts({ watched: { ...watched, command: 'npx vite --port 5199' } }), 10 * MINUTE)).toBe(false)
  expect(isStalled(facts({ watched: { ...watched, service: true } }), 10 * MINUTE)).toBe(false)

  // Three short lines: what, the facts, what to do; how to answer is in the tool.
  expect(wakeText(facts(), 'silent 11m')).toBe(
    [
      '⚠ task-watch · b1 · Build the app',
      'silent 11m · running 14m of usual ~3m',
      '→ check it: wait, fix or stop · fine? mcp__task-watch__acknowledge with id: "b1" (service: true if it should keep running)',
    ].join('\n'),
  )
  expect(wakeText(facts({ usualMs: null }), 'same error 5 times').split('\n')[1]).toBe('same error 5 times · running 14m')
  expect(ownWords(wakeText(facts(), 'silent 11m'))).toBe('')

  // Against the usual time: the share, and the time left or over.
  expect(progressOf(11 * MINUTE, 27 * MINUTE)).toEqual({ percent: 41, over: false, text: '11m / ~27m · ⏳\uFE0E16m' })
  expect(progressOf(30 * MINUTE, 27 * MINUTE)).toEqual({ percent: 99, over: true, text: '30m / ~27m · +3m' })
  expect(progressOf(5 * MINUTE, null)).toBe(null)
  expect(barRuns(41).map(run => run.text).join('')).toBe('███41%░░░░')
  expect(barRuns(80).map(run => run.text).join('')).toBe('███80%██░░')
  expect(barRuns(10).map(run => run.text).join('')).toBe('█░░10%░░░░')

  // The tooltip puts the row's figures in words.
  const work = { ...facts().watched, startedAt: START, usualMs: 27 * MINUTE, status: '3 of 8 suites passed' }
  expect(explain(work, START + 11 * MINUTE)).toEqual([
    'Running for 11m',
    'Earlier runs took ~27m: 41% of it by now, about 16m left',
    'Now: 3 of 8 suites passed',
  ])
  expect(explain({ ...work, warn: '⏸ 11m 0s' }, START + 30 * MINUTE).slice(0, 3)).toEqual([
    'Running for 30m',
    'Earlier runs took ~27m: this one is 3m longer',
    'Looks wrong: no new output for 11m 0s',
  ])
  expect(explain({ ...work, usualMs: null, status: '' }, START + 4 * MINUTE)).toEqual(['Running for 4m', 'No earlier run on record to compare with'])
  expect(explain({ ...work, command: 'npx vite', status: '' }, START + 80 * MINUTE)).toEqual(['Service, meant to keep running: up for 1h 20m'])
  expect(endedRowOf({ id: 'x', name: 'e2e', ranMs: 26 * MINUTE, ok: false, stopped: false, detail: 'exit 1', at: START }).tip).toBe('e2e\n• Failed (exit 1), it ran for 26m')
})

test('a background command is followed from its start to its end', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const woken: string[] = []
  const asked: { model: string; prompt: string; system: string }[] = []
  let reply = '{"statuses": {"b1": "Compiling, 60% done"}, "verdict": "ok", "reason": ""}'
  let outputChangedAt = START

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  let runs = 0
  // Each run is a task of its own, as the engine numbers them.
  const bash = backgroundBash(on, command => (command === 'sleep 290' ? 't1' : `b${++runs}`))
  on('fs.stat', () => ({ value: { kind: 'file', size: 20, mtimeMs: outputChangedAt, isLink: false } }))
  on('fs.read', () => ({ value: 'webpack: 60% building' }))
  on('model.complete', (_, e) => {
    const own = speech(e)

    if (own) {
      return own
    }

    asked.push({ model: e.model, prompt: String(e.prompt), system: String(e.system) })

    return {
      value: {
        isAnswered: true,
        text: reply,
        usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    }
  })
  on('prompt.submit', (_, e) => {
    if (e.origin.kind === 'plugin') {
      woken.push(e.text)
    }

    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const shown = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.find({ type: 'Text', text: /./ }))?.text
    await ui.unmount()

    return text
  }

  // Nothing to watch: no row. A pacing timer of the session's is not work.
  expect(await shown()).toBe(undefined)
  await bash($, { command: 'sleep 290', run_in_background: true })
  expect(await shown()).toBe(undefined)

  await $.prompt.submit({ text: 'собери приложение', origin: { kind: 'composer' }, wait: false })
  await bash($, { command: 'npm run build', description: 'Build the app', run_in_background: true })
  expect(await shown()).toBe('◎ ▸ Build the app · 0s')

  // Twenty seconds on, the first look: the watcher's words take the name's place.
  reply = '{"statuses": {"b1": "Starting the build"}, "verdict": "ok", "reason": ""}'
  await clock.advance(20 * 1000)
  expect(await shown()).toBe('◎ ▸ Build the app · 20s · Starting the build')
  expect(asked.length).toBe(1)

  // Five minutes from the start: the next line, under the clock's time.
  reply = '{"statuses": {"b1": "Compiling, 60% done"}, "verdict": "ok", "reason": ""}'
  outputChangedAt = START + 4 * MINUTE
  await clock.advance(5 * MINUTE - 20 * 1000)
  expect(await shown()).toBe('◎ ▸ Build the app · 5m · Compiling, 60% done')
  expect(asked.length).toBe(2)
  expect(asked[0]!.model).toBe('haiku')
  expect(asked[0]!.prompt.includes('Command: Build the app')).toBe(true)
  expect(asked[1]!.prompt.includes('webpack: 60% building')).toBe(true)
  expect(asked[1]!.system.includes('always Russian.')).toBe(true)
  expect(woken.length).toBe(0)

  // The watcher finds it suspicious: a warning, and the main model is woken once.
  reply = '{"statuses": {"b1": "Upload keeps failing"}, "verdict": "suspect", "reason": "same error five times"}'
  outputChangedAt = START + 9 * MINUTE
  await clock.advance(5 * MINUTE)
  expect(await shown()).toBe('◎ ⚠ Build the app · 10m · Upload keeps failing — same error five times')
  expect(woken.length).toBe(1)
  expect(woken[0]!.startsWith('⚠ task-watch · b1 · Build the app\nsame error five times · running 10m')).toBe(true)

  // Still wrong at the next look: the line says so, the model is not woken again yet.
  await clock.advance(5 * MINUTE)
  expect(woken.length).toBe(1)

  // The engine reports the end: the line says how long it took, then goes.
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect(await shown()).toBe('◎ ✓ Build the app · 15m')
  await clock.advance(2 * MINUTE)
  expect(await shown()).toBe(undefined)

  // A second run has the first one's 15 minutes to go by: a bar, the usual
  // time and the time left.
  await bash($, { command: 'npm run build', description: 'Build the app', run_in_background: true })
  reply = '{"statuses": {"b2": "Compiling"}, "verdict": "ok", "reason": ""}'
  outputChangedAt = await clock.now()
  await clock.advance(5 * MINUTE)
  outputChangedAt = await clock.now()
  expect(await shown()).toBe('◎ ▸ ███33%░░░░ Build the app · 5m / ~15m · ⏳\uFE0E10m · Compiling')

  // In a desktop the mod's eye comes first; the mark and the bar are a picture whose tooltip shows the
  // command and the end of its output.
  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const picture = String((await desktop.findAll({ type: 'Svg' }))[1]?.props.source)
  // The tooltip says what the figures mean, then the command and its output.
  const ru = wordsIn('ru')
  const said = /<title>(.*?)<\/title>/.exec(picture)?.[1]
  expect(said?.split(' ').map(line => line.replace(/[\u2007\u2800]+$/, '').replaceAll('\u202F', '').replaceAll('\u2011', '-').replaceAll('\u2215', '/').replaceAll('\u00A0', ' '))).toEqual([
    'Build the app',
    `• ${ru.running('5m')}`,
    `• ${ru.left('15m', 33, '10m')}`,
    `• ${ru.now('Compiling')}`,
    '• $ npm run build',
    `• ${ru.output}`,
    'webpack: 60% building',
  ])
  expect(picture.includes('>33%</text>')).toBe(true)
  expect((await desktop.find({ type: 'Text', text: /Build the app/ }))?.text).toBe('Build the app · 5m / ~15m · ⏳\uFE0E10m · Compiling')
  await desktop.unmount()

  // It fails: the mark and the exit code say so.
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>b2</task-id>\n<status>failed</status>\n<summary>Background command "Build the app" failed (exit code 2)</summary>\n</task-notification>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect(await shown()).toBe('◎ ✗ Build the app · 5m · exit 2')
})

test('output that stopped changing wakes the main model whatever the watcher says', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const woken: string[] = []

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  const bash = backgroundBash(on, () => 'b2')
  // Written once at the start, never again.
  on('fs.stat', () => ({ value: { kind: 'file', size: 5, mtimeMs: START, isLink: false } }))
  on('fs.read', () => ({ value: 'start' }))
  on('model.complete', (_, e) => speech(e) ?? ({
    value: {
      isAnswered: true,
      text: '{"statuses": {"b2": "Waiting for the server"}, "verdict": "ok", "reason": ""}',
      usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  }))
  on('prompt.submit', (_, e) => {
    woken.push(e.text)

    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'deploy.sh', run_in_background: true })

  await clock.advance(5 * MINUTE)
  expect(woken.length).toBe(0)

  await clock.advance(5 * MINUTE)
  expect(woken.length).toBe(1)
  expect(woken[0]!.includes('silent 10m · running 10m')).toBe(true)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /./ }))?.text).toBe('◎ ⚠ deploy.sh · 10m · Waiting for the server — ⏸ 10m')
  await ui.unmount()
})

// The engine beneath the mod for a background command: its output's time and
// text, the watcher's answers, and what the main model is told.
const world = (on: On, command: string) => {
  const state = {
    outputChangedAt: START,
    output: 'VITE v6 ready in 300 ms\nLocal: http://127.0.0.1:5199/',
    reply: '{"statuses": {"b9": "Dev server ready on 5199"}, "verdict": "ok", "reason": "", "subject": "", "services": ["b9"]}',
    asked: 0,
    woken: [] as string[],
    tools: [] as string[],
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('tool.register', (_, e) => {
    state.tools.push(e.name)

    return { value: { tool: `mcp__task-watch__${e.name}` } }
  })
  const bash = backgroundBash(on, () => 'b9')
  on('fs.stat', () => ({ value: { kind: 'file', size: 60, mtimeMs: state.outputChangedAt, isLink: false } }))
  on('fs.read', () => ({ value: state.output }))
  on('model.complete', (_, e) => {
    const own = speech(e)

    if (own) {
      return own
    }

    state.asked += 1

    return {
      value: {
        isAnswered: true,
        text: state.reply,
        usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    }
  })
  on('prompt.submit', (_, e) => {
    state.woken.push(e.text)

    return { text: e.text }
  })

  return { state, command, bash }
}

test('a dev server that sits quiet for an hour is not raised, and costs one look', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = world(on, 'npx vite --host 127.0.0.1 --port 5199 --strictPort')

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(state.tools).toEqual(['acknowledge'])
  await bash($, { command: 'npx vite --host 127.0.0.1 --port 5199 --strictPort', description: 'Vite dev server', run_in_background: true })

  // The first look asks the watcher; after that the output never moves.
  await clock.advance(20 * 1000)
  expect(state.asked).toBe(1)
  await clock.advance(80 * MINUTE)

  expect(state.asked).toBe(1)
  expect(state.woken.length).toBe(0)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Vite/ }))?.text).toBe('◎ ◆ Vite dev server · 1h 20m · Dev server ready on 5199')
  await ui.unmount()

  // Its output moves: the watcher reads it again.
  state.outputChangedAt = START + 81 * MINUTE
  await clock.advance(5 * MINUTE)
  expect(state.asked).toBe(2)
})

test('a task raised once is not raised again until it changes, and the model can call it fine', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = world(on, 'deploy.sh')

  state.output = 'uploading…'
  state.reply = '{"statuses": {"b9": "Uploading the release"}, "verdict": "ok", "reason": "", "subject": "", "services": []}'

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'deploy.sh', description: 'Deploy', run_in_background: true })

  // Silent past the stall time: one wake-up, naming the tool to answer with.
  await clock.advance(10 * MINUTE)
  expect(state.woken.length).toBe(1)
  expect(state.woken[0]!.includes('mcp__task-watch__acknowledge with id: "b9"')).toBe(true)

  // Still silent an hour on: no more wake-ups.
  await clock.advance(60 * MINUTE)
  expect(state.woken.length).toBe(1)

  // The model says it is fine: the line calms down.
  const ack = await $.tool.call({ tool: 'mcp__task-watch__acknowledge', id: 'b9', service: false })
  expect(JSON.stringify(ack).includes('will not raise \\"Deploy\\" again')).toBe(true)

  const calm = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await calm.find({ type: 'Text', text: /Deploy|Uploading/ }))?.text?.startsWith('◎ ▸')).toBe(true)
  await calm.unmount()

  await clock.advance(30 * MINUTE)
  expect(state.woken.length).toBe(1)

  // New output with an error after that: raised again.
  state.output = 'uploading…\nERROR: 503 from the registry'
  state.reply = '{"statuses": {"b9": "Upload failing"}, "verdict": "suspect", "reason": "the registry answers 503", "subject": "b9", "services": []}'
  state.outputChangedAt = await clock.now()
  await clock.advance(5 * MINUTE)
  expect(state.woken.length).toBe(2)
  expect(state.woken[1]!.includes('the registry answers 503 · running')).toBe(true)
})

test('the row names work by the watcher\'s title, in the person\'s language', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = world(on, 'npx vite --port 5199')

  state.reply =
    '{"statuses": {"b9": "Сервер Vite запущен на 5199"}, "verdict": "ok", "reason": "", "subject": "", "services": ["b9"], "titles": {"b9": "Сервер Vite"}}'

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'npx vite --port 5199', description: 'Start the Vite dev server', run_in_background: true })

  const shown = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.find({ type: 'Text', text: /./ }))?.text
    await ui.unmount()

    return text
  }

  // Until the first look: the name the session gave.
  expect(await shown()).toBe('◎ ◆ Start the Vite dev server · 0s')
  await clock.advance(20 * 1000)
  expect(await shown()).toBe('◎ ◆ Сервер Vite · 20s · Сервер Vite запущен на 5199')
  // A quiet service after that: the watcher's title and its last line.
  await clock.advance(30 * MINUTE)
  expect(await shown()).toBe('◎ ◆ Сервер Vite · 30m · Сервер Vite запущен на 5199')
})

test('an agent that ended with background work of its own is not followed again', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  let status = 'running'
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [{ id: 'a1', type: 'general-purpose', description: 'UX: event screen hub', status }] as never }))
  on('fs.stat', () => ({ value: null as never }))
  on('model.complete', (_, e) => speech(e) ?? ({
    value: { isAnswered: true, text: '{"statuses": {"b9": ""}, "verdict": "ok", "reason": ""}', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const shown = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.find({ type: 'Text', text: /./ }))?.text
    await ui.unmount()

    return text
  }

  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm1', reason: 'answer' })
  expect(await shown()).toMatch(/^◎ ▸ UX: event screen hub/)

  // It hands its report back while a monitor of its own still runs: the engine
  // says completed, and lists it as waiting from then on.
  await clock.advance(30 * MINUTE)
  status = 'waiting'
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent "UX: event screen hub" is waiting on its own background work</summary>\n</task-notification>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect(await shown()).toMatch(/^◎ ✓ UX: event screen hub · 30m/)

  // The main loop's next turns keep it ended, and its row goes after a minute.
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm2', reason: 'answer' })
  await clock.advance(5 * MINUTE)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm3', reason: 'answer' })
  expect(await shown()).toBe(undefined)

  // A message wakes it: a turn of its own makes it work again.
  status = 'running'
  await $.turn.start({ text: 'go on', turnId: 'x1', agentId: 'a1' } as never)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm4', reason: 'answer' })
  expect(await shown()).toMatch(/^◎ ▸ UX: event screen hub · 0s/)
})

test('acknowledge takes the id under a guessed name, and says what it follows', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [{ id: 'a2', type: 'general-purpose', description: 'Build docs', status: 'running' }] as never }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm1', reason: 'answer' })

  const byName = await $.tool.call({ tool: 'mcp__task-watch__acknowledge', task_id: 'a2' } as never)
  expect(String((byName as { result: unknown }).result)).toBe('task-watch will not raise "Build docs" again until its output shows something new.')

  const unknown = await $.tool.call({ tool: 'mcp__task-watch__acknowledge', id: 'zz' } as never)
  expect(String((unknown as { result: unknown }).result)).toBe('task-watch follows no work with id "zz" now. It follows: "a2" (Build docs).')
})


// A world of several pieces of work: output files by path, agents and their
// last words, the watcher's reply, and what the mod asked and woke.
const many = (on: On, ids: Record<string, string>) => {
  const state = {
    files: {} as Record<string, { at: number; text: string }>,
    reply: '{"statuses": {}, "verdict": "ok", "reason": ""}',
    failModel: false,
    whileAsked: undefined as (() => Promise<void>) | undefined,
    calls: [] as { prompt: string; maxTokens?: number; timeoutMs?: number; system: string }[],
    stats: [] as string[],
    woken: [] as string[],
    agents: [] as { id: string; type: string; description: string; status: string; kind: string; tokenCount?: number; parentId?: string; spawnedBy?: string }[],
    words: {} as Record<string, string>,
    said: undefined as object[] | undefined,
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__task-watch__${e.name}` } }))
  on('agent.list', () => ({ value: state.agents as never }))
  const bash = backgroundBash(on, command => ids[command] ?? 'bx', state.words, () => state.said)
  on('classic.PostToolUseFailure', () => ({}))
  on('fs.stat', (_, e) => {
    state.stats.push(e.path)
    const file = state.files[e.path]

    if (!file) {
      throw new Error('ENOENT')
    }

    return { value: { kind: 'file', size: file.text.length, mtimeMs: file.at, isLink: false } }
  })
  on('fs.read', (_, e) => {
    const { path, offset = 0, length } = e as { path: string; offset?: number; length?: number }

    return { value: (state.files[path]?.text ?? '').slice(offset, length === undefined ? undefined : offset + length) }
  })
  on('model.complete', async (_, e) => {
    const own = speech(e)

    if (own) {
      return own
    }

    await state.whileAsked?.()
    state.calls.push({ prompt: String(e.prompt), maxTokens: e.maxTokens, timeoutMs: e.timeoutMs, system: String(e.system) })

    return state.failModel
      ? { value: { isAnswered: false, reason: 'api-error', status: 529 } as never }
      : { value: { isAnswered: true, text: state.reply, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }
  })
  on('prompt.submit', (_, e) => {
    if (e.origin.kind === 'plugin') {
      state.woken.push(e.text)
    }

    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  return { state, bash }
}

// Each row's text, top to bottom, as the terminal draws it.
const rowsShown = async ($: Engine, props: Record<string, unknown> = {}) => {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface: 'terminal' })
  // A row is the Text that starts with its mark and goes on with the time.
  const rows = (await ui.findAll({ type: 'Text' })).map(t => t.text).filter(t => /^◎ [▸⚠◆✓✗■] /.test(t) && t.includes(' · '))

  await ui.unmount()

  return rows
}

const ended = async ($: Engine) =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: `m${Math.random()}`, reason: 'answer' })

test('a silent task does not hide what the watcher finds wrong in another', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'deploy.sh': 'd1', 'npm test': 't1' })

  state.files['/tmp/x/d1.output'] = { at: START, text: 'deploying' }
  state.files['/tmp/x/t1.output'] = { at: START, text: 'running tests' }
  state.reply = '{"statuses": {"d1": "Deploying", "t1": "Running tests"}, "verdict": "ok", "reason": ""}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'deploy.sh', description: 'Deploy', run_in_background: true })
  await bash($, { command: 'npm test', description: 'Tests', run_in_background: true })

  // The deploy goes quiet for the stall time: it is raised once.
  state.files['/tmp/x/t1.output']!.at = START + 9 * MINUTE
  await clock.advance(10 * MINUTE + 1000)
  expect(state.woken).toHaveLength(1)
  expect(state.woken[0]).toContain('d1')

  // Then the tests fail while the deploy is still quiet: that is raised too.
  state.files['/tmp/x/t1.output']!.at = START + 14 * MINUTE
  state.reply = '{"statuses": {"d1": "Deploying", "t1": "Two suites fail"}, "verdict": "suspect", "reason": "two suites fail", "subject": "t1"}'
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(2)
  expect(state.woken[1]).toContain('t1')
  expect(state.woken[1]).toContain('two suites fail')

  const rows = await rowsShown($)

  expect(rows.find(r => r.includes('Deploy'))).toMatch(/^◎ ⚠ .* — ⏸ 15m$/)
  expect(rows.find(r => r.includes('Tests'))).toMatch(/— two suites fail$/)

  // Each row starts with the mod's eye, darker under a light color scheme.
  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const eyes = (await desktop.findAll({ type: 'Svg' })).map(svg => String(svg.props.source).includes('<title>task-watch: ') && svg.props.isInteractive === true)
  expect(eyes).toEqual([true, false, true, false])
  expect(String((await desktop.find({ type: 'Svg' }))?.props.source)).toContain('prefers-color-scheme: light){.eye{stroke:#6b7280}')
  await desktop.unmount()
})

test('a suspect verdict that names no work warns of none when several run', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'a.sh': 'c1', 'b.sh': 'c2' })

  state.files['/tmp/x/c1.output'] = { at: START, text: 'a' }
  state.files['/tmp/x/c2.output'] = { at: START, text: 'b' }
  state.reply = '{"statuses": {"c1": "A", "c2": "B"}, "verdict": "suspect", "reason": "odd", "subject": "zz"}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await bash($, { command: 'b.sh', run_in_background: true })
  await clock.advance(21 * 1000)

  expect(state.woken).toHaveLength(0)
  expect((await rowsShown($)).every(r => r.startsWith('◎ ▸'))).toBe(true)
  // The watcher may write more for more work, and is not waited for long.
  expect(state.calls[0]!.maxTokens).toBe(replyTokens(2))
  expect(state.calls[0]!.timeoutMs).toBe(60 * 1000)
})

test('a suspect verdict with no reason shows the mark, and a failed look keeps it', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'make': 'k1' })

  state.files['/tmp/x/k1.output'] = { at: START, text: 'make: building' }
  state.reply = '{"statuses": {"k1": "Building"}, "verdict": "suspect", "reason": "", "subject": "k1"}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'make', description: 'Build', run_in_background: true })
  await clock.advance(21 * 1000)
  expect(await rowsShown($)).toEqual(['◎ ⚠ Build · 21s · Building'])
  expect(state.woken[0]).toContain('the watcher found it suspicious')

  // The watcher fails to answer: what it said stands.
  state.failModel = true
  state.files['/tmp/x/k1.output']!.at = START + 4 * MINUTE
  await clock.advance(5 * MINUTE)
  expect((await rowsShown($))[0]).toMatch(/^◎ ⚠ Build/)

  // It answers again, all well: the warning goes.
  state.failModel = false
  state.reply = '{"statuses": {"k1": "Linking"}, "verdict": "ok", "reason": ""}'
  state.files['/tmp/x/k1.output']!.at = START + 9 * MINUTE
  await clock.advance(5 * MINUTE)
  expect((await rowsShown($))[0]).toMatch(/^◎ ▸ Build .* · Linking$/)
})

test('with wake off a warning is shown and nothing is submitted', { options: { wake: false } }, async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'deploy.sh': 'w1' })

  state.files['/tmp/x/w1.output'] = { at: START, text: 'x' }
  state.reply = '{"statuses": {"w1": "Stuck"}, "verdict": "suspect", "reason": "the same retry again", "subject": "w1"}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'deploy.sh', description: 'Deploy', run_in_background: true })
  await clock.advance(21 * 1000)
  expect((await rowsShown($))[0]).toMatch(/— the same retry again$/)
  expect(state.woken).toHaveLength(0)
})

test('commands are found by PostToolUse: output from the transcript, stops that ran, not a subagent\'s', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'upload.sh': 's1', 'job.sh': 's2', 'sub.sh': 's3' })

  state.files['/tmp/x/s1.output'] = { at: START, text: 'up' }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'upload.sh', description: 'Upload', run_in_background: true })
  await bash($, { command: 'job.sh', description: 'Job', run_in_background: true })
  // A subagent's own command is its business.
  await bash($, { command: 'sub.sh', description: 'Sub', run_in_background: true }, 'agent-1')
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['◎ ▸ Upload', '◎ ▸ Job'])

  // The output file is read from the call's result in the transcript.
  await clock.advance(21 * 1000)
  expect(state.stats).toContain('/tmp/x/s1.output')

  // A stop that ran ends the work as stopped; one that failed leaves it.
  const stop = (id: string) => ({ hook_event_name: 'PostToolUse', session_id: 's', transcript_path: '/t', cwd: '/', tool_name: 'TaskStop', tool_input: { shell_id: id }, tool_response: {}, tool_use_id: `stop-${id}` })

  await $.classic.PostToolUse(stop('s1') as never)
  await $.classic.PostToolUseFailure({ ...stop('s2'), hook_event_name: 'PostToolUseFailure', error: 'denied' } as never)

  const rows = await rowsShown($)

  expect(rows.find(r => r.includes('Upload'))).toMatch(/^◎ ■ /)
  expect(rows.find(r => r.includes('Job'))).toMatch(/^◎ ▸ /)
})

test('agents: an end before any look stays ended, nested and other mods\' agents are left out, failures are marked', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state } = many(on, {})

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // Its end comes first; the engine lists it as waiting from then on.
  state.agents = [{ id: 'q1', type: 'general-purpose', description: 'Quick one', status: 'waiting', kind: 'local_agent' }]
  await $.prompt.submit({ text: '<task-notification>\n<task-id>q1</task-id>\n<status>completed</status>\n</task-notification>', origin: { kind: 'task-notification' }, wait: false })
  await ended($)
  expect(await rowsShown($)).toEqual([])

  state.agents = [
    { id: 'n1', type: 'general-purpose', description: 'Nested', status: 'running', kind: 'local_agent', parentId: 'x' },
    { id: 'o1', type: 'general-purpose', description: 'Another mod\'s', status: 'running', kind: 'local_agent', spawnedBy: 'other-mod' },
    { id: 'f1', type: 'general-purpose', description: 'Fails', status: 'running', kind: 'local_agent' },
    { id: 'k1', type: 'general-purpose', description: 'Killed', status: 'running', kind: 'local_agent' },
  ]
  await ended($)
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['◎ ▸ Fails', '◎ ▸ Killed'])

  state.agents = state.agents.map(a => (a.id === 'f1' ? { ...a, status: 'failed' } : a.id === 'k1' ? { ...a, status: 'killed' } : a))
  await ended($)
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['◎ ✗ Fails', '◎ ■ Killed'])
})

test("an agent's new words lift the main model's word that it is fine", async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state } = many(on, {})

  state.agents = [{ id: 'g1', type: 'general-purpose', description: 'Refactor', status: 'running', kind: 'local_agent' }]
  state.words.g1 = 'step 1'
  state.reply = '{"statuses": {"g1": "Looping"}, "verdict": "suspect", "reason": "it repeats a step", "subject": "g1"}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await ended($)
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(1)

  await $.tool.call({ tool: 'mcp__task-watch__acknowledge', id: 'g1' } as never)
  // Same words: the word stands.
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(1)
  // New words and still wrong: raised again.
  state.words.g1 = 'step 1 again'
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(2)
})

test('the language sample: a slash command or a short word is no sample; the store is the fallback', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on, { samples: ['проверь сборку пожалуйста'] })

  const { state, bash } = many(on, { 'make': 'l1' })

  state.files['/tmp/x/l1.output'] = { at: START, text: 'x' }
  state.reply = '{"statuses": {"l1": "Сборка"}, "verdict": "ok", "reason": ""}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'make', run_in_background: true })
  await clock.advance(21 * 1000)
  // The watcher writes in the language the mod's words are in, named once for
  // all of them, and is given no messages to name it by again.
  expect(state.calls.at(-1)!.system).toContain('"language": first, always Russian.')
  expect(state.calls.at(-1)!.system).not.toContain('проверь')

  await $.prompt.submit({ text: 'yes', origin: { kind: 'composer' }, wait: false })
  await $.prompt.submit({ text: '/compact', origin: { kind: 'composer' }, command: { name: 'compact', args: '', text: '/compact' }, wait: false } as never)
  await clock.advance(5 * MINUTE)
  // A short word or a command is no sample that turns it.
  expect(state.calls.at(-1)!.system).toContain('always Russian.')
  await $.prompt.submit({ text: 'please build the release and run the tests', origin: { kind: 'bridge' }, wait: false })
  await clock.advance(5 * MINUTE)
  expect(state.calls.at(-1)!.system).toContain('always English.')

})

test('a command of several lines with no description is named on one', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const command = 'cd /tmp/work\nfor c in a b; do\n  make $c\ndone'
  const { bash } = many(on, { [command]: 'n1' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command, run_in_background: true })
  expect((await rowsShown($))[0]).toContain('cd /tmp/work for c in a b; do make $c done')
})

test('acknowledge: service work turns ◆, and no id is answered with what is followed', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { bash } = many(on, { 'run.sh': 'v1' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'run.sh', description: 'Runner', run_in_background: true })

  const none = await $.tool.call({ tool: 'mcp__task-watch__acknowledge' } as never)

  expect(String((none as { result: unknown }).result)).toBe('Give the id of the work, as the wake-up named it: { "id": "…" }. It follows: "v1" (Runner).')
  await $.tool.call({ tool: 'mcp__task-watch__acknowledge', id: 'v1', service: true } as never)
  expect((await rowsShown($))[0]).toMatch(/^◎ ◆ Runner/)
  // A survey above the prompt has the place: no rows.
  expect(await rowsShown($, { hasSurvey: true })).toEqual([])
})

test('notices: the exit code is the summary\'s last, and joined notices each end their work', () => {
  const one = (id: string, summary: string, status = 'completed') =>
    `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`

  expect(notices(one('b1', 'Background command "Check exit code 2 handling" completed (exit code 0)'))[0]).toEqual({ id: 'b1', status: 'completed', exitCode: 0 })
  expect(notices(one('b1', 'Background command "a" failed (exit code 1)') + '\n' + one('b2', 'Background command "b" completed (exit code 0)'))).toEqual([
    { id: 'b1', status: 'completed', exitCode: 1 },
    { id: 'b2', status: 'completed', exitCode: 0 },
  ])
  expect(notices('no notice here')).toEqual([])
  // A failure with no code: the row keeps to its mark, the tooltip has the word.
  const row = endedRowOf({ id: 'x', name: 'Job', ranMs: 5 * MINUTE, ok: false, stopped: false, detail: 'failed', at: START })

  expect(row.time).toBe('5m')
  expect(row.tip).toBe(`${row.name}\n• Failed (failed), it ran for 5m`)
  expect(outcomeOf('failed', null)).toEqual({ ok: false, stopped: false, detail: 'failed' })
})

test('agents\' changed words date their output; the record of runs keeps its bound', () => {
  expect(outputAt(facts({ silentMs: null, saidAt: START + MINUTE }), START + 2 * MINUTE)).toBe(START + MINUTE)
  expect(outputAt(facts({ silentMs: null }), START)).toBe(null)

  let runs = {}

  for (let i = 0; i < 300; i++) {
    runs = withRun(runs, `job-${'x'.repeat(i % 7)} ${i} --flag`, 1000)
  }

  expect(Object.keys(runs).length).toBeLessThan(401)
  // A warning with no reason draws the mark alone.
  expect(rowOf({ ...facts().watched, warn: '⚠' }, START).warn).toBe('')
})

test("an agent's tool calls and growing token count reach the watcher, words or not", async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const asked: string[] = []
  let tokens = 1000

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__task-watch__${e.name}` } }))
  on('agent.list', () => ({ value: [{ id: 'h1', type: 'general-purpose', description: 'Headers', status: 'running', kind: 'local_agent', tokenCount: tokens, tokenSamples: [tokens] }] as never }))
  on('session.messages', () => ({
    value: [
      { role: 'assistant', text: 'Starting on the header.', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'u1', tool: 'Edit', input: { file_path: 'src/Header.tsx' } }, { tool_use_id: 'u2', tool: 'Bash', input: { command: 'npm   run lint' } }] },
    ] as never,
  }))
  on('model.complete', (_, e) => {
    const own = speech(e)

    if (own) {
      return own
    }

    asked.push(String(e.prompt) + '\n#SYSTEM\n' + String(e.system))

    return { value: { isAnswered: true, text: '{"statuses": {"h1": "Editing the header"}, "verdict": "ok", "reason": ""}', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm1', reason: 'answer' })
  await clock.advance(5 * MINUTE)
  // The first look knows its actions, and no activity yet to compare with.
  expect(asked[0]).toContain('Its latest actions, newest last:\n- Edit src/Header.tsx\n- Bash npm run lint')
  expect(asked[0]).not.toContain('Last activity')
  expect(asked[0]).toContain('judge an agent by its actions and activity'.replace(/^j/, 'J'))

  // Its token count grows between looks: the watcher is told how recent.
  tokens = 5000
  await clock.advance(2 * MINUTE)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm2', reason: 'answer' })
  await clock.advance(3 * MINUTE)
  expect(asked.at(-1)).toContain('Last activity (its token count grew): 3m 0s ago')
})

test('the tooltip of the mark is in the language set, or that of the messages', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { bash } = many(on, { 'a.sh': 'c1' })
  const about = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    const alt = String((await ui.find({ type: 'Svg' }))?.props.alt)

    await ui.unmount()

    return alt
  }

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  expect(await about()).toBe(ENGLISH.about)
  await $.prompt.submit({ text: 'почини, пожалуйста, этот тест', wait: false, origin: { kind: 'composer' } } as never)
  await clock.advance(0)
  expect(await about()).toBe(wordsIn('ru').about)
})

test('the language set wins over that of the messages', { options: { language: 'German' } }, async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on, { samples: ['почини, пожалуйста, этот тест'] })

  const { bash } = many(on, { 'a.sh': 'c1' })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await clock.advance(0)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect(String((await ui.find({ type: 'Svg' }))?.props.alt)).toBe(wordsIn('german').about)
  await ui.unmount()
})

test('the tooltip of the mark is in the language kept from before, with no look taken yet', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on, { samples: ['почини, пожалуйста, этот тест'] })

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  state.files['/tmp/x/c1.output'] = { at: START, text: 'a' }
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })

  await clock.advance(0)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect(String((await ui.find({ type: 'Svg' }))?.props.alt)).toBe(wordsIn('ru').about)
  await ui.unmount()
})

// Programs that end, though their command line holds a word of those that do
// not: a server is not warned of when silent, and has no usual time.
test('a command that ends is no service for a word in its path or its options', () => {
  for (const command of ['claude plugin test task-watch', 'cd ~/task-watch && npm test', 'node serve.test.js', 'gh run watch 123', 'gh pr checks 5 --watch', 'npm install vite', 'npx vite build', 'storybook build', 'kubectl rollout status deploy/x --watch=true', 'docker compose -f a.yml up -d']) {
    expect([command, looksLikeService(command)]).toEqual([command, false])
  }

  for (const command of ['npm i && npm run dev', 'npm run test:watch', 'watch -n1 ls', 'cd a && watch ls', 'npx serve dist', 'npx serve', 'vitest --watch', 'cargo watch -x run', 'docker compose -f a.yml up', 'npx vite', 'php artisan serve']) {
    expect([command, looksLikeService(command)]).toEqual([command, true])
  }
})

test('an output reads as a terminal shows it', () => {
  expect(plain('\x1b[1;31merror\x1b[0m: no \x1b]8;;https://x\x07link\x1b]8;;\x07\x00\x07')).toBe('error: no link')
  expect(plain('a\r\nb\r\n')).toBe('a\nb\n')
  expect(plain('start\n10%\r55%\r100%\ndone')).toBe('start\n100%\ndone')
  expect(plain('10%\r55%\r')).toBe('55%')
  expect(plain('tab\there 🚀')).toBe('tab\there 🚀')
  expect(plain('🚀'.slice(0, 1))).toBe('')
  expect(tail('🚀🚀', 3)).toBe('…🚀')
  expect(labelOf(`${'x'.repeat(59)}🚀`)).toBe('x'.repeat(59))
})

test('the colors of an output, a command and a status do not take the row away', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const command = "printf '\x1b[31mred\x1b[0m'"
  const { state, bash } = many(on, { [command]: 'c1' })

  state.files['/tmp/x/c1.output'] = { at: START, text: '\x1b[32mok\x1b[0m one\n10%\r70%' }
  state.reply = '{"statuses": {"c1": "Now \\u001b[31mred"}, "verdict": "suspect", "reason": "odd \\u0007 bell", "subject": "c1", "titles": {"c1": "A \\u001b[1mtitle"}}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command, run_in_background: true })
  expect(await rowsShown($)).toHaveLength(1)
  await clock.advance(21 * 1000)
  expect(await rowsShown($)).toEqual(['◎ ⚠ A title · 21s · Now red — odd bell'])
  expect(state.calls[0]!.prompt).toContain('End of its output:\nok one\n70%')

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const picture = String((await ui.findAll({ type: 'Svg' }))[1]?.props.source)

  // Each line of the tooltip by itself, whatever the output holds.
  expect(/<title>(.*?)<\/title>/.exec(picture)?.[1]?.split(' ').map(line => line.replace(/[\u2007\u2800]+$/, '').replaceAll('\u202F', '').replaceAll('\u2011', '-').replaceAll('\u2215', '/').replaceAll('\u00A0', ' ')).slice(-4)).toEqual([
    "• $ printf 'red'",
    `• ${ENGLISH_WORDS.output}`,
    'ok one',
    '70%',
  ])
  await ui.unmount()
})

test('of a long output the end is read, whatever its size', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  state.files['/tmp/x/c1.output'] = { at: START, text: `${'line of a log\n'.repeat(200_000)}step 9 of 10` }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await clock.advance(21 * 1000)
  expect(state.calls[0]!.prompt).toMatch(/line of a log\nstep 9 of 10$/)
  expect(state.calls[0]!.prompt.length).toBeLessThan(3000)
})

test('work that ended while the watcher was asked wakes no one', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  state.files['/tmp/x/c1.output'] = { at: START, text: 'a' }
  state.reply = '{"statuses": {"c1": "A"}, "verdict": "suspect", "reason": "odd", "subject": "c1"}'
  state.whileAsked = async () => {
    await $.prompt.submit({ text: '<task-notification>\n<task-id>c1</task-id>\n<status>completed</status>\n</task-notification>', origin: { kind: 'task-notification' }, wait: false } as never)
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await clock.advance(21 * 1000)
  expect(state.calls).toHaveLength(1)
  expect(state.woken).toEqual([])
  expect((await rowsShown($))[0]).toMatch(/^◎ ✓ a\.sh/)
})

test('a service the watcher warned of keeps the warning while its output stands still', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'npx vite': 'v1' })

  state.files['/tmp/x/v1.output'] = { at: START, text: 'EADDRINUSE' }
  state.reply = '{"statuses": {"v1": "Down"}, "verdict": "suspect", "reason": "port in use", "subject": "v1"}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'npx vite', run_in_background: true })
  await clock.advance(21 * 1000)
  expect((await rowsShown($))[0]).toContain('port in use')
  await clock.advance(5 * MINUTE)
  // Not asked about it again, and it is as wrong as it was.
  expect(state.calls).toHaveLength(1)
  expect((await rowsShown($))[0]).toContain('port in use')
  // It moved, and the watcher finds it well.
  state.files['/tmp/x/v1.output'] = { at: START + 6 * MINUTE, text: 'ready' }
  state.reply = '{"statuses": {"v1": "Up"}, "verdict": "ok", "reason": ""}'
  await clock.advance(5 * MINUTE)
  expect((await rowsShown($))[0]).not.toContain('port in use')
})

test('the tooltips are whole in every language', () => {
  for (const words of [ENGLISH_WORDS, wordsIn('ru')]) {
    const work = { ...facts().watched, usualMs: 10 * MINUTE, status: 'S' }
    const said = [
      ...explain(work, START + 5 * MINUTE, words),
      ...explain(work, START + 12 * MINUTE, words),
      ...explain({ ...work, usualMs: null }, START + MINUTE, words),
      ...explain({ ...work, service: true, warn: '⚠' }, START + MINUTE, words),
      ...explain({ ...work, kind: 'agent', warn: '⏸ 11m' }, START + MINUTE, words),
    ].join('\n')

    expect(said).toContain('5m')
    expect(said).toContain('50%')
    expect(said).toContain('2m')
    expect(said).toContain('11m')
    expect(said).toContain('S')
    expect(said).not.toMatch(/undefined|null|\$\{/)

    const end = { id: 'a', name: 'n', ranMs: MINUTE, at: START }

    expect(endedRowOf({ ...end, ok: true, stopped: false, detail: '' }, words).tip).toContain(`\n• ${words.ended('1m')}`)
    expect(endedRowOf({ ...end, ok: false, stopped: true, detail: '' }, words).tip).toContain(`\n• ${words.stopped('1m')}`)
    expect(endedRowOf({ ...end, ok: false, stopped: false, detail: 'exit 2' }, words).tip).toContain('(exit 2)')
    expect(endedRowOf({ ...end, ok: false, stopped: false, detail: '' }, words).tip).not.toContain('(')
  }
})

test('a stop of a subagent is its own; a shell stopped under its old name ends its row', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { bash } = many(on, { 'a.sh': 'c1' })
  const stop = (input: object, more: object = {}, name = 'TaskStop') =>
    $.classic.PostToolUse({ hook_event_name: 'PostToolUse', session_id: 's', transcript_path: '/t', cwd: '/', tool_name: name, tool_input: input, tool_response: {}, tool_use_id: 'x', ...more } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await stop({ task_id: 'c1' }, { agent_id: 'sub' })
  await stop({ task_id: 'c1' }, {}, 'TaskOutput')
  await stop({})
  expect((await rowsShown($))[0]).toMatch(/^◎ ▸ a\.sh/)
  await clock.advance(5000)
  await stop({ shell_id: 'c1' })
  expect((await rowsShown($))[0]).toMatch(/^◎ ■ a\.sh/)
  // A minute after the end the row goes, though nothing else happens.
  await clock.advance(MINUTE - 1000)
  expect(await rowsShown($)).toHaveLength(1)
  await clock.advance(1000)
  expect(await rowsShown($)).toHaveLength(0)
})

test('a row moves on by itself, between the looks', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await clock.advance(21 * 1000)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const time = async () => (await ui.findAll({ type: 'Text' })).map(t => / · (\d+[smh]) · /.exec(`${t.text} · `)?.[1]).find(Boolean)

  expect(await time()).toBe('21s')
  await clock.advance(99 * 1000)
  expect(await time()).toBe('2m')
  expect(state.calls).toHaveLength(1)
  await ui.unmount()
})

test('an agent has its row soon after it is started, with no turn ended', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state } = many(on, {})

  on('agent.spawn', () => ({ model: 'haiku' }) as never)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.agent.spawn({ type: 'general-purpose', prompt: 'go', description: 'Refactor' } as never)
  state.agents = [{ id: 'g1', type: 'general-purpose', description: 'Refactor', status: 'running', kind: 'local_agent' }]
  await clock.advance(2000)
  expect((await rowsShown($))[0]).toMatch(/^◎ ▸ Refactor/)
})

test('only a command that ran well goes on the record of its time', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)

  const store = new Map<string, unknown>()

  on('store.get', (_, e) => ({ value: store.get(e.key) }) as never)
  on('store.set', (_, e) => (store.set(e.key, (e as { value: unknown }).value), { value: {} }) as never)

  const { state, bash } = many(on, { 'bad.sh': 'c1', 'good.sh': 'c2' })
  const notice = (id: string, code: number) =>
    $.prompt.submit({ text: `<task-notification>\n<task-id>${id}</task-id>\n<status>${code ? 'failed' : 'completed'}</status>\n<summary>Background command "x" ended (exit code ${code})</summary>\n</task-notification>`, origin: { kind: 'task-notification' }, wait: false } as never)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'bad.sh', run_in_background: true })
  await bash($, { command: 'good.sh', run_in_background: true })
  state.agents = [{ id: 'g1', type: 'general-purpose', description: 'Refactor', status: 'running', kind: 'local_agent' }]
  await ended($)
  await clock.advance(MINUTE)
  await notice('c1', 1)
  await notice('c2', 0)
  state.agents = []
  await ended($)
  expect(store.get('durations')).toEqual({ '=good.sh': [MINUTE], 'good.sh': [MINUTE] })
})

test('the record of times keeps all it has while it is not full', () => {
  let record = {}

  for (let i = 0; i < 150; i++) {
    record = withRun(record, `run ${String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))}`, MINUTE)
  }

  expect(Object.keys(record)).toHaveLength(300)
})

test('a service the main model named stays one after the next look', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  state.files['/tmp/x/c1.output'] = { at: START, text: 'up' }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await clock.advance(21 * 1000)
  await $.tool.run({ tool: 'mcp__task-watch__acknowledge', id: 'c1', service: true } as never)
  await clock.advance(30 * MINUTE)
  expect((await rowsShown($))[0]).toMatch(/^◎ ◆ a\.sh/)
  expect(state.woken).toEqual([])
})

test('a look asked for while another is under way runs after it, not beside it', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'a.sh': 'c1', 'b.sh': 'c2' })
  let now = 0
  let most = 0
  let release: (() => void) | undefined

  state.whileAsked = async () => {
    most = Math.max(most, ++now)

    if (!release) {
      await new Promise<void>(resolve => (release = resolve))
    }

    now--
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  await clock.advance(21 * 1000)
  await bash($, { command: 'b.sh', run_in_background: true })
  await clock.advance(21 * 1000)
  expect(most).toBe(1)
  expect(state.calls).toHaveLength(0)
  release!()
  await clock.advance(10)
  expect(state.calls).toHaveLength(2)
  expect(state.calls[0]!.prompt).not.toContain('Id: c2')
  expect(state.calls[1]!.prompt).toContain('Id: c2')
  expect(most).toBe(1)
})

test("an agent's last words are its own, not the ones it was told", async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state } = many(on, {})

  state.said = [{ role: 'assistant', text: 'Half is done', toolUses: [] }, { role: 'user', text: 'a tool said this', toolUses: [] }, { role: 'assistant', text: '  ', toolUses: [] }]
  state.agents = [{ id: 'g1', type: 'general-purpose', description: 'Refactor', status: 'running', kind: 'local_agent' }]
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await ended($)
  await clock.advance(5 * MINUTE)
  expect(state.calls[0]!.prompt).toMatch(/Its last words:\nHalf is done$/)
  // It has no command line, and no action is no heading of actions.
  expect(state.calls[0]!.prompt).not.toContain('Command line')
  expect(state.calls[0]!.prompt).not.toContain('latest actions')
})

test('what the watcher is told of a command', () => {
  expect(describe(facts())).toContain('Command line: npm run build')
  expect(describe(facts({ usualIsExact: false }))).toContain('3m 0s, of similar commands')
  expect(describe(facts({ usualIsExact: true }))).not.toContain('similar')
  expect([1, 2, 20].map(replyTokens)).toEqual([350, 500, 1500])
})

test('the bar: its percent in the middle, its fill never less than its round end', () => {
  const picture = (percent: number) => rowSvg({ tone: 'running', time: '', tip: '', text: '', progress: { percent, text: '' } } as never).source

  expect(picture(50)).toContain(' x="70" y="12" text-anchor="middle"')
  expect(picture(50)).toMatch(/<rect [^>]*x="22" y="2" width="48"/)
  expect(picture(2)).toMatch(/<rect [^>]*x="22" y="2" width="14"/)
  // One run for each look of the cells: as many as the row has Texts.
  expect(barRuns(0)).toHaveLength(3)
  expect(barRuns(100)).toHaveLength(3)
  expect(barRuns(50).map(run => run.text).join('')).toMatch(/^█+50%░+$/)
})

test('the language: kept by another session until the person writes here', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on, { samples: ['почини, пожалуйста', 'и ещё один тест'] })

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  state.files['/tmp/x/c1.output'] = { at: START, text: 'a' }
  const asked = async (text: string, origin: string) => {
    await $.prompt.submit({ text, origin: { kind: origin }, wait: false } as never)
    await clock.advance(5 * MINUTE)

    return /"language": first, always (\w+)\./.exec(state.calls.at(-1)!.system)?.[1]
  }

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  expect(await asked('the build is done, go on with it', 'peer')).toBe('Russian')
  expect(await asked('please run the failing tests', 'sdk')).toBe('English')
  expect(await asked('and then the others too', 'composer')).toBe('English')
})

test('an agent started beside another has a row of its own', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state } = many(on, {})
  const agent = (id: string) => ({ id, type: 'general-purpose', description: `Agent ${id}`, status: 'running', kind: 'local_agent' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  state.agents = [agent('g1')]
  await ended($)
  state.agents = [agent('g1'), agent('g2')]
  await ended($)
  await ended($)
  expect((await rowsShown($)).map(row => row.slice(4, 12))).toEqual(['Agent g1', 'Agent g2'])
})

test('a command run before shows its usual time at once, before any look', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on, { durations: { '=a.sh': [10 * MINUTE], 'a.sh': [10 * MINUTE] } })

  const { state, bash } = many(on, { 'a.sh': 'c1' })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'a.sh', run_in_background: true })
  expect((await rowsShown($))[0]).toContain('/ ~10m')
  expect(state.calls).toHaveLength(0)
})

test('the tooltip gives the reason of a warning, in words where the row has a glyph', () => {
  const wrong = (warn: string) => explain({ ...facts().watched, warn }, START + MINUTE, ENGLISH_WORDS).join('\n')

  expect(wrong('two suites fail')).toContain(ENGLISH_WORDS.wrong('two suites fail'))
  expect(wrong('⚠')).toContain(ENGLISH_WORDS.wrong(ENGLISH_WORDS.suspicious))
  expect(wrong('⏸ 11m')).toContain(ENGLISH_WORDS.wrong(ENGLISH_WORDS.silent('11m')))
})

// A transcript the test writes row by row: what `$.session.messages` reads,
// from the newest rows or on from one of them.
type Use = { tool_use_id: string; tool: string; input: Record<string, unknown>; result?: unknown; text?: string; isError?: true }

const transcript = (on: On) => {
  const rows: { uuid: string; role: 'user' | 'assistant'; text: string; toolUses: Use[] }[] = []
  const state = { reads: [] as string[], isGone: false }

  on('session.messages', (_, e) => {
    const args = e as { agentId?: string; last?: number; after?: string }

    if (args.agentId !== undefined) {
      return { value: [] as never }
    }

    // The language's read of the newest 200 is the mod's other business.
    if (args.last !== 200) {
      state.reads.push(args.after !== undefined ? `after ${args.after}` : `last ${args.last}`)
    }

    if (args.after !== undefined) {
      const at = rows.findIndex(row => row.uuid === args.after)

      return { value: (at < 0 || state.isGone ? { deny: 'gone' } : rows.slice(at + 1)) as never }
    }

    return { value: rows.slice(-(args.last ?? rows.length)) as never }
  })

  const add = (...uses: Use[]): Use[] => {
    rows.push({ uuid: `r${rows.length + 1}`, role: 'assistant', text: '', toolUses: uses })

    return uses
  }

  return { rows, state, add }
}

// Where the organization's mod keeps PostToolUse from the mod: no
// classic.PostToolUse ever reaches it, and the engine answers each call.
const quiet = (on: On) => {
  const asked: string[] = []

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__task-watch__${e.name}` } }))
  on('agent.list', () => ({ value: [] }))
  on('fs.stat', () => {
    throw new Error('ENOENT')
  })
  on('model.complete', (_, e) => {
    const own = speech(e)

    if (own) {
      return own
    }

    asked.push(String(e.prompt))

    return { value: { isAnswered: true, text: '{"statuses": {}, "verdict": "ok", "reason": ""}', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  return asked
}

const bashUse = (id: string, command: string, more: Partial<Use> = {}): Use => ({
  tool_use_id: `tu-${id}`,
  tool: 'Bash',
  input: { command, description: `Run ${command}`, run_in_background: true },
  result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id, backgroundOutputPath: `/tmp/x/${id}.output` },
  text: `Command running in background with ID: ${id}. Output is being written to: /tmp/x/${id}.output`,
  ...more,
})

const turnEnds = ($: Engine) => $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })

test('with no PostToolUse, commands are found in the transcript; what it held before the start is not new', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { add, state } = transcript(on)
  const asked = quiet(on)

  // A command of an earlier part of the conversation, long since ended.
  add(bashUse('old', 'npm run old'))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(state.reads).toEqual(['last 1'])

  // A call still running holds the read before its row; its answer is read the next time.
  const [running] = add({ ...bashUse('b1', 'npm run build'), result: undefined, text: undefined })
  await turnEnds($)
  expect(await rowsShown($)).toEqual([])

  Object.assign(running!, bashUse('b1', 'npm run build'))
  await turnEnds($)
  expect(await rowsShown($)).toEqual(['◎ ▸ Run npm run build · 0s'])
  expect(state.reads.slice(1)).toEqual(['after r1', 'after r1'])

  // Read again, nothing new: one row still, and the first look comes once.
  await turnEnds($)
  await clock.advance(21 * 1000)
  expect(await rowsShown($)).toHaveLength(1)
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain('Run npm run build')
})

test('the transcript tells of ctrl+b by its words alone, and of stops that ran; timers and failed calls are no work', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { add } = transcript(on)

  quiet(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // Headless, the record may be kept without its id: the words name it.
  add(
    bashUse('m1', 'make all', { result: null, text: 'Command was manually backgrounded by user with ID: m1. Output is being written to: /tmp/x/m1.output' }),
    bashUse('s1', 'sleep 30'),
    bashUse('e1', 'npm run gone', { isError: true }),
  )
  // A long turn: the half-minute redraw reads on between its steps.
  await clock.advance(30 * 1000)
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['◎ ▸ Run make all'])

  // A stop refused leaves the work; one that ran ends it.
  add({ tool_use_id: 'st1', tool: 'TaskStop', input: { task_id: 'm1' }, text: 'denied', isError: true })
  await turnEnds($)
  expect(await rowsShown($)).toEqual([expect.stringMatching(/^◎ ▸ Run make all/)])
  add({ tool_use_id: 'st2', tool: 'TaskStop', input: { task_id: 'm1' }, result: { message: 'stopped' }, text: 'Stopped m1' })
  await turnEnds($)
  expect((await rowsShown($))[0]).toMatch(/^◎ ■ Run make all/)
})

test('a command that ends before the transcript is read has its end shown, and is not followed again', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { add, state } = transcript(on)

  quiet(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  add(bashUse('q1', 'npm test'))
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>q1</task-id>\n<status>completed</status>\n</task-notification>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect((await rowsShown($))[0]).toMatch(/^◎ ✓ Run npm test/)

  // The row goes a minute later; a compaction drops the row read from, and
  // the newest rows read again bring no work that ended back.
  await clock.advance(2 * 60 * 1000)
  state.isGone = true
  await turnEnds($)
  expect(state.reads.at(-1)).toBe('last 20')
  expect(await rowsShown($)).toEqual([])
})

test('a command heard of by PostToolUse and read in the transcript is one piece of work', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { add } = transcript(on)
  const asked = quiet(on)

  on('classic.PostToolUse', () => ({}))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const [use] = add(bashUse('d1', 'npm run e2e'))

  await $.classic.PostToolUse({
    hook_event_name: 'PostToolUse',
    session_id: 's',
    transcript_path: '/t',
    cwd: '/',
    tool_name: 'Bash',
    tool_input: use!.input,
    tool_response: use!.result,
    tool_use_id: use!.tool_use_id,
  } as never)
  await clock.advance(5000)
  await turnEnds($)
  expect(await rowsShown($)).toEqual(['◎ ▸ Run npm run e2e · 5s'])
  await clock.advance(20 * 1000)
  expect(asked).toHaveLength(1)
})

test('a call sent to the background: told by its record or its words, and a stop by either name', () => {
  const call = (tool: string, input: Record<string, unknown>, result: unknown, text = '') => ({ tool, input, result, text, toolUseId: 'tu' })

  expect(startedBy(call('Bash', { command: 'npm run build', description: 'Build' }, { backgroundTaskId: 'b1', backgroundOutputPath: '/o/b1' }))).toEqual({
    kind: 'command',
    id: 'b1',
    label: 'Build',
    command: 'npm run build',
    outputPath: '/o/b1',
    toolUseId: 'tu',
  })
  expect(startedBy(call('Bash', { command: 'ls' }, null, 'Command running in background with ID: x9. Output is being written to: /o/x9.output.'))).toMatchObject({ id: 'x9', label: 'ls', outputPath: '/o/x9.output' })
  expect(startedBy(call('Bash', { command: 'ls' }, null, 'Command was manually backgrounded by user with ID: k2'))).toMatchObject({ id: 'k2', outputPath: null })
  expect(startedBy(call('Bash', { command: 'ls' }, { stdout: 'a' }, 'a'))).toBe(null)
  // A command whose output quotes such an answer sent nothing to the background.
  const quoted = 'text: `Command running in background with ID: ${id}. Output is being written to: /tmp/x/${id}.output.`'

  expect(startedBy(call('Bash', { command: 'grep -n with register.test.tsx' }, { stdout: quoted, stderr: '', interrupted: false }, quoted))).toBe(null)
  expect(startedBy(call('Bash', { command: 'grep' }, null, quoted))).toBe(null)
  expect(startedBy(call('Bash', { command: 'grep' }, { stdout: 'x', interrupted: false }, 'Command running in background with ID: b1. Output'))).toBe(null)
  expect(startedBy(call('Bash', { command: 'sleep 5' }, { backgroundTaskId: 't1' }))).toBe(null)
  expect(startedBy(call('Read', { command: 'x' }, { backgroundTaskId: 'r1' }))).toBe(null)
  expect(stoppedBy(call('TaskStop', { task_id: 'a1' }, {}))).toBe('a1')
  expect(stoppedBy(call('TaskStop', { shell_id: 'a2' }, {}))).toBe('a2')
  expect(stoppedBy(call('TaskStop', {}, {}))).toBe(null)
  expect(stoppedBy(call('TaskOutput', { task_id: 'a3' }, {}))).toBe(null)
})

test('each request of the main loop reads on first; an agent\'s requests do not', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { add, state } = transcript(on)

  quiet(on)
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } as never
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  add(bashUse('p1', 'npm run lint'))

  const step = async (agentId?: string) => {
    const stream = $.turn.step({ turnId: 't', index: 1, model: 'opus', messageCount: 3, ...(agentId ? { agentId } : {}) } as never)

    for await (const chunk of stream) {
      void chunk
    }

    return stream.result
  }

  await step('agent-1')
  expect(await rowsShown($)).toEqual([])
  await step()
  expect(await rowsShown($)).toEqual(['◎ ▸ Run npm run lint · 0s'])
  // The transcript was empty at the start: the first read takes the newest rows.
  expect(state.reads).toEqual(['last 1', 'last 20'])
})

// A session whose Bash commands the main loop waits on: each runs until the
// test answers it.
const waited = (on: On) => {
  const state = {
    asked: 0,
    woken: [] as string[],
    running: new Map<string, (answer: object) => void>(),
  }

  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__task-watch__${e.name}` } }))
  on('agent.list', () => ({ value: [] }))
  on('session.messages', () => ({ value: [] }) as never)
  on('classic.PostToolUse', () => ({}))
  on('model.complete', (_, e) => {
    const own = speech(e)

    if (own) {
      return own
    }

    state.asked += 1

    return { value: { isAnswered: true, text: '{"statuses": {}, "verdict": "ok", "reason": ""}', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } } as never
  })
  on('prompt.submit', (_, e) => {
    if (e.origin.kind === 'plugin') {
      state.woken.push(e.text)
    }

    return { text: e.text }
  })
  on('tool.call', (_, e) => new Promise(resolve => state.running.set(String(e.tool_use_id), answer => resolve(answer as never))))

  // A call started and left running; `answer` ends it.
  const run = ($: Tested, id: string, input: Record<string, unknown>) => {
    const done = $.tool.call({ tool: 'Bash', tool_use_id: id, ...input } as never)

    return {
      done,
      answer: async (answer: object) => {
        state.running.get(id)!(answer)
        await done
      },
    }
  }

  return { state, run }
}

const OK = { result: { stdout: 'ok', stderr: '', interrupted: false }, text: 'ok' }

test('a command the main loop waits on has a row after half a minute, never a look or a wake-up, and its time goes on record', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)

  const { state, run } = waited(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  // A short one has no row, and no time on record.
  const short = run($, 'tu-short', { command: 'git status', description: 'Status' })

  await clock.advance(5000)
  await short.answer(OK)
  await clock.advance(30 * 1000)
  expect(await rowsShown($)).toEqual([])

  const e2e = run($, 'tu-e2e', { command: 'task e2e', description: 'Run e2e' })

  await clock.advance(29 * 1000)
  expect(await rowsShown($)).toEqual([])
  await clock.advance(2000)
  expect(await rowsShown($)).toEqual(['◎ ▸ Run e2e · 31s'])

  // Silent past the stall time: the watcher is not asked, the model not woken.
  await clock.advance(15 * MINUTE)
  expect(state.asked).toBe(0)
  expect(state.woken).toEqual([])
  expect((await rowsShown($))[0]).toMatch(/^◎ ▸ Run e2e · 16m/)

  await e2e.answer(OK)
  expect((await rowsShown($))[0]).toMatch(/^◎ ✓ Run e2e · 16m/)
  await clock.advance(2 * MINUTE)
  expect(await rowsShown($)).toEqual([])

  // The next run has the first one's time to go by.
  const again = run($, 'tu-again', { command: 'task e2e', description: 'Run e2e' })

  await clock.advance(31 * 1000)
  expect((await rowsShown($))[0]).toContain('/ ~16m')
  await again.answer(OK)
})

test('a command the main loop waits on that fails, is stopped, or is refused says so', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)

  const { run } = waited(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const failed = run($, 'tu-f', { command: 'npm test', description: 'Tests' })
  const stopped = run($, 'tu-s', { command: 'npm run build', description: 'Build' })
  const refused = run($, 'tu-r', { command: 'make', description: 'Make' })

  await clock.advance(MINUTE)
  await failed.answer({ result: { stdout: '', stderr: 'boom', interrupted: false }, text: 'Exit code 2\nboom', isError: true })
  await stopped.answer({ result: { stdout: '', stderr: '', interrupted: true }, text: 'Interrupted' })
  await refused.answer({ deny: 'not allowed' })
  expect(await rowsShown($)).toEqual(['◎ ✗ Tests · 1m · exit 2', '◎ ■ Build · 1m', '◎ ■ Make · 1m'])
})

test('a command sent to the background while it ran goes on as background work, from its start', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)

  const { run } = waited(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const e2e = run($, 'tu-e2e', { command: 'task e2e', description: 'Run e2e' })

  await clock.advance(2 * MINUTE)
  await e2e.answer({
    result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7', backgroundedByUser: true, backgroundOutputPath: '/tmp/x/b7.output' },
    text: 'Command was manually backgrounded by user with ID: b7. Output is being written to: /tmp/x/b7.output',
  })
  expect(await rowsShown($)).toEqual(['◎ ▸ Run e2e · 2m'])
  await clock.advance(MINUTE)
  expect(await rowsShown($)).toEqual(['◎ ▸ Run e2e · 3m'])
})

test('no row of its own for a command in the background, an agent\'s, a timer, or one a replaced load left', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)

  const { run } = waited(on)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const timer = run($, 'tu-t', { command: 'sleep 120', description: 'Wait' })
  const agents = run($, 'tu-a', { command: 'task e2e', description: 'Agent e2e', agentId: 'g1' })
  const background = run($, 'tu-b', { command: 'task e2e', description: 'Background e2e', run_in_background: true })

  await clock.advance(MINUTE)
  expect(await rowsShown($)).toEqual([])
  await timer.answer(OK)
  await agents.answer(OK)
  await background.answer(OK)

  // A load replaced while a command ran: its row goes with the new start.
  run($, 'tu-left', { command: 'task e2e', description: 'Run e2e' })
  await clock.advance(MINUTE)
  expect(await rowsShown($)).toEqual(['◎ ▸ Run e2e · 1m'])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await rowsShown($)).toEqual([])
})

test('a row no one can end goes at the start: a command waited on, or an id that is no task\'s', () => {
  expect(isLeftBehind({ kind: 'command', id: '${id}' })).toBe(true)
  expect(isLeftBehind({ kind: 'command', id: 'tu-1', foreground: true })).toBe(true)
  expect(isLeftBehind({ kind: 'command', id: 'b9ozja2eb' })).toBe(false)
  expect(isLeftBehind({ kind: 'command', id: 'bash_1-x' })).toBe(false)
  expect(isLeftBehind({ kind: 'agent', id: 'a.b/c' })).toBe(false)
})

test('a command whose output file no look finds in five minutes was no background work: its row goes, with no end', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { state, bash } = many(on, { 'real.sh': 'r1', 'quoted.sh': 'q1' })

  state.files['/tmp/x/r1.output'] = { at: START, text: '' }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'real.sh', description: 'Real', run_in_background: true })
  await bash($, { command: 'quoted.sh', description: 'Quoted', run_in_background: true })
  expect((await rowsShown($)).map(row => row.split(' · ')[0])).toEqual(['◎ ▸ Real', '◎ ▸ Quoted'])

  // Under five minutes both stay; then the one with no file goes, unmarked.
  await clock.advance(4 * MINUTE)
  expect(await rowsShown($)).toHaveLength(2)
  await clock.advance(2 * MINUTE)
  expect((await rowsShown($)).map(row => row.split(' · ')[0])).toEqual(['◎ ▸ Real'])
  // The transcript read again does not bring it back.
  await clock.advance(MINUTE)
  expect((await rowsShown($)).map(row => row.split(' · ')[0])).toEqual(['◎ ▸ Real'])

  // A file seen once and gone since does not take the row away.
  delete state.files['/tmp/x/r1.output']
  await clock.advance(10 * MINUTE)
  expect((await rowsShown($)).map(row => row.split(' · ')[0])).toEqual(['◎ ▸ Real'])
})

test('no background work: an output file the engine named, never found, for five minutes', () => {
  const work = (over: Partial<Facts['watched']> = {}) => facts({ watched: { ...facts().watched, startedAt: START, ...over }, silentMs: null })
  const later = START + NO_OUTPUT_MS

  expect(isUnreal(work(), later)).toBe(true)
  expect(isUnreal(work(), later - 1)).toBe(false)
  // Its file found now, or once before; no file named; an agent.
  expect(isUnreal({ ...work(), silentMs: 0 }, later)).toBe(false)
  expect(isUnreal(work({ outputSeen: true }), later)).toBe(false)
  expect(isUnreal(work({ outputPath: null }), later)).toBe(false)
  expect(isUnreal(work({ kind: 'agent' }), later)).toBe(false)
})

test('a command taken for no background work is not followed again when the transcript is read from its newest rows', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  const { add, state } = transcript(on)

  quiet(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  add(bashUse('q1', 'quoted.sh'))
  await turnEnds($)
  expect(await rowsShown($)).toHaveLength(1)

  // No output file in six minutes: the row goes.
  await clock.advance(6 * MINUTE)
  expect(await rowsShown($)).toEqual([])

  // A compaction: the transcript is read from its newest rows, the call among them.
  state.isGone = true
  await turnEnds($)
  expect(await rowsShown($)).toEqual([])
})
