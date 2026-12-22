// One message of the person's own.
export type Ask = {
  // The person's words, without what the app wraps around them.
  text: string
  // When it was sent, in milliseconds.
  at: number
}

export type Recent = {
  // The transcript the values belong to: another one starts afresh.
  path: string
  // Oldest first, a few at most.
  asks: Ask[]
}

// A message set aside for later.
export type Draft = {
  id: string
  text: string
  // When it was set aside, in milliseconds.
  at: number
  // The files its pictures were written to.
  files: string[]
}

// A button of the menu: its name, the message or slash command it sends, and
// the emoji before the name.
export type QuickItem = { label: string; text: string; icon?: string }

// What is open: the last message in full with the ones before it, the list of
// drafts, the menu of quick messages, or nothing.
export type Panel = '' | 'message' | 'drafts' | 'menu'

declare module 'claude-code' {
  interface PluginState {
    'message-band': { recent: Recent; panel: Panel; day: string; drafts: Draft[]; notice: string; compactQueued: boolean; inTurn: boolean; okArmed: boolean; quick: QuickItem[]; samples: string[]; speech: { code: string; name?: string; table: Readonly<Record<string, string>> | null } }
  }
}
