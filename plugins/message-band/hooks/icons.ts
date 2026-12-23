// The row's buttons are emoji: a desktop gives a button's label no color of its
// own, and draws a picture in a button as a large tile.

import { tooltip } from './tooltip'

const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

// An envelope at the row's start: which mod the row is of, and in its tooltip
// what the row holds. No button, so it is a picture in thin grey lines, as the
// marks of the other mods' rows are.
export const MARK_GLYPH = '\u2709\uFE0E'
export const markSvg = (about: string): { source: string; width: number; height: number } => ({
  source:
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="18" viewBox="0 0 16 18"><style>.mail{fill:none;stroke:#8b93a1;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}@media (prefers-color-scheme: light){.mail{stroke:#6b7280}}</style>' +
    `<g><title>${escape(tooltip(about))}</title><rect width="16" height="18" fill="#000" fill-opacity="0"/><rect class="mail" x="1.4" y="3.8" width="13.2" height="10.4" rx="1.8"/><path class="mail" d="m2 5.2 6 4.6 6-4.6"/></g></svg>`,
  width: 16,
  height: 18,
})

// The quick messages. An hourglass while a compaction waits or runs.
export const menuGlyph = (isWaiting: boolean): string => (isWaiting ? '⏳' : '💬')

// The short yes. Pressed once it shows the word that the second press sends.
export const okGlyph = (armed: string | null): string => (armed === null ? '👌' : `👌 ${armed}`)

// The last message in full, with the ones before it.
export const PIN_GLYPH = '📌'

// A folder: the drafts, with their number when there are some.
export const trayGlyph = (count: number): string => (count > 0 ? `📁 ${count}` : '📁')
