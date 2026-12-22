import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'message-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

test('the button opens a menu, and /compact in it compacts', async ($, on) => {
  mock.clock(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  // How the engine answers: /compact runs, or is refused; the direct call, as
  // in a desktop's session, refused.
  let commandRefused = ''
  const ran: string[] = []
  let direct = 0
  on('command.run', (_, e) => {
    if (commandRefused) {
      throw new Error(commandRefused)
    }

    ran.push(e.command)

    return { text: 'Compacted' }
  })
  on('session.compact', () => {
    direct += 1
    throw new Error('message-band: $.session.compact: not available in a headless (-p / SDK) session yet')
  })
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })


  for (const surface of ['terminal', 'desktop'] as const) {
    ran.length = 0
    toasts.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    // The glyph is the label: a desktop draws a Button's label alone.
    const button = async () => (await ui.find({ key: 'menu' }))?.props

    expect((await button())?.label).toBe('💬')

    // A press opens the menu and runs nothing; another closes it.
    expect(await ui.find({ key: 'compact' })).toBeUndefined()
    await ui.press({ key: 'menu' })
    expect((await button())?.label).toBe('💬')
    expect((await ui.find({ key: 'compact' }))?.props.label).toBe('📦 Compact')
    await ui.press({ key: 'menu' })
    expect(await ui.find({ key: 'compact' })).toBeUndefined()
    expect(ran).toEqual([])

    // A pick runs /compact once, as the person would type it, and closes it.
    await ui.press({ key: 'menu' })
    await ui.press({ key: 'compact' })
    expect(await ui.find({ key: 'compact' })).toBeUndefined()
    expect(ran).toEqual(['compact'])
    expect((await button())?.label).toBe('💬')
    await ui.unmount()
  }

  // During a turn it says the compaction waits for the turn's end, which the
  // engine's queue of commands sees to.
  toasts.length = 0
  await $.turn.start({ text: 'go', turnId: 't1' })
  const busy = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await busy.press({ key: 'menu' })
  await busy.press({ key: 'compact' })
  expect(toasts.at(-1)).toBe('Compaction will run when this turn ends')
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
  await busy.unmount()

  // Both ways refused: the engine's reason, without the plugin's name twice.
  commandRefused = 'message-band: compact cannot run here'
  toasts.length = 0
  const idle = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await idle.press({ key: 'menu' })
  await idle.press({ key: 'compact' })
  expect(direct).toBe(1)
  // (A test's throwing hook is skipped: the reason is the kit's own here.)
  expect(toasts.at(-1)?.startsWith('Not compacted: ')).toBe(true)
  expect(toasts.at(-1)?.includes('message-band:')).toBe(false)
  expect((await idle.find({ key: 'menu' }))?.props.label).toBe('💬')
  await idle.unmount()
})

test('the compact button: its hourglass, a press while it runs, and a command that never ends', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/none.jsonl' } }) as never)
  on('session.id', () => ({ value: 's1' }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }) as never)
  mock.store(on)
  // The command is taken and never settles.
  on('command.run', () => new Promise<never>(() => {}))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })


  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const button = async () => (await ui.find({ key: 'menu' }))?.props

  await ui.press({ key: 'menu' })
  await ui.press({ key: 'compact' })
  expect((await button())?.label).toBe('⏳')
  expect((await button())?.plain).toBeUndefined()

  // No turn runs: a press says it is compacting, not that it waits.
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'compact' })
  expect(toasts.at(-1)).toBe('Compacting the conversation…')

  // Five minutes on, the button lets go.
  await clock.advance(5 * 60 * 1000 + 1)
  expect((await button())?.label).toBe('💬')

  // A start puts it at rest at once.
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'compact' })
  expect((await button())?.label).toBe('⏳')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await button())?.label).toBe('💬')
  // So is a menu left open from before it.
  await ui.press({ key: 'menu' })
  expect(await ui.find({ key: 'compact' })).toBeTruthy()
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await button())?.label).toBe('💬')
  expect(await ui.find({ key: 'compact' })).toBeUndefined()
  await ui.unmount()
})

test('where the command is refused, the direct call compacts or says why not', async ($, on) => {
  mock.clock(on)
  // The command refused: a test's throwing hook is skipped, and no command
  // of that name is registered beneath.
  on('command.run', () => {
    throw new Error('refused')
  })
  let skip: string | null = null
  on('session.compact', () => (skip === null ? ({ messages: [{ role: 'user', text: 'The conversation so far, summed up.', toolUses: [] }] }) : { skip }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const label = async () => (await ui.find({ key: 'menu' }))?.props.label

  // The direct call compacts: nothing to say, the button back at rest.
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'compact' })
  expect(toasts).toEqual([])
  expect(await label()).toBe('💬')

  // The direct call declines: its reason.
  skip = 'nothing to compact'
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'compact' })
  expect(toasts.at(-1)).toBe('Not compacted: nothing to compact')
  expect(await label()).toBe('💬')
  await ui.unmount()
})

test("a subagent's turn neither starts nor ends the main one", async ($, on) => {
  mock.clock(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('command.run', () => ({ text: 'Compacted' }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })

  // Whether a confirmed press says it waits for the turn's end.
  const waits = async () => {
    toasts.length = 0
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    await ui.press({ key: 'menu' })
    await ui.press({ key: 'compact' })
    await ui.unmount()

    return toasts.includes('Compaction will run when this turn ends')
  }
  const end = (turnId: string, agentId?: string) =>
    $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId, reason: 'answer', ...(agentId ? { agentId } : {}) } as never)

  await $.turn.start({ text: 'go', turnId: 'a1', agentId: 'agent-1' } as never)
  expect(await waits()).toBe(false)

  await $.turn.start({ text: 'go', turnId: 't1' })
  await end('a1', 'agent-1')
  expect(await waits()).toBe(true)
  await end('t1')
  expect(await waits()).toBe(false)
})

test('the row: the mark of the mod, then the menu, the drafts and the last message', async ($, on) => {
  mock.clock(on)

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })

    expect((await ui.findAll({ type: 'Svg' })).length).toBe(surface === 'desktop' ? 1 : 0)
    expect((await ui.findAll({ type: 'Button' })).map(button => button.key)).toEqual(['menu', 'ok', 'stash'])
    await ui.unmount()
  }
})

test('a command that ends late does not put a later one at rest', async ($, on) => {
  const clock = mock.clock(on)
  const ends: (() => void)[] = []

  mock.store(on)
  on('command.run', () => new Promise(resolve => ends.push(() => resolve({ text: 'Compacted' }))) as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const label = async () => (await ui.find({ key: 'menu' }))?.props.label
  const press = async () => {
    await ui.press({ key: 'menu' })
    await ui.press({ key: 'compact' })
    await clock.advance(1)
  }

  await press()
  await clock.advance(5 * 60 * 1000)
  await press()
  expect(ends).toHaveLength(2)
  expect(await label()).toBe('⏳')
  ends[0]!()
  await clock.advance(10)
  expect(await label()).toBe('⏳')
  ends[1]!()
  await clock.advance(10)
  expect(await label()).toBe('💬')

  // Nor does the five-minute limit of one that has ended.
  await press()
  ends[2]!()
  await clock.advance(60 * 1000)
  await press()
  await clock.advance(4 * 60 * 1000 + 1000)
  expect(await label()).toBe('⏳')
  await ui.unmount()
})
