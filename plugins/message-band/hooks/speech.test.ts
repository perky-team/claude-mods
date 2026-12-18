import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { NAME_SYSTEM, fill, hashOf, languageIn, tableIn, translateSystem } from './speech'
import { ENGLISH } from './words'

test('a template is filled by name; a name it is not given stays', () => {
  expect(fill('{n} of {all} done', { n: 3, all: 8 })).toBe('3 of 8 done')
  expect(fill('left {n} {unknown}', { n: 1 })).toBe('left 1 {unknown}')
  expect(fill('plain')).toBe('plain')
})

test('a translation is taken only whole, with every placeholder of the English', () => {
  const english = { a: 'Sent: {text}', b: 'Saved' }

  expect(tableIn('Here: {"a": "Отправлено: {text}", "b": "Сохранено"} done', english)).toEqual({ a: 'Отправлено: {text}', b: 'Сохранено' })
  // Extra keys are dropped.
  expect(tableIn('{"a": "{text} ушло", "b": "Да", "c": "x"}', english)).toEqual({ a: '{text} ушло', b: 'Да' })
  // A key missing, empty, not a text, or a placeholder lost, renamed or added.
  expect(tableIn('{"a": "Отправлено: {text}"}', english)).toBe(null)
  expect(tableIn('{"a": "Отправлено: {text}", "b": " "}', english)).toBe(null)
  expect(tableIn('{"a": "Отправлено: {text}", "b": 5}', english)).toBe(null)
  expect(tableIn('{"a": "Отправлено", "b": "Да"}', english)).toBe(null)
  expect(tableIn('{"a": "Отправлено: {текст}", "b": "Да"}', english)).toBe(null)
  expect(tableIn('{"a": "{text}: {text}", "b": "Да"}', english)).toBe(null)
  expect(tableIn('no json', english)).toBe(null)
  expect(tableIn('{"a": broken}', english)).toBe(null)
  expect(tableIn('["Отправлено: {text}", "Да"]', english)).toBe(null)
})

test('a language is a BCP 47 code and a name, nothing else', () => {
  expect(languageIn('{"code": "pt-BR", "name": "Portuguese"}')).toEqual({ code: 'pt-br', name: 'Portuguese' })
  expect(languageIn('{"code": "ru", "name": "Russian"}')).toEqual({ code: 'ru', name: 'Russian' })
  expect(languageIn('{"code": "Russian", "name": "Russian"}')).toBe(null)
  expect(languageIn('{"code": "ru"}')).toBe(null)
  expect(languageIn('{"code": "ru", "name": "' + 'x'.repeat(41) + '"}')).toBe(null)
  expect(languageIn('ru')).toBe(null)
})

test('the English is hashed so a translation of other English is not taken', () => {
  expect(hashOf('abc')).toBe(hashOf('abc'))
  expect(hashOf('abc')).not.toBe(hashOf('abd'))
  expect(translateSystem('Spanish')).toContain('into Spanish.')
})

// A session whose words a test watches: the mod's own tooltip, as the desktop shows it.
const BAND = {
  plugin: 'message-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 160, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const session = (on: On) => {
  const state = {
    store: new Map<string, unknown>(),
    named: [] as string[],
    translated: [] as string[],
    language: { code: 'es', name: 'Spanish' } as { code: string; name: string } | string | ((prompt: string) => { code: string; name: string }),
    translation: (text: string, _into: string) => `[es] ${text}`,
    whileAsked: undefined as (() => Promise<void>) | undefined,
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/none' } }) as never)
  on('session.id', () => ({ value: 's1' }) as never)
  on('session.messages', () => ({ value: [] }) as never)
  on('fs.stat', () => {
    throw new Error('ENOENT')
  })
  on('fs.list', () => ({ value: [] }) as never)
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }) as never)
  on('store.get', (_, e) => ({ value: state.store.get(e.key) }) as never)
  on('store.set', (_, e) => {
    state.store.set(e.key, e.value)

    return { value: undefined } as never
  })
  on('store.delete', (_, e) => {
    state.store.delete(e.key)

    return { value: undefined } as never
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('model.complete', async (_, e) => {
    const answer = (text: string) => ({ value: { isAnswered: true, text, usage: {} } }) as never

    if (e.system === NAME_SYSTEM) {
      state.named.push(String(e.prompt))

      const act = state.whileAsked

      state.whileAsked = undefined
      await act?.()

      const language = typeof state.language === 'function' ? state.language(String(e.prompt)) : state.language

      return answer(typeof language === 'string' ? language : JSON.stringify(language))
    }

    if (String(e.system).startsWith('You translate the texts')) {
      state.translated.push(String(e.system))

      const texts = JSON.parse(String(e.prompt)) as Record<string, string>

      return answer(JSON.stringify(Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, state.translation(text, String(e.system))]))))
    }

    // The menu's own translation is not watched here.
    return { value: { isAnswered: false, reason: 'api-error' } } as never
  })

  return state
}

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never

const tooltip = async ($: { ui: { mount: (e: never) => Promise<{ find: (q: object) => Promise<{ props: { alt?: unknown } } | undefined>; unmount: () => Promise<void> }> } }) => {
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  const alt = (await ui.find({ type: 'Svg' }))?.props.alt

  await ui.unmount()

  return alt
}

test('a language is named once while the messages keep to its alphabet; its words are translated once for every session', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit(typed('arregla las pruebas, por favor'))
  await clock.advance(0)
  expect(await tooltip($ as never)).toBe(`[es] ${ENGLISH.about}`)
  expect(state.named).toHaveLength(1)
  expect(state.translated).toEqual([expect.stringContaining('into Spanish.')])

  // More messages in the same alphabet ask nothing, until several have passed.
  for (const text of ['y luego el despliegue', 'gracias, sigue así', 'ahora la documentación']) {
    await $.prompt.submit(typed(text))
    await clock.advance(0)
  }

  expect(state.named).toHaveLength(1)

  // Another session of the person's: the language and its words come from the store, no model is asked.
  const before = state.translated.length

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(0)
  expect(state.translated).toHaveLength(before)
  expect(await tooltip($ as never)).toBe(`[es] ${ENGLISH.about}`)
})

test('a change of alphabet names the language again; English needs no translation', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  state.language = { code: 'ru', name: 'Russian' }
  state.translation = text => `[ru] ${text}`
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit(typed('почини тесты, пожалуйста'))
  await clock.advance(0)
  expect(await tooltip($ as never)).toBe(`[ru] ${ENGLISH.about}`)

  state.language = { code: 'en-GB', name: 'English' }

  for (const text of ['fix the build please', 'and the release notes too', 'then the docs']) {
    await $.prompt.submit(typed(text))
  }

  await clock.advance(0)
  expect(await tooltip($ as never)).toBe(ENGLISH.about)
  expect(state.translated).toHaveLength(1)
  expect(state.named).toHaveLength(2)
})

test('a translation that comes back broken is not taken, nor asked for again for a while', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  // A placeholder lost: the whole translation is refused.
  state.translation = text => `[es] ${text.replace(/\{\w+\}/g, '')}`
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit(typed('arregla las pruebas, por favor'))
  await clock.advance(0)
  expect(await tooltip($ as never)).toBe(ENGLISH.about)
  expect(state.translated).toHaveLength(1)

  state.translation = text => `[es] ${text}`
  await $.prompt.submit(typed('y luego el despliegue'))
  await clock.advance(0)
  expect(state.translated).toHaveLength(1)

  await clock.advance(10 * 60 * 1000)
  await $.prompt.submit(typed('gracias, sigue así'))
  await clock.advance(0)
  expect(state.translated).toHaveLength(2)
  expect(await tooltip($ as never)).toBe(`[es] ${ENGLISH.about}`)
})

test('a translation of other English is made again; the oldest of many languages goes', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)
  const old = (at: number) => ({ of: 'other', table: { ...ENGLISH }, at })

  state.store.set('tables', { es: old(5), de: old(1), fr: old(2), it: old(3), pt: old(4), nl: old(6) })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit(typed('arregla las pruebas, por favor'))
  await clock.advance(0)
  expect(state.translated).toHaveLength(1)
  expect((state.store.get('tables') as Record<string, { of: string }>).es!.of).not.toBe('other')

  // A seventh language: the one used longest ago goes.
  state.language = { code: 'el', name: 'Greek' }
  state.translation = text => `[el] ${text}`
  await $.prompt.submit(typed('διόρθωσε τα τεστ, σε παρακαλώ'))
  await $.prompt.submit(typed('και μετά την έκδοση, ευχαριστώ'))
  await clock.advance(0)
  expect(Object.keys(state.store.get('tables') as object).sort()).toEqual(['el', 'es', 'fr', 'it', 'nl', 'pt'])
})

test('a message while the language is named is taken up once that ends; a model that cannot tell leaves the words', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // The language as the letters of the messages asked about tell it.
  state.language = prompt => (/\p{Script=Cyrillic}/u.test(prompt) ? { code: 'ru', name: 'Russian' } : { code: 'es', name: 'Spanish' })
  state.translation = (text, into) => `[${into.includes('Russian') ? 'ru' : 'es'}] ${text}`
  state.whileAsked = async () => {
    await $.prompt.submit(typed('нет, лучше по-русски, пожалуйста'))
    await clock.advance(0)
  }
  await $.prompt.submit(typed('arregla las pruebas, por favor'))
  await clock.advance(0)
  await clock.advance(0)
  expect(await tooltip($ as never)).toBe(`[ru] ${ENGLISH.about}`)

  // Another alphabet, and a model that cannot tell the language: the words stay.
  state.language = 'I cannot tell'
  await $.prompt.submit(typed('διόρθωσε τα τεστ, σε παρακαλώ'))
  await $.prompt.submit(typed('και μετά την έκδοση, ευχαριστώ'))
  await clock.advance(0)
  expect(state.named.at(-1)).toContain('διόρθωσε')
  expect(await tooltip($ as never)).toBe(`[ru] ${ENGLISH.about}`)
})

test('a language is named again after several messages in its alphabet; a translation that fails keeps the words in force', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  const state = session(on)
  const code = (into: string) => (into.includes('Spanish') ? 'es' : into.includes('Portuguese') ? 'pt' : 'el')

  state.translation = (text, into) => `[${code(into)}] ${text}`
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(0)
  await $.prompt.submit(typed('arregla las pruebas, por favor'))
  await clock.advance(0)
  expect(await tooltip($ as never)).toBe(`[es] ${ENGLISH.about}`)

  // Portuguese has the same letters: it is caught by the name asked for again.
  state.language = { code: 'pt', name: 'Portuguese' }

  for (let i = 0; i < 8; i++) {
    await $.prompt.submit(typed(`corrija os testes, por favor ${i}`))
    await clock.advance(0)
  }

  expect(state.named).toHaveLength(1)
  await $.prompt.submit(typed('e depois a documentação'))
  await clock.advance(0)
  expect(state.named).toHaveLength(2)
  expect(await tooltip($ as never)).toBe(`[pt] ${ENGLISH.about}`)

  // Greek, whose translation comes back broken: the Portuguese stays.
  state.language = { code: 'el', name: 'Greek' }
  state.translation = text => text.replace(/\{\w+\}/g, '')
  await $.prompt.submit(typed('διόρθωσε τα τεστ, σε παρακαλώ'))
  await $.prompt.submit(typed('και μετά την έκδοση, ευχαριστώ'))
  await $.prompt.submit(typed('και τα έγγραφα επίσης, παρακαλώ'))
  await clock.advance(0)
  expect(state.translated.at(-1)).toContain('into Greek.')
  expect(await tooltip($ as never)).toBe(`[pt] ${ENGLISH.about}`)
})
