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
  // The last words of Claude since the last message; empty until there are some.
  answer: string
}

declare module 'claude-code' {
  interface PluginState {
    'last-ask': { recent: Recent; open: boolean; day: string }
  }
}
