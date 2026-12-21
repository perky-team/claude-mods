// `percentUsed` is the figure shown, as the app's panel shows it; `estimate`,
// where that figure was taken up a point, the middle of the point below it.
export type Limit = { percentUsed: number; resetsAt: string | null; estimate?: number }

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

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { snapshot: Snapshot | null; tick: number; agents: number; commands: string[]; explaining: boolean; cache: { last: Cache | null; session: Cache }; samples: string[]; speech: { code: string; name?: string; table: Readonly<Record<string, string>> | null } }
  }
}
