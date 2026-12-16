// What the mod says itself, for the pointer's tooltips, in the language the
// statuses are in: the one set, or that of the person's messages.
import { languageOf } from './language'
import type { Language } from './language'

export type Words = {
  // What the rows are, for the tooltip of their mark.
  about: string
  service: (ran: string) => string
  agent: (ran: string) => string
  first: (ran: string) => string
  left: (ran: string, usual: string, percent: number, left: string) => string
  over: (ran: string, usual: string, more: string) => string
  wrong: (why: string) => string
  silent: (span: string) => string
  suspicious: string
  now: (status: string) => string
  ended: (ran: string) => string
  stopped: (ran: string) => string
  failed: (ran: string, detail: string) => string
}

const inBrackets = (detail: string): string => (detail ? ` (${detail})` : '')

export const WORDS: Record<Language, Words> = {
  en: {
    about: 'task-watch: what the background commands and agents are doing now',
    service: ran => `Service, meant to keep running: up for ${ran}`,
    agent: ran => `Agent at work for ${ran}`,
    first: ran => `Running for ${ran}; no earlier run on record to compare with`,
    left: (ran, usual, percent, left) => `Running for ${ran}; earlier runs took ~${usual} (${percent}% of it), about ${left} left`,
    over: (ran, usual, more) => `Running for ${ran}; earlier runs took ~${usual}, this one is ${more} longer`,
    wrong: why => `Looks wrong: ${why}`,
    silent: span => `no new output for ${span}`,
    suspicious: 'the watcher found it suspicious',
    now: status => `Now: ${status}`,
    ended: ran => `Ended well after ${ran}`,
    stopped: ran => `Stopped after ${ran}`,
    failed: (ran, detail) => `Failed after ${ran}${inBrackets(detail)}`,
  },
  ru: {
    about: 'task-watch: что сейчас делают фоновые команды и агенты',
    service: ran => `Сервис, должен работать постоянно: запущен ${ran}`,
    agent: ran => `Агент работает ${ran}`,
    first: ran => `Идёт ${ran}; прошлых запусков нет, сравнить не с чем`,
    left: (ran, usual, percent, left) => `Идёт ${ran}; раньше занимало ~${usual} (прошло ${percent}%), осталось около ${left}`,
    over: (ran, usual, more) => `Идёт ${ran}; раньше занимало ~${usual}, сейчас на ${more} дольше`,
    wrong: why => `Похоже на проблему: ${why}`,
    silent: span => `нет нового вывода ${span}`,
    suspicious: 'наблюдатель счёл это подозрительным',
    now: status => `Сейчас: ${status}`,
    ended: ran => `Завершено успешно за ${ran}`,
    stopped: ran => `Остановлено через ${ran}`,
    failed: (ran, detail) => `Ошибка через ${ran}${inBrackets(detail)}`,
  },
  uk: {
    about: 'task-watch: що зараз роблять фонові команди й агенти',
    service: ran => `Сервіс, має працювати постійно: запущений ${ran}`,
    agent: ran => `Агент працює ${ran}`,
    first: ran => `Триває ${ran}; попередніх запусків немає, порівняти ні з чим`,
    left: (ran, usual, percent, left) => `Триває ${ran}; раніше займало ~${usual} (минуло ${percent}%), залишилося близько ${left}`,
    over: (ran, usual, more) => `Триває ${ran}; раніше займало ~${usual}, зараз на ${more} довше`,
    wrong: why => `Схоже на проблему: ${why}`,
    silent: span => `немає нового виводу ${span}`,
    suspicious: 'спостерігач вважає це підозрілим',
    now: status => `Зараз: ${status}`,
    ended: ran => `Завершено успішно за ${ran}`,
    stopped: ran => `Зупинено через ${ran}`,
    failed: (ran, detail) => `Помилка через ${ran}${inBrackets(detail)}`,
  },
}

// The `language` option as a person writes it: a name in English or its own,
// or a code; `auto` goes by the messages.
export const wordsFor = (option: string, samples: readonly string[]): Words => {
  const name = option.toLowerCase()

  if (name === 'auto') {
    return WORDS[languageOf(samples)]
  }

  return /^(ru\b|russian|рус)/.test(name) ? WORDS.ru : /^(uk\b|ukrainian|укр)/.test(name) ? WORDS.uk : WORDS.en
}
