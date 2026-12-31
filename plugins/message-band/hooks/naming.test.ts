import { expect, test } from 'claude-code/testing'

import { everyIn, fresh, isDue, isNamedByPerson, marked, promptFor, titleIn, withAnswer, withCurrent, withSaid } from './naming'

test('the latest exchanges are kept, cut to size, and counted', () => {
  let now = fresh('s1')

  for (let i = 1; i <= 10; i++) {
    now = withAnswer(withSaid(now, `message ${i}`), `answer ${i}`)
  }

  expect(now.since).toBe(10)
  expect(now.recent).toHaveLength(8)
  expect(now.recent[0]).toEqual({ said: 'message 3', answered: 'answer 3' })
  expect(withSaid(now, '  \n ')).toBe(now)
  expect(withSaid(now, 'x'.repeat(900)).recent.at(-1)?.said).toHaveLength(501)
  expect(withAnswer(fresh('s1'), 'to nothing')).toEqual(fresh('s1'))
})

test('a name that is not the one given here last is the person\'s', () => {
  const given = { ...fresh('s1'), given: 'Usage bars', proposed: 'Release' }

  expect(withCurrent(given, 'Usage  bars').isTheirs).toBe(false)
  expect(withCurrent(given, 'My own')).toEqual({ ...given, current: 'My own', isTheirs: true, proposed: null })
  // Before this mod named anything there is nothing to compare with.
  expect(withCurrent(fresh('s1'), 'First name').isTheirs).toBe(false)
  expect(withCurrent(given, undefined).isTheirs).toBe(false)
  // Once theirs, theirs.
  expect(withCurrent({ ...given, isTheirs: true }, 'Usage bars').isTheirs).toBe(true)
})

test('a check is due after so many messages, never for a name of the person\'s', () => {
  expect(isDue({ ...fresh('s1'), since: 2 }, 3)).toBe(false)
  expect(isDue({ ...fresh('s1'), since: 3 }, 3)).toBe(true)
  expect(isDue({ ...fresh('s1'), since: 3, isTheirs: true }, 3)).toBe(false)
  // 0 turns it off; what is no number of messages is the default.
  expect(isDue({ ...fresh('s1'), since: 3 }, 0)).toBe(false)
  expect([5, 2.7, 0, -1, NaN, '4', undefined].map(everyIn)).toEqual([5, 2, 0, 3, 3, 3, 3])
})

test('the file beside the transcript says who named the session', () => {
  expect(['user', 'command', 'remote'].map(by => isNamedByPerson(JSON.stringify({ by })))).toEqual([true, true, true])
  expect(['host', 'hook', 'auto', 'model'].map(by => isNamedByPerson(JSON.stringify({ by })))).toEqual([false, false, false, false])
  expect(['{}', 'null', 'broken'].map(isNamedByPerson)).toEqual([false, false, false])
})

test('a short name is taken from the answer, or the one there is', () => {
  expect(titleIn('```json\n{"title": " Имя \\n сессии "}\n```', 'Старое')).toBe('Имя сессии')
  expect(titleIn('{"title": null}', 'Old')).toBe('Old')
  expect(titleIn('{"title": null}', null)).toBe(null)
  expect(titleIn('{}', 'Old')).toBe(null)
  expect(titleIn('{"title": "old"}', 'Old')).toBe('Old')
  expect(titleIn('{"title": ""}', 'Old')).toBe(null)
  expect(titleIn('{"title": 5}', 'Old')).toBe(null)
  expect(titleIn(JSON.stringify({ title: 'x'.repeat(61) }), 'Old')).toBe(null)
  expect(titleIn('{broken}', 'Old')).toBe(null)
  expect(titleIn('A new name', null)).toBe(null)
  expect(titleIn('{"title": "First"}', null)).toBe('First')
})

test('the exchanges go to the model as data', () => {
  expect(JSON.parse(promptFor('Old', [{ said: 'a "quoted"', answered: 'b' }]))).toEqual({
    currentName: 'Old',
    exchanges: [{ person: 'a "quoted"', assistant: 'b' }],
  })
})

test('the mark is for the person: the model neither sees it nor gives it', () => {
  expect(marked('Topic')).toBe('✨ Topic')
  expect(JSON.parse(promptFor('✨ Topic', [])).currentName).toBe('Topic')
  expect(JSON.parse(promptFor(null, [])).currentName).toBe(null)
  // No mark is doubled.
  expect(titleIn('{"title": "Topic"}', '✨ Topic')).toBe('Topic')
  expect(titleIn('{"title": "✨ Topic"}', '✨ Topic')).toBe('Topic')
  expect(titleIn('{"title": "✨ Next"}', '✨ Topic')).toBe('Next')
  expect(titleIn('{"title": "🏷️ Next"}', 'Topic')).toBe('Next')
  expect(titleIn('{"title": "🚀"}', 'Topic')).toBe(null)
  expect(titleIn('{"title": "3 bars"}', 'Topic')).toBe('3 bars')
})

test('a name whose mark or words the person changed is theirs; one given before there was a mark is not', () => {
  const given = { ...fresh('s1'), given: '✨ Usage bars' }

  expect(withCurrent(given, '✨ Usage bars').isTheirs).toBe(false)
  expect(withCurrent(given, '✨ Usage bars-brave-fox').isTheirs).toBe(false)
  expect(withCurrent(given, 'Usage bars').isTheirs).toBe(true)
  expect(withCurrent(given, '✨ My bars').isTheirs).toBe(true)
  expect(withCurrent({ ...given, given: 'Usage bars' }, 'Usage bars').isTheirs).toBe(false)
  // Opened again, with nothing remembered: the mod goes on with its own name.
  expect(withCurrent(fresh('s1'), '✨ Usage bars').isTheirs).toBe(false)
})

test('the two words the engine adds to a name in use do not make it the person\'s', () => {
  const given = { ...fresh('s1'), given: 'Usage bars' }

  expect(withCurrent(given, 'Usage bars-brave-fox').isTheirs).toBe(false)
  expect(withCurrent(given, 'Usage bars-brave-fox-12').isTheirs).toBe(false)
  expect(withCurrent(given, 'Usage bars-fox').isTheirs).toBe(true)
  expect(withCurrent(given, 'Other bars-brave-fox').isTheirs).toBe(true)
})
