# Changelog

All notable changes to this plugin are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## 2.2.0 - 2026-12-31

### Added

- A session name this mod looks after starts with ✨, so the list of sessions shows it at work. The first name, from the app, gets the ✨ with the message after the first check, also when its words still fit and stay. Take the ✨ away or change the words, and the name is yours: the mod leaves it alone.

### Fixed

- A session renamed after a check, before its result went out, could get the older name back. Now such a result is dropped.

## 2.1.3 - 2026-12-28

### Changed

- The icon after the first press is ✅ instead of 👆.

## 2.1.2 - 2026-12-28

### Changed

- In the desktop app the card over a quick message has two lines: the text in quotes, and "Press twice to send" under it. A command shows as it is, with "Press twice to run".
- After the first press the button's icon turns to 👆 for three seconds; the row no longer asks for the second press in words.

## 2.1.1 - 2026-12-28

### Fixed

- In the desktop app the hints of the buttons did not show at all. There each is now a card that floats over its button. The terminal keeps them in the row.

## 2.1.0 - 2026-12-28

### Added

- Each button has a hint: with the pointer on it, the row says beside the buttons what it does, over the last message, and nothing moves. It stands in the row, as a mod can draw nothing above the band.

### Changed

- A quick message goes with the second press. The first lights the button and shows in the row what will be sent; without a second within three seconds nothing happens. `/compact` and other commands of your own list work so too. In a terminal leave half a second between the presses: it takes a faster pair for a double click, which selects text. 📁 and 📌 still take one press.
- The quick messages out of the box stand the other way round: 📊 💡 ▶️.

## 2.0.0 - 2026-12-28

### Changed

- The quick messages stand in the row itself, each as its icon, and one press sends one; the 💬 menu is gone. Out of the box there are three: ▶️ "Do it", 💡 "Explain it briefly and more simply" and 📊 "Brief status. Ask me your questions if you have any, and suggest what to do next". Your own `quickMessages` list stays as you set it; an item with no emoji shows its name.
- The tooltip of the envelope tells what each icon sends.
- A thin line stands between the quick messages, 📁 and 📌.

### Removed

- 👌, the short "OK" of two presses.
- `/compact`, "What's next", "Ask me" and "Release" are no longer in the list out of the box. `📦 Compact = /compact` in `quickMessages` brings the first back, hourglass and all.

## 1.6.0 - 2026-12-25

### Removed

- `\` at the end of a message no longer sets it aside as a draft, and `\` alone no longer puts one back: such a message goes to Claude like any other. Drafts are set aside with the 📁 button alone.
- A new draft holds text alone, as the button cannot read the pictures in the prompt box. Drafts with pictures saved before still come back, each picture as the path of its file.

## 1.5.0 - 2026-12-24

### Added

- The session's name follows the topic: every three messages a small model (Haiku) looks whether the name still fits, and gives a new one when the topic has changed. It shows with your next message. A name you gave the session yourself stays. The `nameEvery` option sets how often to look; 0 turns it off.

## 1.4.0 - 2026-12-23

### Added

- The tooltip of the envelope lists what each button of the row does, as the desktop app gives buttons no tooltips of their own.

### Changed

- 👌 pressed once shows "👌 OK", with no question mark: the word the second press sends.

## 1.3.1 - 2026-12-22

### Changed

- 👌 stands before 💬 in the row.

## 1.3.0 - 2026-12-22

### Added

- 👌 sends a short "OK" with two presses: the first asks ("👌 OK?"), the second within three seconds sends it, so a stray press sends nothing. In a language written in Cyrillic it is "Ок". It goes as the messages of the 💬 menu do, into the running turn too, and is not there where the list of quick messages is set empty.

## 1.2.0 - 2026-12-21

### Changed

- The 💬 menu is put into the language the mod's tooltips are in, named once for both, instead of naming the language again in a request of its own. The menu and the tooltips no longer disagree, and a language already translated comes back from the store with no request: switching back to it costs nothing, and the menu's own English needs no request at all.
- Until the language is named, the menu stays as the last session left it.

## 1.1.1 - 2026-12-21

### Fixed

- The desktop app's own message after a failure ("Something went wrong while you were working. Please continue from where you left off."), which it sends as if the person typed it, was taken for the person's words: an English sample that turned the words English for a Russian speaker. The 💬 menu went English that way, and sent its messages in English. It no longer counts, nor does such a sample an earlier version kept.

## 1.1.0 - 2026-12-18

### Changed

- The row's tooltips and notices are in any language you write in, not only English, Russian or Ukrainian. A small model (Haiku) names the language of your latest messages and translates the English texts once; the translation is kept across sessions, and made again when the texts change. Until it is ready the words are English; a translation that fails leaves them as they were.

## 1.0.0 - 2026-12-16

First release. It takes the place of last-ask, and of the menu of quick messages that usage-band had.

- A row above the prompt with your last message in the session and when you sent it. 📌 opens it whole, with the two messages before it.
- 📁 sets aside what stands in the prompt box as a draft, pictures too, and puts drafts back. `\` at the end of a message does the same; in a terminal, `\` and a space. Drafts outlive a restart and `/clear`.
- 💬 opens the quick messages, `/compact` among them. A press sends one in the language you write in. The set is the option `quickMessages`.
- The row's tooltips are in your language: English, Russian or Ukrainian.
