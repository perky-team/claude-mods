# usage-band

![License: MIT](https://img.shields.io/badge/license-MIT-blue) ![Claude Code 2.1.319+](https://img.shields.io/badge/Claude%20Code-2.1.319%2B-d97757)

A Claude Code mod that draws one row above the prompt, so the figures that decide how you spend a session are always in view: how full the context is, how much of each rate limit is used, whether you are spending faster than the limit refills, how long until it resets, and what is still running in the background.

![The usage band](docs/band.svg)

- [What the row shows](#what-the-row-shows)
- [Quick messages](#quick-messages)
- [Reading it](#reading-it)
- [Install](#install)
- [Update, disable, remove](#update-disable-remove)
- [Where it works](#where-it-works)
- [Limits](#limits)
- [Troubleshooting](#troubleshooting)
- [Development](#development)

## What the row shows

From left to right:

| Part | What it shows |
| --- | --- |
| State | A turning arc while the session works (a turn, or agents or commands in the background), a check once nothing runs; in the terminal `◌` and `✓` |
| Menu button `🗨︎` | Opens the quick messages and commands, `/compact` among them; `⏳` while a compaction waits or runs |
| Context bar | How full the context is, as the app's own indicator counts it: of the point where the conversation is compacted. The bar spans the model's whole window; a white mark stands at the auto-compact point, the track past it is hatched, and the terminal draws dots there |
| 5-hour bar | How much of the 5-hour rate limit is used |
| 5-hour pace | Use against an even plan for the 5-hour window |
| 5-hour time left | Hours and minutes until the window resets: `03:08` |
| Weekly bar | How much of the weekly rate limit is used |
| Weekly pace | Use against an even plan for the week |
| Weekly time left | Days, hours and minutes until the week resets: `2:07:15` |
| Prompt cache `⛁` | The share of the last turn's input the prompt cache served; `—` before the first turn |
| Agents | How many subagents and teammates are still at work |
| Commands | How many commands the session sent to the background are still running |

The menu button opens a row of buttons under the bars, see [Quick messages](#quick-messages).

Each bar carries its percent in the middle, so the row is no wider for it: dark over the filled part, in the bar's color over the empty part. In the terminal the figure takes the bar's middle cells (`███42%░░░░`), drawn inverse over the fill.

In Claude Code Desktop, rest the pointer on a part of the row to read its exact figure: `Context 38%`, `5-hour limit 46% · resets 22:40 22.11`, `Weekly limit 61% · resets 07:00 25.11`, `Agents at work: 0`, `Background commands: 0`. The reset is given as the local time and date. The pace badge explains itself: `Pace: 12% ahead of an even spend`, the figure an even spend would be at by now against the real one, and, when the use runs ahead, `At this rate it runs out in 1h 20m, 1h 40m before the reset.` The time left gives the reset and says the limit then starts again from 0%.

### Colors

| Part | Green | Amber | Red |
| --- | --- | --- | --- |
| Bars | under 70% | from 70% | from 90% (by the figure as written: 69.5% reads `70%` and is amber) |
| Pace | at or behind the plan | 1 to 9 points ahead | 10 points ahead or more |
| Prompt cache | from 80% | from 50% | under 50% |
| Time left | the reset is near | half the window is left | the whole window is ahead |

In Claude Code Desktop and the mobile app the time left is colored in proportion, with no steps: every shade between the three stands for a share of the window still ahead. The terminal draws it in the theme's three colors instead: green in the last third of the window, amber in the middle third, red in the first. Every terminal color is a key of your theme (the counts in its blue `suggestion`), not a fixed one.

Under a light color scheme every color is drawn a shade darker, so it stays readable on a light ground; the pictures on this page switch the same way with your own scheme.

The prompt cache figure counts the main conversation's turns only, not those of agents. Its tooltip gives the last turn's tokens read from the cache, written to it and sent uncached, and the share over the whole session. Most of a turn's input is the conversation so far, which the cache holds, so the figure is high while the cache lives; it drops when the cache lapsed (Claude idle for over five minutes, the model switched) and that turn cost more. The first turn of a session writes the cache and reads little, so it is low by nature.

The agents mark, a robot head, and the commands mark, a terminal window, are grey at zero and blue while any is at work. A command is counted once its call has answered that it runs in the background, whether Claude sent it there or you moved it there with Ctrl+B; the mod reads that from the engine's PostToolUse event and does not hook the Bash call itself, so Ctrl+B keeps working. A `sleep` the session starts as a pacing timer is not counted, nor a command a subagent started.

### Pace

An even plan spends a limit at a steady rate over its window: all of the weekly limit over seven days, all of the 5-hour limit over five hours. The pace is what you have used, less what that plan would have used by now, in percentage points.

- `▲ +14%`: you are 14 points ahead of the plan. Keep this up and the limit runs out before the reset.
- `▼ −8%`: you are 8 points behind the plan, with room to spare.
- `= 0%`: you are on the plan.

## Quick messages

A press on `🗨︎` opens the menu, a press on a button of it sends that message and closes the menu; a second press on `🗨︎` closes it with nothing sent.

```
🗨︎  ███42%░░░░ …
[ 📦 Compact ] [ 📊 Status ] [ 🧭 What's next ] [ ❓ Ask me ] [ 💡 Simpler ] [ 🚀 Release ]
```

| Button | What it sends |
| --- | --- |
| 📦 Compact | `/compact` |
| 📊 Status | Brief status |
| 🧭 What's next | What's next? |
| ❓ Ask me | Ask me questions if you have any |
| 💡 Simpler | Explain it more simply |
| 🚀 Release | Make the release |

**Language.** The names and the messages are shown and sent in the language you write in: a small model (Haiku) translates them, the icons and the commands stay. The last translation is kept, so the next session opens with it.

**While Claude works.** A message goes into the running turn, and Claude usually answers it after the tool call at hand, then goes on. It reaches Claude as a note from this mod that quotes your message. Where Claude does not answer it in the chat, the mod sends it again as your own message once the turn ends. A slash command waits for the turn to end; for `/compact` the button shows `⏳` until it has run.

### Your own set

The option **Quick messages** holds the whole set: `icon name = message`, with a semicolon between the entries.

```
📦 Compact = /compact; 📊 Status = Brief status; 🔁 Again = Run the tests again; 🔍 = Audit the last change
```

- The icon is an emoji before the name, and may be left out. An icon alone makes the narrowest button.
- A message with no name is its own name. A name is cut at 30 characters, a message at 300.
- A message that starts with `/` is a command, run as you would type it.
- The equals sign needs a space on both sides.
- A set of your own takes the place of the standard one, so an update that adds a button does not change it.
- A long set wraps onto more rows, under the bars.
- An empty option takes the menu and its button away.

Set it on the plugin's configuration screen, or from a shell, then run `/reload-plugins` in the session:

```
echo '{"quickMessages": "📦 Compact = /compact; 🔁 Again = Run the tests again"}' | claude plugin configure usage-band@perky-team --values-stdin
```

### What it costs and what it sends

To translate the menu, the mod sends Haiku, through your own Claude Code session, the first 40 characters of up to five of your latest messages (quotes, code and links left out) and the texts of the menu. That is one short request when a session starts, one when you change to another alphabet, and one after every ten messages of yours. They count toward the same limits as the rest of your use. A set of commands alone, or an empty one, sends nothing. The rest of the row makes no requests.

## Reading it

A quiet day. Everything is green, both paces are behind the plan: nothing to watch.

![Low use, behind the plan](docs/state-calm.svg)

Spending too fast. The 5-hour limit is at 92% with an hour and a half to go, and the week is 22 points ahead of the plan: slow down, or the limits end before they reset.

![High use, ahead of the plan](docs/state-fast.svg)

Near the reset, work in the background. The weekly limit is almost used up, but it resets in five hours and the pace is on the plan; three agents and one command are still running.

![Near the reset, three agents and one command at work](docs/state-agents.svg)

## Install

From a shell:

```
claude plugin marketplace add perky-team/claude-mods
claude plugin install usage-band@perky-team
```

Or at the prompt of a terminal session:

```
/plugin install usage-band --marketplace perky-team/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `perky-team/claude-mods`, then Add plugin.

Installed at the user scope, the mod loads in every session started after that. A session that is already open picks it up after `/reload-plugins`.

## Update, disable, remove

Update to the latest version, then run `/reload-plugins` in the session, or restart it:

```
claude plugin update usage-band@perky-team
```

To have updates come by themselves, turn on auto-update for the marketplace, once on each computer: in a terminal session run `/plugin`, open Marketplaces, pick `perky-team` and enable auto-update. Auto-update is off for every marketplace but Anthropic's own, and only you can turn it on.

Switch the mod off and on again without removing it:

```
claude plugin disable usage-band@perky-team
claude plugin enable usage-band@perky-team
```

Remove it:

```
claude plugin uninstall usage-band@perky-team
```

## Where it works

| Where | Works | How it draws |
| --- | --- | --- |
| Claude Code Desktop, local sessions of the Code tab | Yes | One SVG picture with tooltips; darker colors under a light color scheme |
| Terminal | Yes | One line of text glyphs in the theme's colors |
| Claude mobile app (iOS, Android) | No, today | The mod has a phone layout: a row for each meter with its name (`ctx`, `5h`, `7d`), and `ⓘ` opens what each part means, since a phone has no tooltips. But a phone that views a Desktop session over Remote Control is not a surface of the mod: measured, only `desktop` was attached to such a session, so nothing shows on the phone |
| VS Code chat panel | No | The mod runs, but the editor draws no row above the prompt |
| Cloud sessions, WSL sessions of the desktop app | No | Plugins do not load there |

Requires Claude Code 2.1.319 or later.

## Limits

- Rate limits come from the last API response. Without a subscription there are none, and the limit bars stay empty.
- The context fill appears after the first response of a session, and again after a compaction.
- The limits are the account's, shared by every session; the context is the session's own.
- The limits come with Claude's responses, not from the account itself: a mod has no way to ask the account. Each session leaves the newest reading in the mod's store and takes the newest one from there every 30 seconds, so every open session shows the same figures. The engine hands a mod a whole percent with the fraction dropped, while the app's usage panel rounds up, so the row takes a whole percent one point up to read as the panel does; at a share that is exactly whole it is one point high.
- Limits no session has read for five minutes are drawn faded: whatever was spent since, in a session without the mod or in claude.ai, is not in them. In Claude Code Desktop the pointer on a limit tells how long ago it was read.
- A session that starts holds the limits of its last response from before (a resume, say), of no known age. Unless the store has a reading, they are drawn faded, and the pointer says they were not read in this session yet, until the first response brings new ones.
- A reading with neither the 5-hour nor the weekly window (a spend limit alone) leaves the limits as they were. A shared reading that lacks one window keeps the session's own for it.
- A window whose reset has passed is drawn empty, with no pace and no time left, until the next response brings a new reading.
- In the first minutes of a new 5-hour window the pace swings widely: a few points of use against almost no time passed.
- Per-model limits are not reported to mods, so none is shown.
- A background command is counted from its start to the engine's notice that it ended, or a TaskStop. A session resumed after its commands died may keep counting them until it is cleared.
- `/clear` starts the prompt cache figure and the context bar over: the new conversation has had no turn yet.
- A bar with 1% to 14% used draws at the same short width: a narrower fill would not keep its round caps.

The row is redrawn after every turn and every 30 seconds.

## Troubleshooting

**The row is not there.**

- Check that the mod is installed and enabled: `claude plugin list` should show `usage-band@perky-team` as enabled.
- A session that was open before the install needs `/reload-plugins`, or a restart.
- The band above the prompt can be collapsed: click `[-]` beside it, or press ctrl+x ctrl+a, to bring it back.
- Check the Claude Code version: `claude --version` should print 2.1.319 or later.

**The bars are empty.**

- In a new session they fill after the first response.
- Without a subscription the limit bars stay empty; the context bar still fills.

**An update changed nothing.**

- An update applies after `/reload-plugins`, or when the session restarts.
- The desktop app offers an update only once its copy of the catalog is fresh: run `claude plugin update usage-band@perky-team` in a shell, which refreshes it first, or turn on auto-update as above.

**The menu is in the wrong language.**

- It follows your own messages, and one shorter than eight letters says too little to go by. It is looked at again at a change of alphabet, and after every ten messages of yours.

## Development

```
claude plugin validate plugins/usage-band
claude plugin test plugins/usage-band
```

To run the mod from this folder while changing it:

```
claude --plugin-dir plugins/usage-band
```

The code is four files under `hooks/`: `format.ts` holds the arithmetic and the text, `quick.ts` the quick messages, `svg.ts` draws the picture, `register.tsx` hooks the engine's events and returns the row. The pictures in `docs/` are drawn by `svg.ts` itself on sample figures: after a change to the picture, run this from `plugins/usage-band` (Node 23.6 or later, which runs TypeScript as it is):

```
node scripts/pictures.ts
```

The pictures show the activity mark, the meters and the notes. The menu button is a native button of the app, not part of the SVG, so they leave it out.

See [CHANGELOG.md](CHANGELOG.md) for the history of versions.

## License

[MIT](../../LICENSE)
