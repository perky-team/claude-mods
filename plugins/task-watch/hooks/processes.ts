// What the processes of a silent command are doing, told by the system itself:
// they wait for a lock another process holds, they use the processor, they
// sleep between two looks at something, or none of it. Linux alone keeps this
// under /proc; elsewhere nothing is known, and silence alone is judged.
import type { EngineInterface } from 'claude-code'

import type { Activity, Watched } from '../types'

// A processor's time counts in hundredths of a second on every Linux.
const TICK_MS = 10
// The share of one core that is work: a program that hangs with a timer or an
// open browser in it uses a little too.
const BUSY_SHARE = 0.02
// Two samples closer than this say nothing of the share.
const APART_MS = 20 * 1000
// Programs that do nothing but wait: a pause of a loop, a follow of a run in CI,
// a wait for a change of a file.
const WAITERS = new Set(['sleep', 'gh', 'inotifywait'])

// The background commands' processes, by the file their output goes to; every
// process with its parent and its time; the locks and who waits for them.
const PROBE = [
  "find /proc/[0-9]*/fd -maxdepth 1 -name '[12]' -lname '*.output' -printf 'F %p %l\\n' 2>/dev/null",
  "cat /proc/[0-9]*/stat 2>/dev/null | sed 's/^/S /'",
  "sed 's/^/L /' /proc/locks 2>/dev/null",
].join('\n')
const PROBE_TIMEOUT_MS = 10 * 1000

type Process = { parent: number; name: string; ticks: number; isZombie: boolean }

export type Processes = {
  // The ids of the processes that write to a file.
  writers: Map<string, Set<number>>
  all: Map<number, Process>
  // The process that waits for a lock, and the ones that hold it.
  waits: Map<number, Set<number>>
}

export const parseProbe = (text: string): Processes => {
  const found: Processes = { writers: new Map(), all: new Map(), waits: new Map() }
  const holders = new Map<string, Set<number>>()
  const waiting: { pid: number; lock: string }[] = []

  for (const line of text.split('\n')) {
    const writer = /^F \/proc\/(\d+)\/fd\/\d+ (.+)$/.exec(line)

    if (writer) {
      const [, pid, path] = writer

      found.writers.set(path!, (found.writers.get(path!) ?? new Set()).add(Number(pid)))
      continue
    }

    // A program's name stands in brackets and may hold brackets and blanks.
    const stat = /^S (\d+) \((.*)\) (\S) (.+)$/.exec(line)

    if (stat) {
      const rest = stat[4]!.split(' ')
      // Its own time and that of its children that ended.
      const ticks = [10, 11, 12, 13].reduce((sum, i) => sum + (Number(rest[i]) || 0), 0)

      found.all.set(Number(stat[1]), { parent: Number(rest[0]), name: stat[2]!, ticks, isZombie: stat[3] === 'Z' })
      continue
    }

    const lock = /^L (\d+):( +->)? +\S+ +\S+ +\S+ +(-?\d+) /.exec(line)

    if (lock) {
      const [, id, arrow, pid] = lock

      if (arrow) {
        waiting.push({ pid: Number(pid), lock: id! })
      } else {
        holders.set(id!, (holders.get(id!) ?? new Set()).add(Number(pid)))
      }
    }
  }

  for (const { pid, lock } of waiting) {
    found.waits.set(pid, holders.get(lock) ?? new Set())
  }

  return found
}

// The processes of one command: those that write to its output, and all they started.
export const treeOf = (found: Processes, path: string): Set<number> => {
  const tree = new Set([...(found.writers.get(path) ?? [])].filter(pid => found.all.has(pid)))
  const children = new Map<number, number[]>()

  for (const [pid, { parent }] of found.all) {
    children.set(parent, [...(children.get(parent) ?? []), pid])
  }

  // A set walked while it grows gives what is added too.
  for (const pid of tree) {
    for (const child of children.get(pid) ?? []) {
      tree.add(child)
    }
  }

  return tree
}

export type Sample = { at: number; ticks: number }
export type Seen = { activity: Activity | null; sample: Sample | null }

// What a command is at, against its last sample. A lock held within the command
// itself is no queue, as nobody will let it go; that is told only while the
// process that took it lives. Where it has ended, `waitMs` is the bound.
export const activityOf = (found: Processes, path: string, now: number, before: Sample | undefined, last: Activity | null): Seen => {
  const tree = [...treeOf(found, path)].filter(pid => !found.all.get(pid)!.isZombie)

  if (tree.length === 0) {
    return { activity: null, sample: before ?? null }
  }

  const ticks = tree.reduce((sum, pid) => sum + found.all.get(pid)!.ticks, 0)
  const isApart = before === undefined || now - before.at >= APART_MS
  const sample = isApart ? { at: now, ticks } : before
  const isBusy = before === undefined ? false : isApart ? (ticks - before.ticks) * TICK_MS >= (now - before.at) * BUSY_SHARE : last === 'busy'

  if (isBusy) {
    return { activity: 'busy', sample }
  }

  if (tree.some(pid => found.waits.has(pid) && ![...found.waits.get(pid)!].some(holder => tree.includes(holder)))) {
    return { activity: 'queue', sample }
  }

  const isWaiting = tree.some(pid => WAITERS.has(found.all.get(pid)!.name))

  return { activity: isWaiting ? 'wait' : null, sample }
}

// Null where the system does not tell.
export async function probe($: EngineInterface): Promise<Processes | null> {
  try {
    const { stdout } = await $.process.run(['sh', '-c', PROBE], { timeoutMs: PROBE_TIMEOUT_MS })
    const found = parseProbe(stdout)

    return found.all.size > 0 ? found : null
  } catch {
    return null
  }
}

export const seenOf = (found: Processes, work: Watched, now: number): Seen =>
  activityOf(found, work.outputPath ?? '', now, work.sample, work.activity ?? null)
