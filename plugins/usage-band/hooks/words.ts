// What the band says in its tooltips, and in the lines the mobile app opens, in
// the language the person writes in.
import type { Language } from './language'

export type Words = {
  // What the row shows, for the tooltip of its mark.
  about: string
  working: string
  done: string
  // Days, hours and minutes, as short as the language has them.
  units: { day: string; hour: string; minute: string }
  // Each limit as a title, and inside a sentence.
  fiveHour: string
  sevenDay: string
  inText: { fiveHour: string; sevenDay: string }
  resets: (at: string) => string
  readAgo: (minutes: number) => string
  notRead: string
  context: (percent: string) => string
  contextOf: (percent: string, tokens: string, window: string) => string
  contextOfPoint: (percent: string, tokens: string, point: string, window: string, ofWindow: string) => string
  ahead: (points: number) => string
  under: (points: number) => string
  even: string
  plan: (limit: string, expected: number, used: number) => string
  lasts: string
  usedUp: (span: string) => string
  runsOut: (span: string, before: string) => string
  left: (span: string, at: string, limit: string) => string
  leftColors: string
  noCache: string
  cache: (share: string, read: string, written: string, uncached: string) => string
  cacheSession: (share: string, read: string, total: string) => string
  cacheLow: string
  agents: (count: number) => string
  commands: (count: number) => string
  // The mobile app's own lines.
  howFull: string
  signs: string
}

export const WORDS: Record<Language, Words> = {
  en: {
    about: 'usage-band: how full the context is, and how much of your limits is used',
    working: 'Working',
    done: 'Done: no turn, agent or command is running',
    units: { day: 'd', hour: 'h', minute: 'm' },
    fiveHour: '5-hour limit',
    sevenDay: 'Weekly limit',
    inText: { fiveHour: '5-hour limit', sevenDay: 'weekly limit' },
    resets: at => `resets ${at}`,
    readAgo: minutes => `read ${minutes} min ago`,
    notRead: 'not read in this session yet',
    context: percent => `Context ${percent}`,
    contextOf: (percent, tokens, window) => `Context ${percent}: ${tokens} of ${window}`,
    contextOfPoint: (percent, tokens, point, window, ofWindow) =>
      `Context ${percent} of the auto-compact point: ${tokens} of ${point}\nThe model's window is ${window} (${ofWindow} used); past the mark the conversation is compacted.`,
    ahead: points => `Pace: ${points}% ahead of an even spend`,
    under: points => `Pace: ${points}% under an even spend`,
    even: 'Pace: on an even spend',
    plan: (limit, expected, used) => `Spread evenly over the window, the ${limit} would be at ${expected}% by now; it is at ${used}%.`,
    lasts: 'At this rate it lasts until the reset.',
    usedUp: span => `Used up; it frees at the reset in ${span}.`,
    runsOut: (span, before) => `At this rate it runs out in ${span}, ${before} before the reset.`,
    left: (span, at, limit) => `Resets in ${span}, at ${at}: the ${limit} starts again from 0%.`,
    leftColors: 'The time turns from red to green as the reset comes near.',
    noCache: 'Prompt cache: no turn has ended yet in this session.',
    cache: (share, read, written, uncached) =>
      `Prompt cache: ${share} of the last turn's input came from the cache (${read} read, ${written} written, ${uncached} uncached).`,
    cacheSession: (share, read, total) => `This session: ${share} (${read} of ${total} input tokens).`,
    cacheLow: 'Low means the cache lapsed (idle over 5 minutes, the model switched): the turn cost more.',
    agents: count => `Agents at work: ${count}`,
    commands: count => `Background commands: ${count}`,
    howFull: 'how full this conversation is.',
    signs: 'check: idle, turning arc: working · cylinder: prompt cache · robot: agents at work · terminal: background commands',
  },
  ru: {
    about: 'usage-band: сколько занято контекста и сколько израсходовано лимитов',
    working: 'Работает',
    done: 'Готово: ни ответ, ни агенты, ни команды не выполняются',
    units: { day: ' д', hour: ' ч', minute: ' мин' },
    fiveHour: '5-часовой лимит',
    sevenDay: 'Недельный лимит',
    inText: { fiveHour: '5-часовой лимит', sevenDay: 'недельный лимит' },
    resets: at => `сброс ${at}`,
    readAgo: minutes => `данные получены ${minutes} мин назад`,
    notRead: 'данных в этой сессии ещё не было',
    context: percent => `Контекст ${percent}`,
    contextOf: (percent, tokens, window) => `Контекст ${percent}: ${tokens} из ${window}`,
    contextOfPoint: (percent, tokens, point, window, ofWindow) =>
      `Контекст ${percent} от точки автосжатия: ${tokens} из ${point}\nОкно модели ${window} (занято ${ofWindow}); за отметкой разговор сжимается.`,
    ahead: points => `Темп: на ${points}% быстрее ровного расхода`,
    under: points => `Темп: на ${points}% медленнее ровного расхода`,
    even: 'Темп: ровный расход',
    plan: (limit, expected, used) => `При ровном расходе ${limit} был бы сейчас использован на ${expected}%, а использован на ${used}%.`,
    lasts: 'С таким темпом его хватит до сброса.',
    usedUp: span => `Израсходован полностью; освободится при сбросе через ${span}.`,
    runsOut: (span, before) => `С таким темпом он кончится через ${span}, за ${before} до сброса.`,
    left: (span, at, limit) => `Сброс через ${span}, в ${at}: ${limit} снова начнётся с 0%.`,
    leftColors: 'Чем ближе сброс, тем зеленее время.',
    noCache: 'Кэш запросов: в этой сессии ещё не закончился ни один ход.',
    cache: (share, read, written, uncached) =>
      `Кэш запросов: ${share} входа последнего хода взято из кэша (прочитано ${read}, записано ${written}, мимо кэша ${uncached}).`,
    cacheSession: (share, read, total) => `За сессию: ${share} (${read} из ${total} входных токенов).`,
    cacheLow: 'Низкая доля значит, что кэш устарел (простой больше 5 минут, смена модели): ход стоил дороже.',
    agents: count => `Агентов в работе: ${count}`,
    commands: count => `Команд в фоне: ${count}`,
    howFull: 'сколько занято в этом разговоре.',
    signs: 'галочка: свободен, дуга крутится: работает · цилиндр: кэш запросов · робот: агенты в работе · терминал: команды в фоне',
  },
  uk: {
    about: 'usage-band: скільки зайнято контексту та скільки витрачено лімітів',
    working: 'Працює',
    done: 'Готово: ні відповідь, ні агенти, ні команди не виконуються',
    units: { day: ' д', hour: ' год', minute: ' хв' },
    fiveHour: '5-годинний ліміт',
    sevenDay: 'Тижневий ліміт',
    inText: { fiveHour: '5-годинний ліміт', sevenDay: 'тижневий ліміт' },
    resets: at => `скидання ${at}`,
    readAgo: minutes => `дані отримано ${minutes} хв тому`,
    notRead: 'даних у цій сесії ще не було',
    context: percent => `Контекст ${percent}`,
    contextOf: (percent, tokens, window) => `Контекст ${percent}: ${tokens} з ${window}`,
    contextOfPoint: (percent, tokens, point, window, ofWindow) =>
      `Контекст ${percent} від точки автостиснення: ${tokens} з ${point}\nВікно моделі ${window} (зайнято ${ofWindow}); за позначкою розмова стискається.`,
    ahead: points => `Темп: на ${points}% швидше за рівні витрати`,
    under: points => `Темп: на ${points}% повільніше за рівні витрати`,
    even: 'Темп: рівні витрати',
    plan: (limit, expected, used) => `За рівних витрат ${limit} був би зараз використаний на ${expected}%, а використаний на ${used}%.`,
    lasts: 'З таким темпом його вистачить до скидання.',
    usedUp: span => `Витрачений повністю; звільниться під час скидання через ${span}.`,
    runsOut: (span, before) => `З таким темпом він закінчиться через ${span}, за ${before} до скидання.`,
    left: (span, at, limit) => `Скидання через ${span}, о ${at}: ${limit} знову почнеться з 0%.`,
    leftColors: 'Що ближче скидання, то зеленіший час.',
    noCache: 'Кеш запитів: у цій сесії ще не завершився жоден хід.',
    cache: (share, read, written, uncached) =>
      `Кеш запитів: ${share} входу останнього ходу взято з кешу (прочитано ${read}, записано ${written}, повз кеш ${uncached}).`,
    cacheSession: (share, read, total) => `За сесію: ${share} (${read} з ${total} вхідних токенів).`,
    cacheLow: 'Низька частка означає, що кеш застарів (простій понад 5 хвилин, зміна моделі): хід коштував дорожче.',
    agents: count => `Агентів у роботі: ${count}`,
    commands: count => `Команд у фоні: ${count}`,
    howFull: 'скільки зайнято в цій розмові.',
    signs: 'галочка: вільний, дуга крутиться: працює · циліндр: кеш запитів · робот: агенти в роботі · термінал: команди у фоні',
  },
}
