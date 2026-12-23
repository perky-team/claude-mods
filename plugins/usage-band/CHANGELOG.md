# Changelog

All notable changes to this plugin are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## 2.6.1 - 2026-12-23

### Changed

- The tooltip of the prompt cache is a list of facts, as those of the bars are.

### Fixed

- In the desktop app a line of a tooltip no longer climbs to the one before it at a hyphen, a slash, an ideograph or an emoji.

## 2.6.0 - 2026-12-22

### Added

- In the desktop app a thin pale line stands between the rows of two mods, so it is plain where one ends. A mod alone has none, nor do a terminal and a phone.

## 2.5.2 - 2026-12-22

### Fixed

- In the desktop app the last fact of a tooltip no longer joins the line before it: the tooltip dropped the blanks that kept them apart. What is left of a long fact keeps a line of its own too.

## 2.5.1 - 2026-12-22

### Fixed

- In the desktop app each fact of a tooltip stands on a line of its own. The app turns line breaks in a picture's tooltip into spaces, so the list ran together in one paragraph.

## 2.5.0 - 2026-12-22

### Changed

- A bar's tooltip is a list of facts, the same anywhere on the bar. A limit tells what is used and left, the pace against an even spend, when it runs out at this rate (in how long, the time and date, how long before the reset) or how much is used by the reset, the rate that would last until the reset beside the rate so far (an hour, or a day for the week), and the reset with its time and date. The pace and the time inside the bar no longer have tooltips of their own.
- The context's tooltip is a list too, with the tokens left until the conversation is compacted.
- What the notches, the faint run and the color mean is told on the phone's explanation, once, and no longer in the tooltip.

## 2.4.0 - 2026-12-21

### Changed

- No warning sign before a run-out time: the time alone, in red, says it.
- The time to the reset is drawn plain, as the percent and the pace, in the picture and in a terminal. It went from red to green as the reset came near, so a fresh window read as red as a limit that runs out; red is now kept for that.

### Fixed

- The pace is reckoned from the middle of the point the engine reports (50 stands for 50 to 51, so 50.5), not from the panel's figure one up: spending evenly no longer reads as running out.
- A limit runs out only when the badge shows the pace ahead: a badge reading "= 0%" with a red run-out time beside it is gone.
- The pace tooltip no longer works out a run-out of its own: too early for a forecast it says nothing of the rate, and when the limit runs out it leaves that to the time's tooltip, so a phone says it once.
- Minutes in tooltips are rounded up as in the bar ("02:29" and "2h 29m"), and the run-out and the time before the reset add up to the time to the reset.
- The engine's 99% no longer reads as used up.

## 2.3.2 - 2026-12-21

### Fixed

- The forecast past a limit's fill takes the fill's color, the color of the pace, in the picture and in a terminal. It took the color of the level it would reach, so an even spend, which nears 100% by the reset, showed it red as if something were wrong.

## 2.3.1 - 2026-12-21

### Changed

- Shorter bars in the picture: the context's is half as long (100 px), as it holds the percent alone; each limit's a tenth shorter (180 px), still with room for the percent, the pace and the time inside. A terminal's cells are as they were.

## 2.3.0 - 2026-12-21

### Changed

- Each bar is twice as long, and holds its figures inside: the percent at its start, and on a limit's bar the pace in its middle and the time until the reset (or until the limit runs out) at its end. Nothing stands after a bar any more; the row keeps about its width. In a terminal a limit's bar is 20 cells with the same figures over it, and the context's, which holds the percent alone, 12: the row is shorter than before.
- A limit's fill is colored by its pace, as the pace figure is: green at or under an even spend, amber a little ahead, red 10 points ahead or more. The context's bar is still colored by its figure.
- The auto-compact point on the context's bar is marked by two notches, as the pace is on a limit's, instead of a line across the bar; the hatching past it tells the two apart. A terminal draws both marks as `│` in their cell, and the forecast as `▒`.
- Tooltips: a limit's bar says what its notches, its color and its faint forecast mean; the pace and the time inside it answer with their own. On a phone these come as lines under the bar's name.

## 2.2.0 - 2026-12-21

### Added

- A pace mark on each limit's bar: two small notches, above and below it, where an even spend over the window would stand by now. A fill short of the notches is use under the plan; past them, ahead of it.
- A forecast on each limit's bar: past the fill, a faint run of it goes on to where the use will stand at the reset at the rate so far, in the color the bar would reach. It shows from a tenth of the window on, when the rate means something.
- Where the limit runs out before the reset at this rate, the time after the bar is the time until it runs out, red after a warning sign (⚠ in a terminal), and its tooltip says so; the forecast then fills the rest of the bar in red.

## 2.1.3 - 2026-12-21

### Changed

- The shared language file keeps the name of the language next to its code, as the other two mods of the marketplace now read it. Nothing changes in what usage-band shows.

## 2.1.2 - 2026-12-21

### Fixed

- The percent inside a bar was hard to read: it changed color where the fill ended, so its digits split in two colors, and in the bar's own color over the track it faded on a dark app. It is now one light color in a dark outline (dark in a white one in a light app), a size larger, readable over the fill of any color, the track, its hatching and the auto-compact mark.

## 2.1.1 - 2026-12-21

### Fixed

- The desktop app's own message after a failure ("Something went wrong while you were working. Please continue from where you left off."), which it sends as if the person typed it, was taken for the person's words: an English sample that turned the words English for a Russian speaker. It no longer counts, nor does such a sample an earlier version kept.

## 2.1.0 - 2026-12-18

### Changed

- The tooltips, and the lines the mobile app opens, are in any language you write in, not only English, Russian or Ukrainian. A small model (Haiku) names the language of your latest messages and translates the English texts once; the translation is kept across sessions, and made again when the texts change. Until it is ready the words are English; a translation that fails leaves them as they were.

## 2.0.0 - 2026-12-16

### Removed

- The menu of quick messages and the `/compact` button: they are in the new mod message-band, and the option `quickMessages` with them. A set of your own has to be entered there again.

### Added

- The tooltips are in the language you write in: English, Russian or Ukrainian.
- A gauge at the start of the row, whose tooltip says what the row shows.

### Fixed

- The row starts even where the session cannot tell its usage yet.

## 1.15.0 - 2026-12-15

- A new quick message in the standard set: 🚀 Release, which sends "Make the release" in your language.
- In Claude Code Desktop the rows of several mods stand close together above the prompt, with no line between them; the app set them far apart. The mod arranges every mod's row there, not only its own.

## 1.14.0 - 2026-12-15

### Added

- A menu of quick messages: `🗨︎` left of the context bar opens a row of buttons, and a press sends one. The set is 📦 Compact, 📊 Status, 🧭 What's next, ❓ Ask me and 💡 Simpler.
- The option **Quick messages** changes the set: an icon, a name and a message for each, or a slash command.
- The names and messages are in the language you write in. For that the mod now makes short requests to Haiku, with the starts of your latest messages; before, it made none. See "What it costs and what it sends" in the README.
- A message sent while Claude works goes into the running turn; where Claude does not answer it in the chat, it is sent again as your own message when the turn ends.

### Changed

- The compact button is now an entry of the menu: open it and press Compact, where it was two presses on `📦︎`.

## 1.13.1 - 2026-12-13

- The context bar follows a compaction at once: it was counted again only after the next turn, so after `/compact` it went on showing the old figure. A new auto-compact point (`/autocompact`) shows within 30 seconds, rather than at the next turn. A context breakdown that fails once keeps the last count, rather than dropping the auto-compact mark.

## 1.13.0 - 2026-12-13

- The context bar counts as the app's own context indicator does: of the auto-compact point, not of the model's whole window. A session whose model has a 1M window and compacts at 400K showed 35% where the app showed 90%. The bar still spans the whole window: a white mark stands at the auto-compact point and the track past it is hatched (dots in the terminal). Its tooltip gives both: `359K of 400K` to the point, and the share of the window. Where auto-compact sits at the window's end, the bar is as before. The figures come from the engine's context breakdown, a local estimate that makes no request.

## 1.12.0 - 2026-12-02

- Several notices joined in one message each end their command in the count, not only the first.
- Background commands are counted from the engine's PostToolUse event, no longer from a hook on the Bash call: a hook that may match a tool turns off the move to the background (Ctrl+B) for it. A command you move there with Ctrl+B is counted too; a subagent's command is not.
- After a subagent's turn ends the agents are counted again 2 seconds later, as after a spawn, rather than up to 30 seconds later.
- `/clear` starts the prompt cache figure and the context bar over.
- Limits a starting session holds from before are drawn faded, and the pointer says they were not read in this session yet. A stale limit's tooltip said "Read read 6 min ago"; it says "Read 6 min ago".
- A reading with neither the 5-hour nor the weekly window no longer counts as a fresh reading of the limits, and a shared reading that lacks a window keeps the session's own for it.
- The compact button: it starts at rest whenever the session starts; it lets go of `⏳` after five minutes if the compaction never reports back; a press while it compacts with no turn running says "Compacting the conversation…" rather than that it waits for the turn; a lapsed arming no longer cancels a newer one.
- A bar is colored by the figure it writes: 69.5% reads `70%` and is amber. A count of 999,600 tokens reads `1M`, not `1000K`.
- The terminal draws the prompt cache figure, the counts and the time left in theme colors, not fixed ones; the time left in three steps.
- The mobile explanation names the activity marks as they are drawn there: a check and a turning arc.
- The pictures in `docs/` are drawn again by a script, `scripts/pictures.ts`, with the activity mark and the prompt cache figure.

## 1.11.0 - 2026-12-02

- A prompt cache figure after the weekly limit, behind a cylinder (`⛁` in the terminal): the share of the last turn's input that the prompt cache served, green from 80%, amber from 50%, red below. Its tooltip gives the tokens read, written and uncached, and the share over the session. Only the main conversation's turns count.

## 1.10.0 - 2026-12-01

- The mobile app gets a layout of its own. A phone is too narrow for one row and has no pointer for tooltips, so each meter gets a row and a short name (`ctx`, `5h`, `7d`), and an `ⓘ` button opens lines that say what every part means.
- Terminal and Desktop are unchanged.

## 1.9.0 - 2026-12-01

- In Claude Code Desktop the pace badge and the time left have tooltips of their own. The badge says what the pace is (the use against an even spend over the window, with both figures) and, when the use runs faster than the window, when the limit runs out at this rate. The time says when the limit resets and that it then starts again from 0%.

## 1.8.2 - 2026-11-30

- The compact button works in Claude Code Desktop: it runs `/compact` as you would type it, where the direct compaction call a mod has is not available (in Desktop's sessions it is refused: "not available in a headless (-p / SDK) session yet"). The direct call is kept only for where the command is refused.
- During a turn the engine queues `/compact` until the session is idle; the button shows `⏳` until it has run. The cancel of 1.8.1 is gone with the mod's own queue.
- A refusal's reason no longer carries the mod's name twice.

## 1.8.1 - 2026-11-30

- The compact button no longer refuses during a turn: confirmed while Claude works, it shows `⏳` and compacts once the turn ends; a press while it waits calls it off. Whether a turn runs is read from the turn's own start and end at the press, not from an older drawing.
- A compaction the engine refuses says the engine's own reason, rather than always "Compaction waits for the turn to end".

## 1.8.0 - 2026-11-29

- The row starts with the session's state: a turning arc while a turn runs or agents or commands of the session still work in the background, a check once nothing runs. It is read from the session itself, not from anything the model writes.
- The limits read one point lower than the app's usage panel: the engine hands a mod a whole percent with the fraction dropped (49 for 49.7), the panel rounds up (50). A whole percent above zero and under 100 is now taken one point up, as the panel shows it; checked side by side four times.

## 1.7.0 - 2026-11-29

- Sessions share the limits: each session leaves the limits its responses bring in the mod's store, and every session takes the newest reading from there every 30 seconds. An idle session no longer shows its own old figures while another one spends.
- Limits no session has read for five minutes are drawn faded; in Claude Code Desktop the pointer on a limit tells how long ago it was read.
- Resting the pointer on the compact button shows `/compact` beside it, laid over the row so nothing moves.

## 1.6.1 - 2026-11-29

- In Claude Code Desktop the compact button showed its name, "Compact the conversation", instead of the box: a desktop button draws its label alone. The box is now the label on every surface. It is no longer colored, as a desktop button takes no color; the context bar beside it shows how full the context is.

## 1.6.0 - 2026-11-29

- The compact button is always in the row, not only from 60% of the context; its box keeps the context bar's color, grey while the context has no figure yet.

## 1.5.0 - 2026-11-29

- A compact button `📦︎` at the start of the row, left of the context bar, once the context is 60% full; it takes the context bar's color. It compacts the session as `/compact` does, on a second press within four seconds of the first (the button shows `✓` meanwhile); while a turn runs it compacts nothing and says so.

## 1.4.0 - 2026-11-29

- Each bar writes its percent in its middle, so the row keeps its width. In Claude Code Desktop the bars are drawn taller to hold the figure, dark over the fill and in the bar's color over the empty part; in the terminal the figure takes the bar's middle cells, inverse over the fill.

## 1.3.0 - 2026-11-23

- A light app: under a light color scheme the picture switches every color to a darker twin, at least 3:1 against both a white and a dark ground, so the row reads on a light theme too. Under a dark one it is drawn as before.

## 1.2.1 - 2026-11-23

- Removed the per-model weekly note (`f15%`): the engine reports no per-model limits to mods, so it never showed.

## 1.2.0 - 2026-11-23

- A second counter at the end of the row: the commands the session sent to the background that are still running, beside the agents at work. Pacing timers (`sleep`) are not counted.

## 1.1.0 - 2026-11-22

- In Claude Code Desktop, resting the pointer on a part of the row shows its figure: the context percent, each limit's percent with the time of its reset, the number of agents at work.

## 1.0.0 - 2026-11-22

First published version.

- Context, 5-hour and weekly bars above the prompt.
- Pace against an even plan for the 5-hour and the weekly window.
- Time left until each window resets, colored in proportion to the time left.
- Count of the agents still at work.
- One SVG picture in Claude Code Desktop, one line of glyphs in the terminal.
