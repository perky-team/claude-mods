// The same file in each mod of this marketplace, as `language.ts` is.
import { expect, test } from 'claude-code/testing'

import { languageOf, ownWords, withSample } from './language'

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

test('a sample is the start of a message, the latest five are kept', () => {
  expect(ownWords('очень длинное сообщение '.repeat(9)).length).toBe(40)
  // The cut falls inside the emoji: no half of it stays.
  expect(ownWords(`${'ы'.repeat(39)}🚀 и дальше`)).toBe('ы'.repeat(39))
  expect(withSample(['1', '2', '3', '4', '5'], 'что дальше делаем')).toEqual(['2', '3', '4', '5', 'что дальше делаем'])
  expect(withSample(['1'], 'да')).toEqual(['1'])
})

test('the language most of the latest messages are in, the later of two that tie', () => {
  expect(languageOf([])).toBe('en')
  expect(languageOf(['fix the failing test'])).toBe('en')
  expect(languageOf(['почини тест'])).toBe('ru')
  expect(languageOf(['полагодь її, будь ласка'])).toBe('uk')
  // Names and commands keep their Latin letters.
  expect(languageOf(['запусти npm run build --watch'])).toBe('ru')
  expect(languageOf(['rename the "Имя" column to name please'])).toBe('en')
  // A language the mods have no words in.
  expect(languageOf(['bitte behebe den Test'])).toBe('en')
  expect(languageOf(['请修复构建'])).toBe('en')
  // One pasted message does not turn it; a second one of two does.
  expect(languageOf(['почини тест', 'ещё вот это', 'the build has failed'])).toBe('ru')
  expect(languageOf(['почини тест', 'the build has failed'])).toBe('en')
  expect(languageOf(['the build has failed', 'почини тест'])).toBe('ru')
})
