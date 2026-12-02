export type Limit = { percentUsed: number; resetsAt: string | null }

export type Snapshot = {
  contextPercent: number | null
  fiveHour: Limit | null
  sevenDay: Limit | null
  // When the limits were read from a response, ms since the epoch.
  limitsAt: number | null
}

// The prompt cache's part of a turn's input, in tokens: read from the cache,
// written to it, and sent with neither.
export type Cache = { read: number; write: number; plain: number }

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { snapshot: Snapshot | null; tick: number; agents: number; commands: string[]; compactArmed: boolean; compactQueued: boolean; inTurn: boolean; explaining: boolean; cache: { last: Cache | null; session: Cache } }
  }
}
