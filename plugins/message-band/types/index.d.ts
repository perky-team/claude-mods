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
  // The files of its pictures: only a draft of a version before 1.6.0 has them.
  files: string[]
}

// A button of the menu: its name, the message or slash command it sends, and
// the emoji before the name.
export type QuickItem = { label: string; text: string; icon?: string }

// What is open: the last message in full with the ones before it, the list of
// drafts, the menu of quick messages, or nothing.
export type Panel = '' | 'message' | 'drafts' | 'menu'

// One exchange: what the person wrote and how the answer to it began.
export type Exchange = { said: string; answered: string }

// What is known of the session's name.
export type Naming = {
  // The session this is of: /clear starts another one.
  session: string
  recent: Exchange[]
  // Messages since the name was last checked.
  since: number
  // The name the session bears, as the engine last told it.
  current: string | null
  // A new name that waits for the next message, the one moment a mod may give it.
  proposed: string | null
  // The name this mod gave last.
  given: string | null
  // The person named the session: hands off.
  isTheirs: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'message-band': { recent: Recent; panel: Panel; day: string; drafts: Draft[]; notice: string; compactQueued: boolean; inTurn: boolean; okArmed: boolean; quick: QuickItem[]; samples: string[]; naming: Naming | null; speech: { code: string; name?: string; table: Readonly<Record<string, string>> | null } }
  }
}
