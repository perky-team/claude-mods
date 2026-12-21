// The same file in each mod of this marketplace, as `language.ts` is.
import { expect, test } from 'claude-code/testing'

import { ownWords, scriptOf, withSample } from './language'

test('a message leaves its own words: no wrapper, comment, quote, code or link', () => {
  expect(ownWords('<artifact-view-context artifact="7"> {"mode":"board"} </artifact-view-context> сделай кнопку крупнее')).toBe('сделай кнопку крупнее')
  expect(ownWords('<pasted_content id="f2"> GET /api Error </pasted_content id="f2"> что это пришло?')).toBe('что это пришло?')
  expect(ownWords('<!-- reply 1 -->\n> Status every 5 minutes\n\nэто поправишь? `npm run` https://example.com/x')).toBe('это поправишь?')
  expect(ownWords('почини вот это ```ts\nconst a = 1\n``` пожалуйста')).toBe('почини вот это пожалуйста')
  expect(ownWords('请修复构建')).toBe('请修复构建')

  expect(ownWords('раз')).toBe('раз')

  // Too short to tell a language by, or not the person's.
  for (const none of ['', 'да', 'ok yes', '好的', '/compact the conversation', '[Request interrupted by user]', 'This session is being continued from a previous conversation.', 'Base directory for this skill: /x', 'The x plugin sent a message', '⚠ task-watch · b1 · build is stuck', 'task-watch: build is stuck']) {
    expect([none, ownWords(none)]).toEqual([none, ''])
  }
})

test('the desktop app\'s word to go on after a failure is not the person\'s', () => {
  expect(ownWords('Something went wrong while you were working. Please continue from where you left off.')).toBe('')
  // As a sample of an earlier version kept it.
  expect(withSample(['почини тест'], 'Something went wrong while you were work')).toEqual(['почини тест'])
  expect(ownWords('Something went wrong with the build, look')).toBe('Something went wrong with the build, loo')
})

test('a sample is the start of a message, the latest five are kept', () => {
  expect(ownWords('очень длинное сообщение '.repeat(9)).length).toBe(40)
  // The cut falls inside the emoji: no half of it stays.
  expect(ownWords(`${'ы'.repeat(39)}🚀 и дальше`)).toBe('ы'.repeat(39))
  expect(withSample(['1', '2', '3', '4', '5'], 'что дальше делаем')).toEqual(['2', '3', '4', '5', 'что дальше делаем'])
  expect(withSample(['1'], 'да')).toEqual(['1'])
})

test('the alphabet most of a text is in', () => {
  expect(scriptOf('fix the failing test')).toBe('Latin')
  expect(scriptOf('почини, пожалуйста, сборку: npm run build')).toBe('Cyrillic')
  expect(scriptOf('请修复构建')).toBe('Han')
  expect(scriptOf('123')).toBe('')
})
