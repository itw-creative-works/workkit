// His interrupt in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites, as a plugin above the kit makes
// one: while the world holds INTERRUPTING it settles the event once a case takes that file away, the kit still running
// beneath, which aborts the kit's `next.signal`, and it writes SETTLED once the kit is over too. With no such file it
// passes the event on. The engine runs a plugin from its own text, so each names its event and both files as literals.
// A kit cut off for good ends only with its case, when the world takes no write any more, so that refusal is dropped.
// Beside it, one prompt he interrupts at a named moment (interruptAt), and the ways a prompt never reaches Claude (LOST).

import { gate, until } from './mod-clock.ts'
import { WORLD } from './mod-world.ts'

/** The world's file that says his interrupt is due. */
export const INTERRUPTING = `${WORLD}/interrupting`
// The one that says what it cut off is over.
const SETTLED = `${WORLD}/settled`

/**
 * One prompt he interrupts, under INTERRUPTS_PROMPT. The moment is the first thing `isAt(what, w)` holds for of what the world
 * is about to answer (mkWorld's `opts.holds`), and there once `isDue(w)` holds too; that one thing is answered only after him.
 * @returns `opts`, for mkWorld, and `lose(w, send, meanwhile)`: `send`'s prompt sent and interrupted, `meanwhile` run before
 *   what was held is answered, `send`'s result resolved once all he cut off is over
 */
export const interruptAt = (isAt: (what: any, w: any) => boolean, isDue: (w: any) => boolean = () => true) => {
  let world: any = null
  const { out, open } = gate()
  const holds = async (what: any) => {
    if (!world?.files.has(INTERRUPTING) || !isAt(what, world)) return
    await until(() => isDue(world))
    world.files.delete(INTERRUPTING)
    await out
  }
  const lose = async (w: any, send: () => Promise<any>, meanwhile = () => {}) => {
    world = w
    w.files.set(INTERRUPTING, '')
    const r = await send()
    meanwhile()
    open()
    await until(() => w.files.delete(SETTLED))
    return r
  }
  return { opts: { holds } as any, lose }
}

/** One prompt a hook beneath the kit's blocks: interruptAt's `opts` and `lose`. */
const blocked = () => {
  const answers: any = {}
  const lose = async (_: any, send: () => Promise<any>) => {
    answers.UserPromptSubmit = { block: 'Not here.' }
    const r = await send()
    delete answers.UserPromptSubmit
    return r
  }
  return { opts: { answers } as any, lose }
}

/** The two ways a prompt the kit handed on still never reaches Claude, each its words in a case's name and what makes one. */
export const LOST = [
  ['a hook beneath blocks', blocked],
  ['he stops once it was read, a hook beneath still at it', () => interruptAt((what) => what === 'classic.UserPromptSubmit')],
] as const

/** Interrupts a prompt. */
export const INTERRUPTS_PROMPT = {
  name: 'interrupting',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.UserPromptSubmit', async ($: any, e: any, next: any) => {
      if (!(await $.fs.exists('/w/interrupting'))) return next(e)
      const over = () => $.fs.write('/w/settled', '').catch(() => undefined)
      next(e).then(over, over)
      while (await $.fs.exists('/w/interrupting')) await new Promise((done) => setTimeout(done, 0))
      return {}
    })
  },
}

/** Interrupts a stop. */
export const INTERRUPTS_STOP = {
  name: 'interrupting',
  tier: 'prepend' as const,
  register(on: any) {
    on('classic.Stop', async ($: any, e: any, next: any) => {
      if (!(await $.fs.exists('/w/interrupting'))) return next(e)
      const over = () => $.fs.write('/w/settled', '').catch(() => undefined)
      next(e).then(over, over)
      while (await $.fs.exists('/w/interrupting')) await new Promise((done) => setTimeout(done, 0))
      return {}
    })
  },
}
