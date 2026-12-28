# Changelog

All notable changes to this plugin are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## 1.11.0 - 2026-12-28

### Changed

- A silent command that waits as it should no longer wakes Claude. Before it raises silence the mod asks the system what the command's processes are doing. One that waits for a lock another process holds (a queue with `flock`, say), sleeps between two looks at something such as a run in CI, or uses the processor while its output goes to a file, is left alone. The row says `⏳ in a queue` or `⏳ waiting`, and the tooltip says which it is.
- Such a command wakes Claude once if it stays silent for an hour; the `waitMinutes` option sets how long.
- The ten minutes of silence count anew once a queue opens.
- The watcher is told what the processes are doing, and a warning of its own over silence or a long run is dropped for work that waits or is at work. Errors in the output are raised as before.
- This is told on Linux and WSL. Elsewhere silence alone is judged, as before.

## 1.10.0 - 2026-12-23

### Changed

- The tooltip of a row is a list: the name, then the time, earlier runs, what it does now, the command and the end of the output.

### Fixed

- The words for ended work read the same in every language: "Ended well after 5m" could come out as "ended much later than 5m".
- In the desktop app each fact of the tooltip and each line of the output stands on a line of its own. The app turns line breaks in a picture's tooltip into spaces, so all of it ran together.

## 1.9.0 - 2026-12-21

### Changed

- The watcher writes the rows' statuses and names in the language the tooltips are in, named once for both, instead of naming it again from the person's messages in each look. The row and its tooltip no longer disagree, and the look's request is shorter.

## 1.8.3 - 2026-12-21

### Fixed

- The desktop app's own message after a failure ("Something went wrong while you were working. Please continue from where you left off."), which it sends as if the person typed it, was taken for the person's words: an English sample that turned the words English for a Russian speaker. It no longer counts, nor does such a sample an earlier version kept.

## 1.8.2 - 2026-12-18

### Fixed

- A row for a command that was no background work, such as one 1.8.0 took from quoted words and whose id looks like a task's, stayed until the session ended. The engine writes a background command's output file as it starts it, so a command whose named file no look found for 5 minutes now has its row taken away, with no end shown, and is not followed again.

## 1.8.1 - 2026-12-18

### Fixed

- A command whose output quoted the engine's words for a command sent to the background (`running in background with ID: …`), such as a `grep` through a test file, was taken for background work: a row that never ended, and a wake-up after 10 minutes over its "silence". Where the call has the tool's own record, the record alone tells; the words count only without one, and a task id is letters, digits, `_` and `-`.
- A row of such a command, left by 1.8.0 or before, goes at the next start of the mod.

## 1.8.0 - 2026-12-18

### Added

- An ordinary Bash command of the main loop, one Claude waits on, gets a row once it has run 30 seconds: its time, a bar against its earlier runs, and how it ended (done, `exit N`, stopped). Its time goes on record like a background command's. The watcher does not look at it and Claude is not woken over it: there is no output to read while it runs, and Claude is waiting for it anyway. One sent to the background while it runs (ctrl+b, its timeout) goes on as background work, from the time it started.

## 1.7.0 - 2026-12-18

### Changed

- The rows' tooltips are in any language you write in, not only English, Russian or Ukrainian. A small model (Haiku) names the language of your latest messages and translates the English texts once; the translation is kept across sessions, and made again when the texts change. Until it is ready the words are English; a translation that fails leaves them as they were. The `language` option sets them as it sets the statuses.

## 1.6.1 - 2026-12-18

### Fixed

- Background commands get their rows where an organization's security mod keeps PostToolUse from the mods a person installs, as in Team and Enterprise organizations. The mod now also reads the commands from the session's transcript: after each step of Claude's, at the end of a turn and every 30 seconds, so a row may come a few seconds late there. A stop that ran ends its row the same way.

## 1.6.0 - 2026-12-16

### Added

- The tooltips are in the language you write in: English, Russian or Ukrainian.
- An eye at the start of each row, whose tooltip says what the row shows.

### Changed

- Of a large output the last 64 KB are read; one over 1 MB was not read at all.

### Fixed

- Color codes and other control signs in an output or a command no longer keep the row from being drawn, and a progress figure written over itself is read by its last state.
- A command that only names a service, such as an install of vite, `vite build` or a wait for a CI run, is no longer taken for one that never ends; `npm run app:dev` now is.
- Work that ended while the watcher was asked about it no longer gets a warning, and a warning on work the watcher was not asked about stays.

## 1.5.0 - 2026-12-15

- The rows keep to your language better. The watcher names the language before it writes in it; asked for the lines alone, it often kept to the English of the output it read.
- The language is told by your five latest messages, not by the last one, so a pasted error or one message in another language does not turn it. The start of each is sent, 40 characters, where it was 200 characters of one.
- What the app wraps around a message (the page it was sent from, a notice), the summary of a compacted conversation and a skill's text are no longer taken for your words. A short message in Chinese, Japanese or Korean now counts.
- A command of several lines with no description is named on one line, so its row is no taller than the others.

## 1.4.1 - 2026-12-03

- An agent that works through tool calls and writes no words is no longer taken for a silent one. The watcher now reads the agent's latest tool calls (`Edit src/Header.tsx`, `Bash npm run lint`) and how long ago its token count last grew, and is told to judge an agent by its actions and activity, not by the age of its last words. Before, an agent editing files for twenty minutes without a message woke the main model as "no output".

## 1.4.0 - 2026-12-02

### Fixed

- A task silent for the stall time no longer hides what the watcher finds wrong in other work: each piece of work that looks wrong gets its own warning, and the main model is woken over the first not yet raised in its state.
- An agent that hands its report back while background work of its own still runs is shown as ended and stays so, even when its end comes before any look followed it. Before, the engine kept listing it as waiting, the mod took it for new work and followed it again from zero, and its row ran for hours after the agent was done. It is followed again only when a turn of its own starts.
- The exit code is the last one in the notice's summary: a command whose description holds "exit code 2" no longer ends as failed. Several notices joined in one message each end their work.
- A slash command or a short word such as "yes" no longer becomes the sample of your language.
- An agent's changed last words count as new output: an `acknowledge` holds only until they change, and it can be raised again.
- The watcher may write more when more work runs (200 tokens plus 150 for each piece, at most 1,500), and is waited for at most a minute. A look asked for while another runs, such as new work's first, runs right after it rather than being dropped.
- A look that fails keeps the watcher's earlier warnings rather than clearing them; a suspect verdict that names no work warns of none when several run; one with no reason shows the mark alone, not "— ⚠".
- `acknowledge` is loaded with the session, so a woken model calls it without looking it up; it takes the id under `task_id`, `taskId` or `work_id` too, and an unknown or missing id is answered with the ids the mod follows. The wake-up names the argument: `with id: "…"`.

### Changed

- Background commands and stops are read after the call (`PostToolUse`) rather than by a hook around it, which the engine says keeps a call from being moved to the background with ctrl+b. A command moved there with ctrl+b is followed too. The output file is found in the call's result in the transcript.
- Only the main session's own agents are followed, as with commands: not those another agent or another mod started.
- The row writes silence as `⏸ 11m`, as the wake-up does; a failure with no exit code keeps to its mark, its word moves to the tooltip. The usual time in the row is reckoned again at each look.
- The plugin's description and options speak of a row per piece of work, not one status line.

### Removed

- The older one-line answer shape of the watcher, and the date stamp formatter left from 1.2.

## 1.3.0 - 2026-11-29

- A row for each piece of work, not one line for all: its mark, its name, how long it runs, and the watcher's line on what it is doing, in your language.
- A command that ran before gets a bar against its usual time: `███41%░░░░ … 11m / ~27m · ⏳16m`, or `+3m` once past it.
- A mark and a color for each state: `▸` running, `◆` a service, `⚠` looks wrong, and at the end `✓` ended well, `✗` failed with its exit code, `■` stopped. The stamp of the last look is gone.
- In Claude Code Desktop the mark and the bar are a picture: the pointer on it says what the row's figures mean (how long it runs, the usual time, the share and the time left, why it looks wrong), then shows the command and the last lines of its output. Ended work tells how it ended.
- The wake-up of the main model is three short lines: the work, the facts, what to do. How to answer is now in the `acknowledge` tool's description, not repeated in every wake-up.
- The rows move every 30 seconds, so the time and the bar keep up between looks.

## 1.2.0 - 2026-11-23

- The row speaks the session's language more often:
  - the watcher model names each piece of work in the person's language, and the row uses that name instead of the description the session gave it, which is often in English;
  - the mod's own words are gone from the row: silence shows as `⏸ 10m 0s`, and the bare summary as `⏳ 2 · 6m 12s`;
  - the language sample leaves out quoted lines, code, links and comments, skips the mod's own messages, and is kept for the next session.
- The usual duration is that of the very command where it ran before; runs of similar commands, whose numbers differ, are used only when it never did, and the watcher is told they may differ in size.

## 1.1.0 - 2026-11-23

- Services: a dev server, a file watcher or a log follower is meant to keep running and to stay quiet. It is known by its command (`vite`, `npm run dev`, `--watch`, `tail -f` and the like) or by the watcher model's word, and its silence is no longer taken for a stall: it is raised only on errors in its output.
- A quiet service costs nothing: the watcher model is asked about it again only once its output moves, and the row shows its name and how long it runs.
- One wake-up for one state of the work: the main model is not woken again over the same work until its output has changed since.
- The `acknowledge` tool: the main model tells the watch that work it was woken about is fine, and the watch stays quiet about it until its output shows something new. The wake-up names the tool, and asks the model not to move work out of the session to quiet the watch.

## 1.0.0 - 2026-11-23

First published version.

- Follows the commands the session sends to the background, and its agents.
- A one-line status above the prompt: a first look twenty seconds after work starts, then one every few minutes, written by a small model in the language of the session.
- The date and time of the last look at the start of the line.
- Remembers how long each command took before, and tells the watcher model.
- Wakes the main model when the watcher finds the work suspicious, or its output has stopped changing.
- Options for the interval, the watcher model, the stall time, the language and the wake-up.
