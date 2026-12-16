import { expect, test } from 'claude-code/testing'

import { isTyped } from './samples'

test('a prompt the person typed: at a terminal, over Remote Control, in an app; no command and no event', () => {
  for (const kind of ['composer', 'bridge', 'sdk']) {
    expect([kind, isTyped({ origin: { kind } })]).toEqual([kind, true])
    expect(isTyped({ origin: { kind }, command: 'review' })).toBe(false)
    expect(isTyped({ origin: { kind }, isMeta: true })).toBe(false)
  }

  for (const kind of ['plugin', 'task-notification', 'scheduled-trigger', 'peer', 'channel']) {
    expect([kind, isTyped({ origin: { kind } })]).toEqual([kind, false])
  }
})
