# last-ask

![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![Claude Code 2.1.329+](https://img.shields.io/badge/Claude%20Code-2.1.329%2B-d97757)

A Claude Code mod for coming back to a session: it keeps your last message in a row above the prompt, so you see what you asked for without scrolling up to find it.

```
📌 14:32 · add a retry to the upload and cover it with a test
```

A click on 📌 opens the row: your message whole (up to 2,000 characters), the two before it, as the last one is often just "yes, do it", and the start of Claude's last answer.

```
   14:05 · why does the upload fail on slow networks?
   14:20 · is a retry enough?
📌 14:32 · add a retry to the upload and cover it with a test.
   Keep the limit at three.

   ✳ Done: the upload now retries three times, with a pause that doubles…
```

A second click, or your next message, closes it. The time is when you sent the message, with the date when that was not today. It is not an age ("2 hours ago"), so the row does not change by itself while you read.

## What counts as your message

| Shown | Not shown |
| --- | --- |
| What you typed, also while Claude was at work | Slash commands, such as `/compact` |
| What you sent from your phone over Remote Control | Notices of background work, messages of other sessions |
| A quick message of [usage-band](../usage-band), sent as yours | Messages another mod sends on its own |
| A picture, as 🖼 | Answers you pick in Claude's question dialogs |

What the app wraps around a message, and the lines you quote in a reply, are left out of the row.

## How it works

When a session opens, the mod reads the last messages from the end of the session's own transcript file on your computer, so a session from before the mod was installed shows its last message too. It looks back through the last 32 MB of the file at the most. After that it listens to the messages as you send them.

It asks no model, so it costs nothing, and sends nothing anywhere.

## Install

```
claude plugin marketplace add perky-team/claude-mods
claude plugin install last-ask@perky-team
```

Or at the prompt of a terminal session:

```
/plugin install last-ask --marketplace perky-team/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `perky-team/claude-mods`, then Add plugin.

A session that is already open picks it up after `/reload-plugins`.

Update, then run `/reload-plugins` in the session, or restart it:

```
claude plugin update last-ask@perky-team
```

Remove:

```
claude plugin uninstall last-ask@perky-team
```

## Where it works

| Where | Works |
| --- | --- |
| Claude Code Desktop, local sessions of the Code tab | Yes |
| Terminal | Covered by the tests, not tried by hand |
| Mobile app, VS Code chat panel | No: they draw no row above the prompt |
| Cloud sessions, WSL sessions of the desktop app | No: plugins do not load there |

Requires Claude Code 2.1.329 or later, the oldest version it was tested with.

## Development

```
claude plugin validate plugins/last-ask
claude plugin test plugins/last-ask
```

## License

[MIT](../../LICENSE)
