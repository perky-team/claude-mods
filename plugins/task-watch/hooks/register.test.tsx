import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import {
  describe,
  formatSpan,
  isOwnWords,
  looksLikeService,
  needsWatcher,
  sampleOf,
  systemPrompt,
  isStalled,
  isTimer,
  mayAlert,
  notified,
  notices,
  isSample,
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
} from './logic'
import { barRuns, endedRowOf, explain, rowOf } from './draw'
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

const backgroundBash = (on: On, idOf: (command: string) => string, words: Record<string, string> = {}) => {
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
      ? { value: [{ role: 'assistant', text: words[e.agentId] ?? '', toolUses: [] }] as never }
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

test('the options are read with their defaults and floors', async () => {
  expect(readSettings({})).toEqual({
    intervalMs: 5 * MINUTE,
    stallMs: 10 * MINUTE,
    model: 'haiku',
    language: 'auto',
    wake: true,
  })
  expect(readSettings({ intervalMinutes: 0.2, stallMinutes: -3, model: ' ', language: 'Russian', wake: false })).toEqual({
    intervalMs: MINUTE,
    stallMs: 10 * MINUTE,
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
  expect(notified('<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>')).toEqual({
    id: 'b1',
    status: 'completed',
    exitCode: null,
  })
  expect(notified('<task-id> a9 </task-id>')).toEqual({ id: 'a9', status: 'finished', exitCode: null })
  // The exit code where the notice gives one.
  expect(notified('<task-id>b2</task-id>\n<status>failed</status>\n<summary>Background command "x" failed (exit code 1)</summary>')).toEqual({
    id: 'b2',
    status: 'failed',
    exitCode: 1,
  })
  expect(outcomeOf('completed', 0)).toEqual({ ok: true, stopped: false, detail: '' })
  expect(outcomeOf('completed', 2)).toEqual({ ok: false, stopped: false, detail: 'exit 2' })
  expect(outcomeOf('failed', null)).toEqual({ ok: false, stopped: false, detail: 'failed' })
  expect(outcomeOf('stopped', null)).toEqual({ ok: false, stopped: true, detail: '' })
  expect(notified('hello')).toBe(null)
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
  expect(sampleOf('  ничего   не\nпроисходит ')).toBe('ничего не происходит')
  expect(sampleOf('x'.repeat(500)).length).toBe(40)
  // A language named in the options wins; `auto` follows the person's message.
  expect(systemPrompt('German', ['ничего не происходит'])).toContain('"language": first, always German.')
  expect(systemPrompt('German', ['ничего не происходит'])).not.toContain('ничего')
  expect(systemPrompt('auto', ['ничего не происходит', 'run it again'])).toContain('«ничего не происходит», «run it again»')
  expect(systemPrompt('Auto', [])).toContain('"language": first, always English.')
  // The answer names the language before it writes in it.
  expect(systemPrompt('auto', [])).toContain('{"language": string, "statuses"')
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
    reason: '',
    subject: '',
    services: [],
    titles: {},
  })
  expect(parseReport('{"statuses": {"b1": "Dev server up"}, "verdict": "ok", "reason": "", "subject": "", "services": ["b1", 7]}')?.services).toEqual(['b1'])
  expect(
    parseReport('Here you go:\n```json\n{"statuses": {"b1": "Retrying\\nthe upload"}, "verdict": "suspect", "reason": "same error 5 times", "subject": "b1"}\n```'),
  ).toEqual({ statuses: { b1: 'Retrying the upload' }, verdict: 'suspect', reason: 'same error 5 times', subject: 'b1', services: [], titles: {} })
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
  expect(isOwnWords(wakeText(facts(), 'silent 11m'))).toBe(false)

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
    'Running for 11m; earlier runs took ~27m (41% of it), about 16m left',
    'Now: 3 of 8 suites passed',
  ])
  expect(explain({ ...work, warn: '⏸ 11m 0s' }, START + 30 * MINUTE).slice(0, 2)).toEqual([
    'Running for 30m; earlier runs took ~27m, this one is 3m longer',
    'Looks wrong: no new output for 11m 0s',
  ])
  expect(explain({ ...work, usualMs: null, status: '' }, START + 4 * MINUTE)).toEqual(['Running for 4m; no earlier run on record to compare with'])
  expect(explain({ ...work, command: 'npx vite', status: '' }, START + 80 * MINUTE)).toEqual(['Service, meant to keep running: up for 1h 20m'])
  expect(endedRowOf({ id: 'x', name: 'e2e', ranMs: 26 * MINUTE, ok: false, stopped: false, detail: 'exit 1', at: START }).tip).toBe('Failed after 26m (exit 1)')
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
  const bash = backgroundBash(on, command => (command === 'sleep 290' ? 't1' : 'b1'))
  on('fs.stat', () => ({ value: { kind: 'file', size: 20, mtimeMs: outputChangedAt, isLink: false } }))
  on('fs.read', () => ({ value: 'webpack: 60% building' }))
  on('model.complete', (_, e) => {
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
  expect(await shown()).toBe('▸ Build the app · 0s')

  // Twenty seconds on, the first look: the watcher's words take the name's place.
  reply = '{"statuses": {"b1": "Starting the build"}, "verdict": "ok", "reason": ""}'
  await clock.advance(20 * 1000)
  expect(await shown()).toBe('▸ Build the app · 20s · Starting the build')
  expect(asked.length).toBe(1)

  // Five minutes from the start: the next line, under the clock's time.
  reply = '{"statuses": {"b1": "Compiling, 60% done"}, "verdict": "ok", "reason": ""}'
  outputChangedAt = START + 4 * MINUTE
  await clock.advance(5 * MINUTE - 20 * 1000)
  expect(await shown()).toBe('▸ Build the app · 5m · Compiling, 60% done')
  expect(asked.length).toBe(2)
  expect(asked[0]!.model).toBe('haiku')
  expect(asked[0]!.prompt.includes('Command: Build the app')).toBe(true)
  expect(asked[1]!.prompt.includes('webpack: 60% building')).toBe(true)
  expect(asked[1]!.system.includes('«собери приложение»')).toBe(true)
  expect(woken.length).toBe(0)

  // The watcher finds it suspicious: a warning, and the main model is woken once.
  reply = '{"statuses": {"b1": "Upload keeps failing"}, "verdict": "suspect", "reason": "same error five times"}'
  outputChangedAt = START + 9 * MINUTE
  await clock.advance(5 * MINUTE)
  expect(await shown()).toBe('⚠ Build the app · 10m · Upload keeps failing — same error five times')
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
  expect(await shown()).toBe('✓ Build the app · 15m')
  await clock.advance(2 * MINUTE)
  expect(await shown()).toBe(undefined)

  // A second run has the first one's 15 minutes to go by: a bar, the usual
  // time and the time left.
  await bash($, { command: 'npm run build', description: 'Build the app', run_in_background: true })
  reply = '{"statuses": {"b1": "Compiling"}, "verdict": "ok", "reason": ""}'
  outputChangedAt = await clock.now()
  await clock.advance(5 * MINUTE)
  outputChangedAt = await clock.now()
  expect(await shown()).toBe('▸ ███33%░░░░ Build the app · 5m / ~15m · ⏳\uFE0E10m · Compiling')

  // In a desktop the mark and the bar are a picture whose tooltip shows the
  // command and the end of its output.
  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const picture = String((await desktop.find({ type: 'Svg' }))?.props.source)
  // The tooltip says what the figures mean, then the command and its output.
  expect(picture.includes('<title>Running for 5m; earlier runs took ~15m (33% of it), about 10m left\nNow: Compiling\n$ npm run build\nwebpack: 60% building</title>')).toBe(true)
  expect(picture.includes('>33%</text>')).toBe(true)
  expect((await desktop.find({ type: 'Text', text: /Build the app/ }))?.text).toBe('Build the app · 5m / ~15m · ⏳\uFE0E10m · Compiling')
  await desktop.unmount()

  // It fails: the mark and the exit code say so.
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>b1</task-id>\n<status>failed</status>\n<summary>Background command "Build the app" failed (exit code 2)</summary>\n</task-notification>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect(await shown()).toBe('✗ Build the app · 5m · exit 2')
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
  on('model.complete', () => ({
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
  expect((await ui.find({ type: 'Text', text: /./ }))?.text).toBe('⚠ deploy.sh · 10m · Waiting for the server — ⏸ 10m')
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
  on('model.complete', () => {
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
  expect((await ui.find({ type: 'Text', text: /Vite/ }))?.text).toBe('◆ Vite dev server · 1h 20m · Dev server ready on 5199')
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
  expect((await calm.find({ type: 'Text', text: /Deploy|Uploading/ }))?.text?.startsWith('▸')).toBe(true)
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

test('the language sample leaves out what is not the person\'s own words', async () => {
  expect(
    sampleOf('<!-- reply 1 -->\n> Status every 5 minutes on long work\n\nэто поправишь? `npm run build` https://example.com/x'),
  ).toBe('это поправишь?')
  expect(sampleOf('```\nTraceback (most recent call last)\n```\nпочему падает?')).toBe('почему падает?')
  expect(isOwnWords('task-watch: the background command "x" may need attention.')).toBe(false)
  expect(isOwnWords('This session is being continued from a previous conversation that ran out of context.')).toBe(false)
  expect(isOwnWords('Base directory for this skill: /x')).toBe(false)
  // What the app wraps around a message goes, the message stays.
  expect(sampleOf('<task-notification>\n<task-id>b1</task-id>\n</task-notification>')).toBe('')
  expect(sampleOf('<artifact-view-context>\nThe user is viewing a page\n</artifact-view-context>\nпочему пусто?')).toBe('почему пусто?')
  expect(isOwnWords('почему?')).toBe(true)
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
  expect(await shown()).toBe('◆ Start the Vite dev server · 0s')
  await clock.advance(20 * 1000)
  expect(await shown()).toBe('◆ Сервер Vite · 20s · Сервер Vite запущен на 5199')
  // A quiet service after that: the watcher's title and its last line.
  await clock.advance(30 * MINUTE)
  expect(await shown()).toBe('◆ Сервер Vite · 30m · Сервер Vite запущен на 5199')
})

test('an agent that ended with background work of its own is not followed again', async ($, on) => {
  const clock = mock.clock(on)
  await clock.set(START)
  mock.store(on)

  let status = 'running'
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [{ id: 'a1', type: 'general-purpose', description: 'UX: event screen hub', status }] as never }))
  on('fs.stat', () => ({ value: null as never }))
  on('model.complete', () => ({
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
  expect(await shown()).toMatch(/^▸ UX: event screen hub/)

  // It hands its report back while a monitor of its own still runs: the engine
  // says completed, and lists it as waiting from then on.
  await clock.advance(30 * MINUTE)
  status = 'waiting'
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<summary>Agent "UX: event screen hub" is waiting on its own background work</summary>\n</task-notification>',
    origin: { kind: 'task-notification' },
    wait: false,
  })
  expect(await shown()).toMatch(/^✓ UX: event screen hub · 30m/)

  // The main loop's next turns keep it ended, and its row goes after a minute.
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm2', reason: 'answer' })
  await clock.advance(5 * MINUTE)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm3', reason: 'answer' })
  expect(await shown()).toBe(undefined)

  // A message wakes it: a turn of its own makes it work again.
  status = 'running'
  await $.turn.start({ text: 'go on', turnId: 'x1', agentId: 'a1' } as never)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'm4', reason: 'answer' })
  expect(await shown()).toMatch(/^▸ UX: event screen hub · 0s/)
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
    calls: [] as { maxTokens?: number; timeoutMs?: number; system: string }[],
    stats: [] as string[],
    woken: [] as string[],
    agents: [] as { id: string; type: string; description: string; status: string; kind: string; parentId?: string; spawnedBy?: string }[],
    words: {} as Record<string, string>,
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__task-watch__${e.name}` } }))
  on('agent.list', () => ({ value: state.agents as never }))
  const bash = backgroundBash(on, command => ids[command] ?? 'bx', state.words)
  on('classic.PostToolUseFailure', () => ({}))
  on('fs.stat', (_, e) => {
    state.stats.push(e.path)
    const file = state.files[e.path]

    if (!file) {
      throw new Error('ENOENT')
    }

    return { value: { kind: 'file', size: file.text.length, mtimeMs: file.at, isLink: false } }
  })
  on('fs.read', (_, e) => ({ value: state.files[String((e as { path?: unknown }).path)]?.text ?? '' }))
  on('model.complete', (_, e) => {
    state.calls.push({ maxTokens: e.maxTokens, timeoutMs: e.timeoutMs, system: String(e.system) })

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
  const rows = (await ui.findAll({ type: 'Text' })).map(t => t.text).filter(t => /^[▸⚠◆✓✗■] /.test(t) && t.includes(' · '))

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

  expect(rows.find(r => r.includes('Deploy'))).toMatch(/^⚠ .* — ⏸ 15m$/)
  expect(rows.find(r => r.includes('Tests'))).toMatch(/— two suites fail$/)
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
  expect((await rowsShown($)).every(r => r.startsWith('▸'))).toBe(true)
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
  expect(await rowsShown($)).toEqual(['⚠ Build · 21s · Building'])
  expect(state.woken[0]).toContain('the watcher found it suspicious')

  // The watcher fails to answer: what it said stands.
  state.failModel = true
  state.files['/tmp/x/k1.output']!.at = START + 4 * MINUTE
  await clock.advance(5 * MINUTE)
  expect((await rowsShown($))[0]).toMatch(/^⚠ Build/)

  // It answers again, all well: the warning goes.
  state.failModel = false
  state.reply = '{"statuses": {"k1": "Linking"}, "verdict": "ok", "reason": ""}'
  state.files['/tmp/x/k1.output']!.at = START + 9 * MINUTE
  await clock.advance(5 * MINUTE)
  expect((await rowsShown($))[0]).toMatch(/^▸ Build .* · Linking$/)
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
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['▸ Upload', '▸ Job'])

  // The output file is read from the call's result in the transcript.
  await clock.advance(21 * 1000)
  expect(state.stats).toContain('/tmp/x/s1.output')

  // A stop that ran ends the work as stopped; one that failed leaves it.
  const stop = (id: string) => ({ hook_event_name: 'PostToolUse', session_id: 's', transcript_path: '/t', cwd: '/', tool_name: 'TaskStop', tool_input: { shell_id: id }, tool_response: {}, tool_use_id: `stop-${id}` })

  await $.classic.PostToolUse(stop('s1') as never)
  await $.classic.PostToolUseFailure({ ...stop('s2'), hook_event_name: 'PostToolUseFailure', error: 'denied' } as never)

  const rows = await rowsShown($)

  expect(rows.find(r => r.includes('Upload'))).toMatch(/^■ /)
  expect(rows.find(r => r.includes('Job'))).toMatch(/^▸ /)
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
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['▸ Fails', '▸ Killed'])

  state.agents = state.agents.map(a => (a.id === 'f1' ? { ...a, status: 'failed' } : a.id === 'k1' ? { ...a, status: 'killed' } : a))
  await ended($)
  expect((await rowsShown($)).map(r => r.split(' · ')[0])).toEqual(['✗ Fails', '■ Killed'])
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
  mock.store(on, { sample: 'проверь сборку пожалуйста' })

  const { state, bash } = many(on, { 'make': 'l1' })

  state.files['/tmp/x/l1.output'] = { at: START, text: 'x' }
  state.reply = '{"statuses": {"l1": "Сборка"}, "verdict": "ok", "reason": ""}'
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await bash($, { command: 'make', run_in_background: true })
  await clock.advance(21 * 1000)
  expect(state.calls.at(-1)!.system).toContain('«проверь сборку пожалуйста»')

  await $.prompt.submit({ text: 'собери релиз и прогони тесты', origin: { kind: 'bridge' }, wait: false })
  await $.prompt.submit({ text: 'yes', origin: { kind: 'composer' }, wait: false })
  await $.prompt.submit({ text: '/compact', origin: { kind: 'composer' }, command: { name: 'compact', args: '', text: '/compact' }, wait: false } as never)
  await clock.advance(5 * MINUTE)
  // The earlier version's one message stays among the samples, the new one last.
  expect(state.calls.at(-1)!.system).toContain('«проверь сборку пожалуйста», «собери релиз и прогони тесты»')
  expect(state.calls.at(-1)!.system).not.toContain('yes')

  // Five are kept, the oldest go.
  for (const n of ['один', 'два', 'три', 'четыре', 'пять']) {
    await $.prompt.submit({ text: `сообщение номер ${n}`, origin: { kind: 'composer' }, wait: false })
  }

  await clock.advance(5 * MINUTE)
  expect(state.calls.at(-1)!.system).toContain('like this: «сообщение номер один», ')
  expect(state.calls.at(-1)!.system).toContain(', «сообщение номер пять».')

  expect(isSample('/compact now please')).toBe(false)
  expect(isSample('yes')).toBe(false)
  expect(isSample('почему падает')).toBe(true)
  expect(isSample('<b never closed, and English words')).toBe(false)
  // A few signs of a dense script say what a word says elsewhere.
  expect(isSample('测试失败了')).toBe(true)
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
  expect((await rowsShown($))[0]).toMatch(/^◆ Runner/)
  // A survey above the prompt has the place: no rows.
  expect(await rowsShown($, { hasSurvey: true })).toEqual([])
})

test('notices: the exit code is the summary\'s last, and joined notices each end their work', () => {
  const one = (id: string, summary: string, status = 'completed') =>
    `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`

  expect(notified(one('b1', 'Background command "Check exit code 2 handling" completed (exit code 0)'))).toEqual({ id: 'b1', status: 'completed', exitCode: 0 })
  expect(notices(one('b1', 'Background command "a" failed (exit code 1)') + '\n' + one('b2', 'Background command "b" completed (exit code 0)'))).toEqual([
    { id: 'b1', status: 'completed', exitCode: 1 },
    { id: 'b2', status: 'completed', exitCode: 0 },
  ])
  expect(notices('no notice here')).toEqual([])
  // A failure with no code: the row keeps to its mark, the tooltip has the word.
  const row = endedRowOf({ id: 'x', name: 'Job', ranMs: 5 * MINUTE, ok: false, stopped: false, detail: 'failed', at: START })

  expect(row.time).toBe('5m')
  expect(row.tip).toBe('Failed after 5m (failed)')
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
