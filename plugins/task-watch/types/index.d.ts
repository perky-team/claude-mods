// What a silent command's processes are doing: waiting for a lock another
// process holds, waiting for a pause or a run elsewhere, or using the processor.
export type Activity = 'queue' | 'wait' | 'busy'

// One piece of background work the mod follows.
export type Watched = {
  kind: 'command' | 'agent'
  // The background task's id, or the agent's.
  id: string
  // A few words on what it is: the call's own description, or the command.
  label: string
  // The command line, for a command.
  command: string
  // `$.clock.now()` when it was first seen.
  startedAt: number
  // Where a command's output is written, when the engine said.
  outputPath: string | null
  // When the main model was last woken over it; 0 for never.
  alertedAt: number
  // A command the main loop waits on, not one in the background: it has no
  // output to read and no model to wake, so the watcher does not look at it.
  foreground?: boolean
  // Meant to keep running (a dev server, a watcher): silence is no alarm.
  service?: boolean
  // The tool call that started a command: its result in the transcript names
  // the output file.
  toolUseId?: string
  // When the main model said it is fine; 0 or absent for never.
  ackedAt?: number
  // When its output last changed, as the last look saw it; 0 or absent for unknown.
  outputAt?: number
  // Whether a look found its output file once.
  outputSeen?: boolean
  // What its processes were at on the last look; absent for nothing known.
  activity?: Activity | null
  // When a look last found them at something; 0 or absent for never.
  activeAt?: number
  // The processor time they had used by then, in the system's ticks.
  sample?: { at: number; ticks: number }
  // A short name in the person's language, from the watcher model; absent until it named one.
  title?: string
  // The watcher's line on what it is doing now, in the person's language.
  status?: string
  // Why it looks wrong, when it does and the main model has not called it
  // fine: the row draws it as a warning; `⚠` alone when the watcher gave no
  // reason. Empty or absent otherwise.
  warn?: string
  // The usual time of earlier runs of a command, at its start; null for none.
  usualMs?: number | null
  // The end of its output or an agent's last words, for the pointer's tooltip.
  tail?: string
  // An agent's token count at the last look, and when it last grew: an agent
  // that calls tools and writes no words is at work all the same.
  tokens?: number
  actedAt?: number
}

// Work that ended a moment ago: its row stays a minute, saying how it ended.
export type Ended = {
  id: string
  name: string
  ranMs: number
  ok: boolean
  stopped: boolean
  // The exit code (`exit 1`) or the engine's word for a failure; empty when
  // the mark says it all (ended well, or stopped).
  detail: string
  // `$.clock.now()` when it ended.
  at: number
}

declare module 'claude-code' {
  // The tool this mod gives the model, so its calls are typed.
  interface McpToolInputs {
    'mcp__task-watch__acknowledge': { id?: string; task_id?: string; taskId?: string; work_id?: string; service?: boolean }
  }

  interface PluginState {
    'task-watch': { watched: Watched[]; ended: Ended[]; samples: string[]; tick: number; settled: string[]; cursor: string; speech: { code: string; name?: string; table: Readonly<Record<string, string>> | null } }
  }
}
