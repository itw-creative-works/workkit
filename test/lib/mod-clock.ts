// The clock of the world beneath the hooks module (mod-world.ts). It moves on by itself: a program's run and a model
// call each take their time on it at once, so none of them holds a case. A `$.clock.sleep` has no answer and throws: it
// spends the 10 seconds a hook has of its own, so the module pauses through a node that only waits (pauseOf). A
// `$.clock.after` spends none, and its function runs once the clock has come to its moment, unless it is cancelled.

/**
 * Answers `$.clock.now` and `$.clock.after` on `on` from a clock starting at `now`.
 * @returns `elapsed()`, the ms gone since; `isWithin(ms, limit)`, whether work of `ms` ends inside `limit`, the clock
 *   moved on by the shorter of the two; `lasts(ms, signal)`, over once a program left running has taken its `ms`, the clock
 *   moved on to each `$.clock.after` on its way, or once `signal` is aborted
 */
export const worldClock = (on: any, now: number) => {
  let at = now
  const waits = new Set<{ due: number, done: () => void }>()
  const moveTo = (moment: number) => {
    at = moment
    for (const wait of waits) if (wait.due <= at) wait.done()
  }
  on('clock.now', () => ({ value: at }))
  on('clock.after', (_: any, e: any, next: any) => new Promise((resolve) => {
    const wait = { due: at + e.ms, done: () => { waits.delete(wait); resolve({ value: undefined }) } }
    waits.add(wait)
    next.signal.addEventListener('abort', wait.done)
  }))
  return {
    elapsed: () => at - now,
    isWithin: (ms: number, limit = Infinity) => { moveTo(at + Math.min(ms, limit)); return ms <= limit },
    lasts: async (ms: number, signal: AbortSignal) => {
      const end = at + ms
      while (at < end && !signal.aborted) {
        await turns(1)
        if (!signal.aborted) moveTo(Math.min(end, ...[...waits].map((wait) => wait.due)))
      }
    },
  }
}

/** `n` turns of the event loop, in which whatever the module started and nothing holds goes on. */
export const turns = async (n: number) => { for (let i = 0; i < n; i++) await new Promise((done) => setTimeout(done, 0)) }

/** Resolves once `isSo()` holds, looked at each turn of the event loop. */
export const until = async (isSo: () => boolean) => { while (!isSo()) await turns(1) }

/** An answer a case holds back and lets go itself: `out`, the promise mkWorld's `opts.holds` answers with, and `open()`. */
export const gate = () => {
  let open = () => {}
  const out = new Promise<void>((done) => { open = done })
  return { out, open }
}

/** How long a node that only waits runs, in ms, by its argv; null for any other program. */
export const pauseOf = (argv: string[]) => {
  const wait = argv[1] === '-e' && /^setTimeout\(\(\) => \{\}, (\d+)\)$/.exec(argv[2])
  return wait ? Number(wait[1]) : null
}
