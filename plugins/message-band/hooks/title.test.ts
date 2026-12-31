import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { SYSTEM } from './naming'

const session = (on: On) => {
  const state = {
    id: 's1',
    file: null as string | null,
    answer: '{"title": "New topic"}' as string | null,
    asked: [] as { currentName: string | null; exchanges: { person: string; assistant: string }[] }[],
    whileAsked: undefined as (() => Promise<void>) | undefined,
    below: {} as { sessionTitle?: string },
    drop: undefined as string | undefined,
    isBroken: false,
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => {
    if (state.isBroken) {
      throw new Error('no session')
    }

    return { value: state.id } as never
  })
  on('session.messages', () => ({ value: [] }) as never)
  on('session.append', () => ({ deny: 'no' }) as never)
  on('fs.list', () => ({ value: [] }) as never)
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.info', () => ({ value: { transcriptPath: '/p/s1.jsonl' } }) as never)
  on('fs.read', (_, e) => {
    if (state.file === null || !String((e as { path?: unknown }).path).endsWith('/p/s1/custom-title.json')) {
      throw new Error('ENOENT')
    }

    return { value: state.file } as never
  })
  on('prompt.submit', (_, e) => (state.drop === undefined ? { text: e.text } : { drop: state.drop }))
  on('classic.UserPromptSubmit', () => state.below)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', async (_, e) => {
    // The mod asks about languages and buttons as well.
    if (e.system !== SYSTEM) {
      return { value: { isAnswered: false, reason: 'api-error' } } as never
    }

    state.asked.push(JSON.parse(String(e.prompt)))
    await state.whileAsked?.()

    return { value: state.answer === null ? { isAnswered: false, reason: 'api-error' } : { isAnswered: true, text: state.answer, usage: {} } } as never
  })

  return state
}

const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

// One message and its answer; what the mod named the session with it.
const say = async ($: Engine, clock: { advance: (ms: number) => Promise<unknown> }, text: string, title?: string, more: object = {}) => {
  await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...more } as never)

  const result = await $.classic.UserPromptSubmit({ prompt: text, ...(title === undefined ? {} : { session_title: title }) } as never)

  await $.turn.complete({ answer: `re: ${text}`, durationMs: 1, isAborted: false, turnId: text, reason: 'answer' } as never)
  await clock.advance(0)

  return (result as { sessionTitle?: string }).sessionTitle
}

test('after three messages the name is checked, and the new one goes out with the next message', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)
  expect(await say($, clock, 'one', 'Old')).toBe(undefined)
  expect(await say($, clock, 'two', 'Old')).toBe(undefined)
  expect(state.asked).toHaveLength(0)
  expect(await say($, clock, 'three', 'Old')).toBe(undefined)
  expect(state.asked).toHaveLength(1)
  expect(state.asked[0]?.currentName).toBe('Old')
  expect(state.asked[0]?.exchanges[2]).toEqual({ person: 'three', assistant: 're: three' })

  expect(await say($, clock, 'four', 'Old')).toBe('✨ New topic')
  // Given once, not with every message.
  expect(await say($, clock, 'five', '✨ New topic')).toBe(undefined)

  state.answer = '{"title": "Third topic"}'
  expect(await say($, clock, 'six', '✨ New topic')).toBe(undefined)
  expect(state.asked).toHaveLength(2)
  expect(state.asked[1]?.currentName).toBe('New topic')
  expect(await say($, clock, 'seven', '✨ New topic')).toBe('✨ Third topic')
})

test('a name that fits keeps its words and gets the mark, once', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  state.answer = '{"title": null}'
  await start($)

  for (const text of ['a', 'b', 'c']) {
    expect(await say($, clock, text, 'Old')).toBe(undefined)
  }

  expect(await say($, clock, 'd', 'Old')).toBe('✨ Old')

  for (const text of ['e', 'f', 'g', 'h']) {
    expect(await say($, clock, text, '✨ Old')).toBe(undefined)
  }

  expect(state.asked).toHaveLength(2)
  // The mod still follows the topic.
  state.answer = '{"title": "New topic"}'
  await say($, clock, 'i', '✨ Old')
  expect(await say($, clock, 'j', '✨ Old')).toBe('✨ New topic')
})

test('a name the person gave with /rename gets no mark when it fits', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  state.answer = '{"title": null}'
  state.file = '{"customTitle":"Mine","by":"user"}'
  await start($)

  for (const text of ['a', 'b', 'c', 'd', 'e']) {
    expect(await say($, clock, text, 'Mine')).toBe(undefined)
  }
})

test('a name changed while the check\'s waits or runs is not written over', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  state.answer = '{"title": null}'
  await start($)

  for (const text of ['a', 'b', 'c']) {
    await say($, clock, text, 'Old')
  }

  // Changed in the app after the check.
  expect(await say($, clock, 'd', 'Changed')).toBe(undefined)
  expect(await say($, clock, 'e', 'Changed')).toBe(undefined)

  // Changed while the small model still thinks.
  let release = () => {}
  const gate = new Promise<void>(done => (release = done))

  state.whileAsked = () => gate
  expect(await say($, clock, 'f', 'Changed')).toBe(undefined)
  expect(state.asked).toHaveLength(2)
  await say($, clock, 'g', 'Again')
  release()
  await clock.advance(0)
  expect(await say($, clock, 'h', 'Again')).toBe(undefined)
  state.whileAsked = undefined
  await say($, clock, 'i', 'Again')
  expect(await say($, clock, 'j', 'Again')).toBe('✨ Again')
})

test('a model that fails or answers nonsense changes nothing', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)

  for (const answer of ['no json', null]) {
    state.answer = answer

    for (const text of ['a', 'b', 'c', 'd']) {
      expect(await say($, clock, text, 'Old')).toBe(undefined)
    }
  }

  expect(state.asked).toHaveLength(2)
})

test('a session the person renamed is left alone', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)

  for (const text of ['a', 'b', 'c']) {
    await say($, clock, text, 'Old')
  }

  expect(await say($, clock, 'd', 'Old')).toBe('✨ New topic')

  for (const text of ['e', 'f', 'g', 'h', 'i']) {
    expect(await say($, clock, text, 'Mine')).toBe(undefined)
  }

  expect(state.asked).toHaveLength(1)
})

test('a name given with /rename before this mod named anything is left alone', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  state.file = '{"customTitle":"Mine","by":"user"}'
  await start($)

  for (const text of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    expect(await say($, clock, text, 'Mine')).toBe(undefined)
  }

  expect(state.asked).toHaveLength(1)
})

test('a name another hook gives with the same message stands', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)

  for (const text of ['a', 'b', 'c']) {
    await say($, clock, text, 'Old')
  }

  state.below = { sessionTitle: 'Theirs' }
  expect(await say($, clock, 'd', 'Old')).toBe('Theirs')
})

test('/clear starts anew, and a name asked for before it is dropped', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)
  await say($, clock, 'a', 'Old')
  await say($, clock, 'b', 'Old')
  state.whileAsked = async () => {
    state.whileAsked = undefined
    state.id = 's2'
    await $.prompt.submit({ text: 'after clear', wait: false, origin: { kind: 'composer' } } as never)
  }
  await say($, clock, 'c', 'Old')
  expect(state.asked).toHaveLength(1)
  expect(await say($, clock, 'd')).toBe(undefined)
  expect(state.asked).toHaveLength(1)
})

test('commands, messages of the machine and agents\' turns do not count', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)

  for (const more of [{ command: 'compact' }, { isMeta: true }, { origin: { kind: 'task-notification' } }]) {
    await say($, clock, 'x', 'Old', more)
  }

  await say($, clock, 'a', 'Old')
  await say($, clock, 'b', 'Old')
  expect(state.asked).toHaveLength(0)
  await $.prompt.submit({ text: 'c', wait: false, origin: { kind: 'composer' } } as never)
  await $.turn.complete({ answer: 'agent', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer', agentId: 'a1' } as never)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: true, turnId: 't', reason: 'aborted' } as never)
  await clock.advance(0)
  expect(state.asked).toHaveLength(0)
})

const BAND = {
  plugin: 'message-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

test('0 in the option turns it off', { options: { nameEvery: 0 } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)

  for (const text of ['a', 'b', 'c', 'd', 'e', 'f']) {
    expect(await say($, clock, text, 'Old')).toBe(undefined)
  }

  expect(state.asked).toHaveLength(0)
})

test('the option sets how often', { options: { nameEvery: 1 } }, async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)
  await say($, clock, 'a', 'Old')
  expect(state.asked).toHaveLength(1)
  expect(await say($, clock, 'b', 'Old')).toBe('✨ New topic')
  expect(state.asked).toHaveLength(2)
})

test('a rename while the new name waits: the person\'s stands', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)

  for (const text of ['a', 'b', 'c']) {
    await say($, clock, text, 'Old')
  }

  state.file = '{"customTitle":"Mine","by":"command"}'
  expect(await say($, clock, 'd', 'Mine')).toBe(undefined)
  state.file = null
  expect(await say($, clock, 'e', 'Mine')).toBe(undefined)
})

test('the answer does not wait for the small model, and a name that comes late goes out with a later message', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)
  let release = () => {}
  const gate = new Promise<void>(done => (release = done))

  state.whileAsked = () => gate
  await start($)

  for (const text of ['a', 'b', 'c', 'd']) {
    expect(await say($, clock, text, 'Old')).toBe(undefined)
  }

  expect(state.asked).toHaveLength(1)
  release()
  await clock.advance(0)
  expect(await say($, clock, 'e', 'Old')).toBe('✨ New topic')
})

test('a message a hook refused does not count', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)
  await say($, clock, 'a', 'Old')
  await say($, clock, 'b', 'Old')
  state.drop = 'a hook said no'
  await say($, clock, 'refused', 'Old')
  state.drop = undefined
  expect(state.asked).toHaveLength(0)
  await say($, clock, 'c', 'Old')
  expect(state.asked[0]?.exchanges.map(one => one.person)).toEqual(['a', 'b', 'c'])
})

test('a quick message counts as the person\'s own', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)
  await say($, clock, 'a', 'Old')
  await say($, clock, 'b', 'Old')
  await say($, clock, 'OK', 'Old', { origin: { kind: 'plugin', name: 'message-band', asUser: true } })
  expect(state.asked[0]?.exchanges.map(one => one.person)).toEqual(['a', 'b', 'OK'])
})

test('naming that fails keeps no message from Claude and leaves the row and the buttons', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await start($)
  state.isBroken = true
  state.below = { sessionTitle: 'Below' }

  for (const text of ['a', 'b', 'c', 'd']) {
    expect(await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } } as never)).toEqual({ text })
    expect(await $.classic.UserPromptSubmit({ prompt: text, session_title: 'Old' } as never)).toEqual({ sessionTitle: 'Below' })
    expect(await $.turn.complete({ answer: 're', durationMs: 1, isAborted: false, turnId: text, reason: 'answer' } as never)).toEqual({ text: 're' })
    await clock.advance(0)
  }

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /· d$/ }))?.text).toBeTruthy()

  for (const key of ['quick-0', 'stash', 'toggle']) {
    expect(await ui.find({ key })).toBeTruthy()
  }

  await ui.unmount()
})
