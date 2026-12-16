# claude-mods

[English](#english) · [Русский](#русский)

## English

A marketplace of plugins for [Claude Code](https://code.claude.com). They make working with it easier and clearer to see.

They work in Claude Code Desktop (local sessions) and in the terminal. The language of their tooltips follows your messages by itself.

### message-band

**Why:** to keep your own messages at hand.

Desktop:

![message-band in the desktop app](plugins/message-band/docs/desktop.png)

Terminal:

![message-band in a terminal](plugins/message-band/docs/terminal.png)

- 💬 a menu of quick messages in your language; you can set your own list
- 📁 drafts: set a thought aside without sending it to Claude, and put it back in the prompt box with one press
  - to save one: the 📁 button, or `\` at the end of a message (in a terminal, `\` and a space)
  - pictures are kept along with the text
  - drafts outlive a restart and `/clear`
- 📌 your last message and when you sent it; a click opens it whole, with the two before it
- in a terminal, reach the buttons with Ctrl+X, then Tab, the arrows and Enter

### usage-band

**Why:** to see how much context and how much of your limits is left.

Desktop:

![usage-band in the desktop app](plugins/usage-band/docs/desktop.png)

Terminal:

![usage-band in a terminal](plugins/usage-band/docs/terminal.png)

- how full the context is, and where auto-compact starts
- the 5-hour and weekly limits: use, pace, time until the reset
- the cache's share of the last turn
- whether the session is at work, and how many agents and commands run in the background

### task-watch

**Why:** not to have to ask how background work is going.

Desktop:

![task-watch in the desktop app](plugins/task-watch/docs/desktop.png)

Terminal:

![task-watch in a terminal](plugins/task-watch/docs/terminal.png)

- a row for each background command and agent: what it is doing now, in your language
- progress and time left, by the command's earlier runs
- a warning when work is stuck or going wrong, and a signal to Claude to look into it
- the outcome: done, failed or stopped

### Install

In a terminal; you need not install them all:

```
claude plugin marketplace add perky-team/claude-mods

claude plugin install message-band@perky-team
claude plugin install usage-band@perky-team
claude plugin install task-watch@perky-team
```

### Update

```
claude plugin update message-band@perky-team
claude plugin update usage-band@perky-team
claude plugin update task-watch@perky-team
```

After an install or an update, send `/reload-plugins` in an open session.

Needs Claude Code 2.1.333 or later. `message-band` and `task-watch` make small requests to Haiku, which count toward your limit.

[For developers](CONTRIBUTING.md) · [MIT](LICENSE)

## Русский

Маркетплейс плагинов для [Claude Code](https://code.claude.com). Они делают работу с ним удобнее и нагляднее.

Работают в Claude Code Desktop (локальные сессии) и в терминале. Язык подсказок определяется сам, по вашим сообщениям.

### message-band

**Зачем:** держать под рукой свои сообщения.

Десктоп:

![message-band в десктопе](plugins/message-band/docs/desktop.png)

Терминал:

![message-band в терминале](plugins/message-band/docs/terminal.png)

- 💬 меню быстрых сообщений на вашем языке, набор можно задать свой
- 📁 черновики: отложите мысль, не отправляя её Claude, и верните в поле ввода одним нажатием
  - сохранить: кнопка 📁 или `\` в конце сообщения (в терминале `\` и пробел)
  - вместе с текстом сохраняются и картинки
  - черновики не пропадают после перезапуска и `/clear`
- 📌 последнее сообщение и время отправки, по клику целиком и с двумя предыдущими
- в терминале к кнопкам ведёт Ctrl+X, затем Tab, стрелки и Enter

### usage-band

**Зачем:** видеть, сколько осталось контекста и лимитов.

Десктоп:

![usage-band в десктопе](plugins/usage-band/docs/desktop.png)

Терминал:

![usage-band в терминале](plugins/usage-band/docs/terminal.png)

- заполнение контекста и точка автосжатия
- лимиты на 5 часов и неделю: расход, темп, время до сброса
- доля кэша в последнем ходе
- работает ли сессия, сколько агентов и команд в фоне

### task-watch

**Зачем:** не спрашивать, как дела у фоновых задач.

Десктоп:

![task-watch в десктопе](plugins/task-watch/docs/desktop.png)

Терминал:

![task-watch в терминале](plugins/task-watch/docs/terminal.png)

- строка на каждую фоновую команду и агента: что делает сейчас, на вашем языке
- прогресс и остаток времени по прошлым запускам команды
- предупреждение, если задача зависла или идёт не так, и сигнал Claude разобраться
- итог: успех, ошибка или остановка

### Установка

В терминале; можно поставить не все:

```
claude plugin marketplace add perky-team/claude-mods

claude plugin install message-band@perky-team
claude plugin install usage-band@perky-team
claude plugin install task-watch@perky-team
```

### Обновление

```
claude plugin update message-band@perky-team
claude plugin update usage-band@perky-team
claude plugin update task-watch@perky-team
```

После установки или обновления отправьте `/reload-plugins` в открытой сессии.

Нужен Claude Code 2.1.333 или новее. `message-band` и `task-watch` делают небольшие запросы к Haiku, они идут в ваш лимит.

[Для разработчиков](CONTRIBUTING.md) · [MIT](LICENSE)
