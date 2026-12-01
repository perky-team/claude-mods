export type Limit = { percentUsed: number; resetsAt: string | null }

export type Snapshot = {
  contextPercent: number | null
  fiveHour: Limit | null
  sevenDay: Limit | null
  // When the limits were read from a response, ms since the epoch.
  limitsAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { snapshot: Snapshot | null; tick: number; agents: number; commands: string[]; compactArmed: boolean; compactQueued: boolean; inTurn: boolean; explaining: boolean }
  }
}
