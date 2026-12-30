// The clock of the world beneath the hooks module (mod-world.ts). It moves on by itself: a program's run and a model
// call each take their time on it at once, so none of them holds a case. A `$.clock` wait has no answer and throws: it
// spends the 10 seconds a hook has of its own, so the module pauses through a node that only waits (pauseOf).

/**
 * Answers `$.clock.now` on `on` from a clock starting at `now`.
 * @returns `elapsed()`, the ms gone since; `isWithin(ms, limit)`, whether work of `ms` ends inside `limit`, the clock
 *   moved on by the shorter of the two
 */
export const worldClock = (on: any, now: number) => {
  let at = now
  on('clock.now', () => ({ value: at }))
  return {
    elapsed: () => at - now,
    isWithin: (ms: number, limit = Infinity) => { at += Math.min(ms, limit); return ms <= limit },
  }
}

/** `n` turns of the event loop, in which whatever the module started and nothing holds goes on. */
export const turns = async (n: number) => { for (let i = 0; i < n; i++) await new Promise((done) => setTimeout(done, 0)) }

/** Resolves once `isSo()` holds, looked at each turn of the event loop. */
export const until = async (isSo: () => boolean) => { while (!isSo()) await turns(1) }

/** How long a node that only waits runs, in ms, by its argv; null for any other program. */
export const pauseOf = (argv: string[]) => {
  const wait = argv[1] === '-e' && /^setTimeout\(\(\) => \{\}, (\d+)\)$/.exec(argv[2])
  return wait ? Number(wait[1]) : null
}
