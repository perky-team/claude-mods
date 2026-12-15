# task-watch

![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![Claude Code 2.1.319+](https://img.shields.io/badge/Claude%20Code-2.1.319%2B-d97757)

A Claude Code mod that keeps an eye on long work in the background, so you do not have to ask how it is going, and the session does not have to wake itself to tell you.

While a background command or an agent runs, a row above the prompt says what each one is doing. A command that ran before gets a bar against its usual time, with the time left:

```
▸ ███41%░░░░ e2e part 4 · 11m / ~27m · ⏳16m · 3 of 8 suites passed
◆ Vite dev server · 1h 20m · ready on :5173
▸ code review · 4m · reading register.tsx
```

A small model writes the line of each piece of work every few minutes, in the language you write in. When the work looks stuck or wrong, its row turns into a warning and the main model is woken to deal with it:

```
⚠ ███41%░░░░ e2e part 4 · 11m / ~27m · ⏳16m — ⏸ 11m
```

When the work ends, its row says how it ended, and a minute later it is gone:

```
✓ e2e part 4 · 26m
✗ e2e part 4 · 26m · exit 1
■ deploy · 2m
```

In Claude Code Desktop the mark and the bar are a small picture: rest the pointer on it to read what the row's figures mean, then the command and the last lines of its output:

```
Running for 11m; earlier runs took ~27m (41% of it), about 16m left
Now: 3 of 8 suites passed
$ npx playwright test --project=part4
✓ cart.spec.ts (1m 3s)
▸ payment.spec.ts …
```

The tooltip is in English, as the mod writes it; the row's own words come from the watcher model, in your language.

| Mark | Means |
| --- | --- |
| `▸` | Running |
| `◆` | A service: a dev server, a watcher, meant to keep running |
| `⚠` | Looks stuck or wrong; the main model was woken |
| `✓` | Ended well |
| `✗` | Failed, with its exit code where the engine gives one; the engine's own word for a failure with no code is in the tooltip |
| `■` | Stopped |

The row has no words of the mod's own: `/ ~27m` is the usual time, `⏳16m` the time left by it, `+3m` the time past it, `⏸ 11m` how long the output has been silent.

- [How it works](#how-it-works)
- [Install](#install)
- [Options](#options)
- [What it costs](#what-it-costs)
- [What leaves your machine](#what-leaves-your-machine)
- [Where it works](#where-it-works)
- [Limits](#limits)
- [Troubleshooting](#troubleshooting)
- [Development](#development)

## How it works

```
a command goes to the background, or an agent starts
        │
        ▼
   the row appears with the work's name
        │
   20 seconds later, then every 5 minutes while it runs
        │
        ├─ the mod collects the facts: what runs and for how long, how long
        │  earlier runs took, the end of the output, when it last changed
        │
        ├─ the watcher model ──► one line of status in the row
        │                   └──► a verdict: ok, or suspect with a reason
        │
        └─ suspect, or a task's output silent for 10 minutes
                  ──► that work's row turns into a warning (each piece of work
                      that looks wrong gets its own)
                  ──► the main model gets a message with the facts and takes a turn,
                      once for this state of the work, one piece of work a look
                  ──► fine after all? the main model calls `acknowledge`,
                      and the watch stays quiet until the output moves again
        │
   the work ends ──► the row says how long it took, then goes
```

What the mod follows:

- Commands the main session sends to the background with the Bash tool, or moves there with ctrl+b. The mod learns of them after the call, so it never stands in the way of the move. A plain `sleep` is taken for a pacing timer and left alone.
- Subagents and teammates the main session started, while the engine lists them as pending, running or waiting. An agent that handed its report back is shown as ended even while background work of its own keeps it listed as waiting; it is followed again only when a turn of its own starts. A teammate idle between turns shows as ended until its next turn.

How the watcher knows what is normal:

- **Earlier runs.** The mod records how long each command took when it finished well, and keeps the last five runs. The record is shared by all your sessions. A command that ran before is compared with its own runs; one that never did, with similar commands whose numbers alone differ, and the watcher is told that their size may differ.
- **The output itself.** Errors, a step that repeats, a retry loop: the watcher reads the end of the output and judges it.
- **Silence.** Whatever the watcher says, a task whose output has not changed for the stall time wakes the main model.

### Tasks and services

Some work should end: a build, a test run, a deploy. Some is meant to keep running until it is stopped, and to be quiet while nothing happens: a dev server, a file watcher, a log follower. The watch tells them apart by the command (`vite`, `npm run dev`, `next dev`, `uvicorn`, `--watch`, `tail -f`, `docker compose up` without `-d`, and the like), and the watcher model can name a service the command did not give away.

A service is never raised for silence, only for errors in its output. While its output does not move, the watcher model is not asked about it at all, and the row shows its name and how long it runs:

```
◆ Vite dev server · 1h 20m · ready on :5173
```

### One wake-up, and an answer back

The main model is woken over a piece of work once for one state of it: not again until its output has changed since. The wake-up is three short lines, the facts and what to do:

```
⚠ task-watch · bz2atc6pn · Run the full e2e set for part 4
silent 11m · running 11m of usual ~27m
→ check it: wait, fix or stop · fine? mcp__task-watch__acknowledge with id: "bz2atc6pn" (service: true if it should keep running)
```

When it finds the work fine, it answers the watch with the `acknowledge` tool, and the watch stays quiet about it until its output shows something new. How to answer a wake-up is in the tool's own description; nothing is added to the system prompt or to any rules.

## Install

```
claude plugin marketplace add perky-team/claude-mods
claude plugin install task-watch@perky-team
```

Or at the prompt of a terminal session:

```
/plugin install task-watch --marketplace perky-team/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `perky-team/claude-mods`, then Add plugin.

Update, then run `/reload-plugins` in the session, or restart it:

```
claude plugin update task-watch@perky-team
```

To have updates come by themselves, turn on auto-update for the marketplace, once on each computer: in a terminal session run `/plugin`, open Marketplaces, pick `perky-team` and enable auto-update. Auto-update is off for every marketplace but Anthropic's own, and only you can turn it on.

Remove:

```
claude plugin uninstall task-watch@perky-team
```

## Options

Set them on the screen the install shows, or later in the plugin's configuration.

| Option | Default | What it does |
| --- | --- | --- |
| Check every (minutes) | `5` | How often the work is looked at and the line rewritten; one minute at the least |
| Watcher model | `haiku` | The model that writes the line and judges the work: an alias or a full model id |
| Silence that counts as stuck (minutes) | `10` | A command whose output has not changed for this long wakes the main model |
| Status language | `auto` | `auto` follows the language of your own messages in the session; or name one, such as `English` |
| Wake the main model | on | Off, a warning stays in the row and no message is sent |

## What it costs

Every look is one request to the watcher model: a few thousand input tokens at most, and a reply capped at 200 tokens plus 150 for each piece of work, at most 1,500. A watcher that does not answer within a minute is given up on for that look. With the defaults that is twelve small requests an hour while a task or an agent runs, and none for a service whose output does not move. They are billed to the session's own credentials and count toward the same limits as the rest of your use.

A wake-up costs a turn of the main model. It happens only on a warning.

## What leaves your machine

To write the line, the mod sends the watcher model, through your own Claude Code session:

- the name and the command line of each background command, cut to 300 characters;
- the last 2,500 characters of its output;
- the last words of each agent, cut to 800 characters, its last eight tool calls (the tool and the file, command or pattern it acted on, cut to 80 characters), and how long ago its token count last grew;
- with the language set to `auto`, the first 40 characters of up to five of your latest messages, as a sample of the language.

If the output of your commands may hold secrets, they are in what is sent. Nothing goes anywhere else, and nothing is sent while no work is in the background.

## Where it works

| Where | Works |
| --- | --- |
| Claude Code Desktop, local sessions of the Code tab | Yes |
| Terminal | Yes |
| Mobile app | No: a phone viewing a Desktop session over Remote Control is not a surface mods draw on (measured) |
| VS Code chat panel | The watch runs and can wake the main model, but the editor draws no row above the prompt |
| Cloud sessions, WSL sessions of the desktop app | No: plugins do not load there |

Requires Claude Code 2.1.319 or later.

## Limits

- The watcher sees the facts the mod collects, not the whole session. It can raise a false alarm, which costs one turn of the main model, or miss a problem; the stall time is the backstop.
- A first run has no record to compare with: "longer than usual" starts with the second.
- The first run of a command is compared with similar commands whose numbers differ (`build --shards 42` with `build --shards 8`); from its second run on, with its own.
- A task that is quiet for a long time by design, such as a big download with no progress output, still looks stuck once. The main model can then call it fine with `acknowledge`; raise the stall time if such work is common.
- The wake-up starts a turn once the session is idle. If the main model is in the middle of a long turn of its own, the message waits for that turn to end.
- Commands started by a subagent are not followed, only the main session's own; nor are agents another agent or another mod started.
- An agent has no output file: it is never raised for silence, only on the watcher's verdict, and after `acknowledge` again only once its last words change.
- An output file past one megabyte is judged by its age alone: its end is not read.
- After the session restarts, work that died with it may stay in the row until a look finds its agents gone; a dead command is dropped only by the engine's notice.

## Troubleshooting

**No row appears when a command goes to the background.**

- Check that the mod is installed and enabled: `claude plugin list` should show `task-watch@perky-team` as enabled.
- A session that was open before the install needs `/reload-plugins`, or a restart.
- The band above the prompt can be collapsed: click `[-]` beside it, or press ctrl+x ctrl+a.
- Only commands run with the Bash tool in the background are followed; a plain `sleep` is not.

**A row shows only the name and the time, with no line on what the work is doing.**

- The watcher model did not answer, or answered in another shape. Run the session with `claude --debug` to read why: the mod writes the reason to the debug log.
- Check the model named in the options: an alias your account cannot use is refused.

**The line is in the wrong language.**

- With `auto`, the language is taken from your five latest messages in the session, their quotes, code and links left out; in a new session, from the last ones before. One message in another language does not turn it.
- Until the first look, twenty seconds after the work starts, the row shows the name the session gave the work, which may be in English. After it, the watcher's own name for it, in your language.
- Set the option to a language by name to fix it for good.

## Development

```
claude plugin validate plugins/task-watch
claude plugin test plugins/task-watch
```

To run the mod from this folder while changing it:

```
claude --plugin-dir plugins/task-watch
```

The code is four files under `hooks/`: `logic.ts` holds the arithmetic and the text and never touches the engine, `draw.ts` says what each row shows and draws the desktop's picture, `watch.ts` does the work through the engine, `register.tsx` hooks the events and draws the rows.

See [CHANGELOG.md](CHANGELOG.md) for the history of versions.

## License

[MIT](../../LICENSE)
