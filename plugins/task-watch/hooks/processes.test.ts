import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { describe, isStalled, parseReport, silentFor } from './logic'
import type { Facts } from './logic'
import { activityOf, parseProbe, treeOf } from './processes'
import { ENGLISH_WORDS } from './words'

const SECOND = 1000
const MINUTE = 60 * SECOND
const START = new Date(2026, 11, 28, 10, 30).getTime()
const PATH = '/tmp/x/b1.output'

// One process as /proc/<pid>/stat has it: its time is of its own (`ticks`) and
// of its children that ended (`past`).
type Proc = { pid: number; parent: number; name: string; ticks?: number; past?: number; state?: string; writes?: string }

const probed = (procs: Proc[], locks: string[] = []): string =>
  [
    ...procs.filter(p => p.writes).flatMap(p => [`F /proc/${p.pid}/fd/1 ${p.writes}`, `F /proc/${p.pid}/fd/2 ${p.writes}`]),
    ...procs.map(p => `S ${p.pid} (${p.name}) ${p.state ?? 'S'} ${p.parent} 1 1 0 -1 4194304 1 2 3 4 ${p.ticks ?? 0} 0 ${p.past ?? 0} 0 20 0 1 0 99 0 0`),
    ...locks.map(l => `L ${l}`),
    '',
  ].join('\n')

const shell: Proc = { pid: 10, parent: 1, name: 'bash', writes: PATH }
const task: Proc = { pid: 11, parent: 10, name: 'task', writes: PATH }
const flock: Proc = { pid: 12, parent: 11, name: 'flock', writes: PATH }
// As the queue of a real project showed it on 2026-12-28.
const HELD = '282: FLOCK  ADVISORY  WRITE 900 00:2f:56962 0 EOF'
const FIRST = '282: -> FLOCK  ADVISORY  WRITE 12 00:2f:56962 0 EOF'
const SECOND_IN_LINE = '282:  -> FLOCK  ADVISORY  WRITE 12 00:2f:56962 0 EOF'

const at = (procs: Proc[], locks: string[] = [], before?: { at: number; ticks: number }, last: 'busy' | null = null) =>
  activityOf(parseProbe(probed(procs, locks)), PATH, START, before, last)

test('the system\'s words are read: names with brackets, the queue of a lock', () => {
  const found = parseProbe(probed([{ pid: 5, parent: 4, name: 'a (b) c', ticks: 7, past: 3 }, shell], [HELD, FIRST, '283: POSIX  ADVISORY  READ -1 00:2f:1 0 EOF']))

  expect(found.all.get(5)).toEqual({ parent: 4, name: 'a (b) c', ticks: 10, isZombie: false })
  expect([...found.writers.get(PATH)!]).toEqual([10])
  expect([...found.waits.entries()].map(([pid, holders]) => [pid, [...holders]])).toEqual([[12, [900]]])
  expect(parseProbe('').all.size).toBe(0)
})

test('a command\'s processes: what writes to its output and all it started, no one else\'s', () => {
  const found = parseProbe(probed([shell, { pid: 20, parent: 10, name: 'node' }, { pid: 21, parent: 20, name: 'chrome' }, { pid: 30, parent: 1, name: 'node', writes: PATH }, { pid: 40, parent: 1, name: 'node', writes: '/tmp/x/b2.output' }]))

  expect([...treeOf(found, PATH)].sort()).toEqual([10, 20, 21, 30])
  expect(treeOf(found, '/tmp/x/none.output').size).toBe(0)
})

test('a queue: a lock another holds, first in line or not; one held within the command is none', () => {
  expect(at([shell, task, flock], [HELD, FIRST]).activity).toBe('queue')
  expect(at([shell, task, flock], [HELD, SECOND_IN_LINE]).activity).toBe('queue')
  // Someone else waits for it.
  expect(at([shell, task], [HELD, FIRST]).activity).toBe(null)
  // The command waits for itself: that never ends.
  expect(at([shell, task, flock], [HELD.replace('900', '11'), FIRST]).activity).toBe(null)
})

test('waiting: a pause or a follow of a run among the processes', () => {
  expect(at([shell, { pid: 11, parent: 10, name: 'sleep' }]).activity).toBe('wait')
  expect(at([shell, { pid: 11, parent: 10, name: 'gh' }]).activity).toBe('wait')
  expect(at([shell, { pid: 11, parent: 10, name: 'node' }]).activity).toBe(null)
  // One that ended and was not yet cleared away waits for nothing.
  expect(at([shell, { pid: 11, parent: 10, name: 'sleep', state: 'Z' }]).activity).toBe(null)
  expect(at([]).activity).toBe(null)
})

test('at work: a share of the processor since the last sample, ended children included', () => {
  const before = { at: START - 5 * MINUTE, ticks: 1000 }
  const node = (ticks: number, past = 0): Proc[] => [shell, { pid: 11, parent: 10, name: 'node', ticks, past }]

  // The first sample tells nothing yet; it is kept.
  expect(at(node(5000))).toEqual({ activity: null, sample: { at: START, ticks: 5000 } })
  // 2% of a core over five minutes is six seconds.
  expect(at(node(1599), [], before).activity).toBe(null)
  expect(at(node(1600), [], before).activity).toBe('busy')
  expect(at(node(1000, 600), [], before).activity).toBe('busy')
  // Too soon after the last sample: what was known then stands, and the sample.
  const close = { at: START - 5 * SECOND, ticks: 1000 }

  expect(at(node(1001), [], close, 'busy')).toEqual({ activity: 'busy', sample: close })
  expect(at(node(9000), [], close)).toEqual({ activity: null, sample: close })
})

const facts = (over: Partial<Facts> = {}, watched: Partial<Facts['watched']> = {}): Facts => ({
  watched: { kind: 'command', id: 'b1', label: 'Run e2e', command: 'task e2e', startedAt: START, outputPath: PATH, alertedAt: 0, ...watched },
  elapsedMs: 30 * MINUTE,
  usualMs: null,
  silentMs: 30 * MINUTE,
  last: '',
  ...over,
})

test('silence is let pass while the processes wait or work, up to an hour; then the stall time counts anew', () => {
  const stalled = (f: Facts) => isStalled(f, 10 * MINUTE, 60 * MINUTE)

  for (const activity of ['queue', 'wait', 'busy'] as const) {
    expect(stalled(facts({ activity }))).toBe(false)
    expect(stalled(facts({ activity, silentMs: 60 * MINUTE, elapsedMs: 60 * MINUTE }))).toBe(true)
  }

  expect(stalled(facts())).toBe(true)
  // The queue opened nine minutes ago, then ten.
  expect(stalled(facts({}, { activeAt: START + 21 * MINUTE }))).toBe(false)
  expect(stalled(facts({}, { activeAt: START + 20 * MINUTE }))).toBe(true)
  // An option shorter than the stall time does not shorten it.
  expect(isStalled(facts({ activity: 'queue', silentMs: 8 * MINUTE }), 10 * MINUTE, 5 * MINUTE)).toBe(false)
  expect(silentFor(61 * MINUTE, 'queue')).toBe('silent 1h 1m, still waiting for a lock another process holds')
  expect(describe(facts({ activity: 'busy' }))).toContain('Its processes: at work')
  expect(describe(facts())).not.toContain('Its processes')
  expect(parseReport('{"statuses": {"b1": "x"}, "verdict": "suspect", "cause": "stall"}')?.isStall).toBe(true)
})

const BAND = {
  plugin: 'task-watch',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 160, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// A session with one background command, silent since its start.
const world = async ($: Engine, on: On, command = 'task e2e') => {
  const clock = mock.clock(on)
  const state = { procs: [shell, task, flock] as Proc[], locks: [HELD, FIRST], isTold: true, probes: 0, outputAt: START, reply: { verdict: 'ok', cause: '', reason: '', subject: '' }, prompts: [] as string[], woken: [] as string[] }

  await clock.set(START)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__task-watch__${e.name}` } }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('classic.PostToolUse', () => ({}))
  on('fs.stat', () => ({ value: { kind: 'file', size: 5, mtimeMs: state.outputAt, isLink: false } }))
  on('fs.read', () => ({ value: 'start' }))
  on('process.run', () => {
    state.probes += 1

    return { value: state.isTold ? { exitCode: 0, stdout: probed(state.procs, state.locks), stderr: '' } : { exitCode: 1, stdout: '', stderr: 'no /proc' } } as never
  })
  on('model.complete', (_, e) => {
    if (!String(e.system).startsWith('You watch background work')) {
      return { value: { isAnswered: false, reason: 'api-error' } } as never
    }

    state.prompts.push(String(e.prompt))

    return { value: { isAnswered: true, text: JSON.stringify({ language: 'English', statuses: { b1: 'Running tests' }, services: [], titles: {}, ...state.reply }), usage: {} } } as never
  })
  on('prompt.submit', (_, e) => {
    state.woken.push(e.text)

    return { text: e.text }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.classic.PostToolUse({
    hook_event_name: 'PostToolUse',
    session_id: 's',
    transcript_path: '/t',
    cwd: '/',
    tool_name: 'Bash',
    tool_input: { command, run_in_background: true },
    tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1', backgroundOutputPath: PATH },
    tool_use_id: 'tu1',
  } as never)

  const row = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const text = (await ui.find({ type: 'Text', text: /./ }))?.text

    await ui.unmount()

    return text
  }

  return { clock, state, row }
}

test('a command in a queue wakes no one for an hour, then once; the row says it stands in a queue', async ($, on) => {
  const { clock, state, row } = await world($, on)

  await clock.advance(55 * MINUTE)
  expect(state.woken).toEqual([])
  expect(await row()).toBe('◎ ▸ task e2e · 55m · ⏳ in a queue · Running tests')
  expect(state.prompts.at(-1)).toContain('it stands in a queue')
  await clock.advance(10 * MINUTE)
  expect(state.woken).toHaveLength(1)
  expect(state.woken[0]).toContain('silent 1h 0m, still waiting for a lock another process holds')
  await clock.advance(60 * MINUTE)
  expect(state.woken).toHaveLength(1)
})

test('the queue opens: the row says so within half a minute, and a hang after it is raised in ten', async ($, on) => {
  const { clock, state, row } = await world($, on)

  await clock.advance(30 * MINUTE + SECOND)
  state.locks = []
  state.procs = [shell, task]
  await clock.advance(30 * SECOND)
  expect(await row()).not.toContain('⏳')
  await clock.advance(9 * MINUTE)
  expect(state.woken).toEqual([])
  await clock.advance(6 * MINUTE)
  expect(state.woken).toHaveLength(1)
  expect(state.woken[0]).toMatch(/\nsilent \d+m · /)
})

test('a command that works without a word is left alone; one that does nothing is raised', async ($, on) => {
  const { clock, state, row } = await world($, on)
  const node = (ticks: number): Proc[] => [shell, { pid: 11, parent: 10, name: 'node', ticks }]

  state.locks = []

  for (let minute = 0; minute < 30; minute += 5) {
    state.procs = node(minute * 3000)
    await clock.advance(5 * MINUTE)
  }

  expect(state.woken).toEqual([])
  // At work is the usual state: the row has no word for it.
  expect(await row()).toBe('◎ ▸ task e2e · 30m · Running tests')
  await clock.advance(15 * MINUTE)
  expect(state.woken).toHaveLength(1)
})

test('the watcher\'s own doubt over silence is dropped for work that waits; errors are raised', async ($, on) => {
  const { clock, state, row } = await world($, on)

  state.reply = { verdict: 'suspect', cause: 'stall', reason: 'no output for long', subject: 'b1' }
  await clock.advance(10 * MINUTE)
  expect(state.woken).toEqual([])
  expect(await row()).not.toContain('no output for long')
  state.reply = { verdict: 'suspect', cause: 'error', reason: 'two tests failed', subject: 'b1' }
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(1)
  expect(state.woken[0]).toContain('two tests failed')
})

test('where the system does not tell, silence alone is judged; a doubt over it stands', async ($, on) => {
  const { clock, state } = await world($, on)

  state.isTold = false
  await clock.advance(5 * MINUTE)
  expect(state.woken).toEqual([])
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(1)
  expect(state.woken[0]).toContain('\nsilent 10m · running 10m')
})

test('the watcher\'s doubt over silence stands for work that neither waits nor works', async ($, on) => {
  const { clock, state } = await world($, on)

  state.locks = []
  state.procs = [shell, task]
  state.reply = { verdict: 'suspect', cause: 'stall', reason: 'no output for long', subject: 'b1' }
  await clock.advance(5 * MINUTE)
  expect(state.woken).toHaveLength(1)
})

test('a service is not probed: its silence is no alarm', async ($, on) => {
  const { clock, state } = await world($, on, 'npx vite')

  await clock.advance(30 * MINUTE)
  expect(state.probes).toBe(0)
  expect(state.woken).toEqual([])
})

test('the tooltip says in words what the processes are at', async ($, on) => {
  const { clock } = await world($, on)

  await clock.advance(5 * MINUTE)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const sources = (await ui.findAll({ type: 'Svg' })).map(svg => String(svg.props.source).replaceAll('\u00A0', ' '))

  expect(sources.some(source => source.includes(ENGLISH_WORDS.atQueue))).toBe(true)
  await ui.unmount()
})
