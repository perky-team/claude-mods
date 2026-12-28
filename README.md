# claude-mods

A marketplace of plugins for [Claude Code](https://code.claude.com). They make working with it easier and clearer to see.

They work in Claude Code Desktop (local sessions) and in the terminal. The language of their tooltips follows your messages by itself, whatever language you write in: a small model (Haiku) translates them once and keeps the translation, so the first few seconds are in English.

## message-band

**Why:** to keep your own messages at hand.

Desktop:

![message-band in the desktop app](plugins/message-band/docs/desktop.png)

Terminal:

![message-band in a terminal](plugins/message-band/docs/terminal.png)

- 📊 💡 ▶️ quick messages in your language: "Brief status, your questions, and what to do next", "Explain it briefly and more simply", "Do it"
  - the first press shows what will be sent, a second within three seconds sends it
  - the `quickMessages` option sets your own list; a slash command such as `/compact` can be in it too
- 📁 drafts: set a thought aside without sending it to Claude, and put it back in the prompt box with one press
  - a draft holds the text alone, without pictures
  - drafts outlive a restart and `/clear`
- 📌 your last message and when you sent it; a click opens it whole, with the two before it
- point at a button, and the row says what it does
- the session's name follows the topic: every three messages Haiku looks whether it still fits, and a new one shows with your next message
  - a name you gave the session yourself stays
  - the `nameEvery` option sets how often to look; 0 turns it off
- in a terminal, reach the buttons with Ctrl+X, then Tab, the arrows and Enter

## usage-band

**Why:** to see how much context and how much of your limits is left.

Desktop:

![usage-band in the desktop app](plugins/usage-band/docs/desktop.png)

Terminal:

![usage-band in a terminal](plugins/usage-band/docs/terminal.png)

- how full the context is, and where auto-compact starts
- the 5-hour and weekly limits: use, pace (notches on the bar, its color and a figure inside it), a forecast to the reset, time until the reset or until the limit runs out; the tooltip lists the figures, with the rate that would last until the reset
- the cache's share of the last turn
- whether the session is at work, and how many agents and commands run in the background

## task-watch

**Why:** not to have to ask how background work is going.

Desktop:

![task-watch in the desktop app](plugins/task-watch/docs/desktop.png)

Terminal:

![task-watch in a terminal](plugins/task-watch/docs/terminal.png)

- a row for each background command and agent: what it is doing now, in your language
- progress and time left, by the command's earlier runs
- a warning when work is stuck or going wrong, and a signal to Claude to look into it
  - a command that stands in a queue, waits for CI or is busy without a word is not taken for a stuck one (on Linux and WSL); after an hour of silence Claude is told once
- the outcome: done, failed or stopped
- a row too for an ordinary command Claude waits on, once it runs over 30 seconds: its time and progress by earlier runs

## Install

In a terminal; you need not install them all:

```
claude plugin marketplace add perky-team/claude-mods

claude plugin install message-band@perky-team
claude plugin install usage-band@perky-team
claude plugin install task-watch@perky-team
```

## Update

```
claude plugin update message-band@perky-team
claude plugin update usage-band@perky-team
claude plugin update task-watch@perky-team
```

After an install or an update, send `/reload-plugins` in an open session.

Needs Claude Code 2.1.333 or later. All three make small requests to Haiku, which count toward your limit.

[For developers](CONTRIBUTING.md) · [MIT](LICENSE)
