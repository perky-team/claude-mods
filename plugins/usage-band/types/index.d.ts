export type Limit = { percentUsed: number; resetsAt: string | null }

export type Snapshot = {
  contextPercent: number | null
  fiveHour: Limit | null
  sevenDay: Limit | null
  // When the limits were read from a response, ms since the epoch.
  limitsAt: number | null
  // The context as /context counts it: tokens in use, the window they are
  // measured against (the auto-compact window, which may be smaller than the
  // model's), and the model's window. Absent until the engine gave one.
  compaction?: Compaction | null
}

export type Compaction = { tokens: number; at: number; window: number }

// The prompt cache's part of a turn's input, in tokens: read from the cache,
// written to it, and sent with neither.
export type Cache = { read: number; write: number; plain: number }

// A button of the menu: its name, the message or slash command it sends, and
// the emoji before the name.
export type QuickItem = { label: string; text: string; icon?: string }

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { snapshot: Snapshot | null; tick: number; agents: number; commands: string[]; menu: boolean; compactQueued: boolean; inTurn: boolean; explaining: boolean; quick: QuickItem[]; cache: { last: Cache | null; session: Cache } }
  }
}
