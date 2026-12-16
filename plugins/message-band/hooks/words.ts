// What the mod says itself, in the language the person writes in.
import type { EngineInterface } from 'claude-code'

import { languageOf } from './language'
import type { Language } from './language'
import { readSamples } from './samples'

export type Words = {
  // What the row is, for the tooltip of its mark.
  about: string
  saved: string
  lost: (count: number) => string
  notKept: string
  emptyBox: string
  notPutBack: (why: string) => string
  notTaken: (why: string) => string
  sent: (text: string) => string
  notSent: (why: string) => string
  notRun: (why: string) => string
  willRun: (command: string) => string
  compactQueued: string
  compactRuns: string
  notCompacted: (why: string) => string
}

export const WORDS: Record<Language, Words> = {
  en: {
    about: 'message-band: your last message, drafts and quick messages',
    saved: 'Saved for later',
    lost: count => `attachments that could not be kept: ${count}`,
    notKept: 'The drafts could not be written to disk: they are kept until this session closes',
    emptyBox: 'The prompt box is empty: nothing to set aside',
    notPutBack: why => `The prompt box did not take the draft: ${why}`,
    notTaken: why => `The draft was left in the prompt box: ${why}`,
    sent: text => `Sent: ${text}`,
    notSent: why => `Not sent: ${why}`,
    notRun: why => `Not run: ${why}`,
    willRun: command => `${command} will run when this turn ends`,
    compactQueued: 'Compaction will run when this turn ends',
    compactRuns: 'Compacting the conversation…',
    notCompacted: why => `Not compacted: ${why}`,
  },
  ru: {
    about: 'message-band: ваше последнее сообщение, черновики и быстрые сообщения',
    saved: 'Сохранено на потом',
    lost: count => `не удалось сохранить вложений: ${count}`,
    notKept: 'Черновики не записались на диск: они сохранятся только до закрытия сессии',
    emptyBox: 'Поле ввода пустое: откладывать нечего',
    notPutBack: why => `Черновик не вставился в поле ввода: ${why}`,
    notTaken: why => `Черновик остался в поле ввода: ${why}`,
    sent: text => `Отправлено: ${text}`,
    notSent: why => `Не отправлено: ${why}`,
    notRun: why => `Не выполнено: ${why}`,
    willRun: command => `${command} выполнится, когда закончится этот ход`,
    compactQueued: 'Сжатие начнётся, когда закончится этот ход',
    compactRuns: 'Разговор сжимается…',
    notCompacted: why => `Не сжато: ${why}`,
  },
  uk: {
    about: 'message-band: ваше останнє повідомлення, чернетки та швидкі повідомлення',
    saved: 'Збережено на потім',
    lost: count => `не вдалося зберегти вкладень: ${count}`,
    notKept: 'Чернетки не записалися на диск: вони збережуться лише до закриття сесії',
    emptyBox: 'Поле введення порожнє: відкладати нічого',
    notPutBack: why => `Чернетка не вставилася в поле введення: ${why}`,
    notTaken: why => `Чернетка залишилася в полі введення: ${why}`,
    sent: text => `Надіслано: ${text}`,
    notSent: why => `Не надіслано: ${why}`,
    notRun: why => `Не виконано: ${why}`,
    willRun: command => `${command} виконається, коли закінчиться цей хід`,
    compactQueued: 'Стиснення почнеться, коли закінчиться цей хід',
    compactRuns: 'Розмова стискається…',
    notCompacted: why => `Не стиснуто: ${why}`,
  },
}

export async function readLanguage($: EngineInterface): Promise<Language> {
  return languageOf(await readSamples($))
}

export async function wordsFor($: EngineInterface): Promise<Words> {
  return WORDS[await readLanguage($)]
}
