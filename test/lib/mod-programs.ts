// The programs of the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites: how one starts, waited for or left
// running, and the kit's own that take one JSON request and answer one JSON line: a request read back, an answer as the run
// gives one, the requests a world saw, and the next-step program's run (workflow/ship/next.js).

import { ok } from './mod-git.ts'

const FEED_PROGRAM = '/workflow/batch/feed.js'
const NEXT_PROGRAM = '/workflow/ship/next.js'
/** The program safety:owner-pass runs for an owner prompt's passes and for a stop's asks. */
export const PASS_PROGRAM = '/workflow/identity/pass-write.js'

/**
 * Answers `$.process.run` and `$.process.spawn` on `on`, a program waited for and one left running, each kept in the world's
 * `calls` and answered after `holds(argv)`. It `takes(argv)` ms on the world's `clock`, and `ran(argv, init)` is what it
 * answers, as `$.process.run`'s hook does. One past a run's own limit gives no answer, nor does a child the module ends.
 * The world's `runsGoing` are the argv of each run not over yet: Claude Code holds his next message back while there is
 * one, and never for a child.
 */
export const answersPrograms = (on: any, { world, clock, holds, takes, ran }: {
  world: any, clock: any, holds?: (what: any) => any, takes: (argv: string[]) => number, ran: (argv: string[], init: any) => Promise<any>,
}) => {
  world.runsGoing = []
  on('process.run', async (_: any, e: any) => {
    const [argv, init] = [[...e.argv], e.init || {}]
    world.calls.push({ argv, init })
    world.runsGoing.push(argv)
    try {
      await holds?.(argv)
      return clock.isWithin(takes(argv), init.timeoutMs) ? await ran(argv, init) : { deny: 'process.run: timed out' }
    } finally {
      world.runsGoing.splice(world.runsGoing.indexOf(argv), 1)
    }
  })
  on('process.spawn', async function* (_: any, e: any, next: any) {
    const [argv, init] = [[...e.argv], { cwd: e.cwd, env: e.env, stdin: e.input }]
    const over = async () => {
      world.calls.push({ argv, init })
      await holds?.(argv)
      await clock.lasts(takes(argv), next.signal)
      return ran(argv, init)
    }
    const ended = new Promise<null>((done) => { next.signal.addEventListener('abort', () => done(null)) })
    const r = await Promise.race([over(), ended])
    if (!r) return { value: { code: null, signal: 'SIGTERM' } }
    if (r.deny) return r
    const { exitCode, stdout, stderr, isStarted = true } = r.value
    if (!isStarted) return { deny: stderr }
    if (stdout) yield { stream: 'stdout', text: stdout }
    if (stderr) yield { stream: 'stderr', text: stderr }
    return { value: { code: exitCode, signal: exitCode === null ? 'SIGTERM' : null } }
  })
}

/** Whether what the world is about to answer (mkWorld's `opts.holds`) is a run of the program whose path ends in `program`. */
export const isRun = (what: any, program: string) => Array.isArray(what) && what.some((a) => a.endsWith(program))

/** A program's request argument read back; null for one that is no JSON. */
export const requestOf = (arg: string) => {
  try { return JSON.parse(arg) } catch { return null }
}

/**
 * What `node <kit>/workflow/batch/feed.js <request>` answers: `answer` as its one JSON line on stdout
 * (null: nothing printed), `exitCode` and a `stderr` text beside it.
 */
export const feedAnswer = (answer: any, exitCode = 0, stderr = '') => ({
  exitCode, stdout: answer === null ? '' : `${JSON.stringify(answer)}\n`, stderr,
})

/**
 * What `node <kit>/workflow/ship/next.js <request>` answers: the next-step `line`, null for nothing pending, and `open`, the
 * issues a stop's run heard, `{ repo, numbers, high }`, null for none heard.
 */
export const nextAnswer = (line: string | null, open: any = null) => feedAnswer({ line, open })

/**
 * The world's answer to a run of that program, null for any other: `next`, or what it answers the request where it is a
 * function (a `nextAnswer`, or a failed run's `{ stderr, exitCode }`), else nothing pending and nothing heard. A run with no
 * request is refused.
 */
export const nextRun = (argv: string[], next: any) => {
  const at = argv.findIndex((a) => a.endsWith(NEXT_PROGRAM))
  if (at < 0) return null
  const request = requestOf(argv[at + 1])
  if (!request) return ok('', 'next: usage: next.js <request>\n', 2)
  const r = (typeof next === 'function' ? next(request) : next) ?? nextAnswer(null)
  return ok(r.stdout ?? '', r.stderr ?? '', r.exitCode ?? 0)
}

// The request of each run of `program` the world saw, in order.
const requestsTo = (w: any, program: string) => w.runs(program).map((c: any) => requestOf(c.argv[c.argv.findIndex((a: string) => a.endsWith(program)) + 1]))

/** Those of the batch feed, of the next-step program and of the pass program. */
export const feedRequests = (w: any) => requestsTo(w, FEED_PROGRAM)
export const nextRequests = (w: any) => requestsTo(w, NEXT_PROGRAM)
export const passRequests = (w: any) => requestsTo(w, PASS_PROGRAM)
