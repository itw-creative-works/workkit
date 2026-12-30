// His interrupt in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites, as a plugin above the kit makes
// one: while the world holds INTERRUPTING it settles the event once a case takes that file away, the kit still running
// beneath, which aborts the kit's `next.signal`, and it writes SETTLED once the kit is over too. With no such file it
// passes the event on. The engine runs a plugin from its own text, so each names its event and both files as literals.
// A kit cut off for good ends only with its case, when the world takes no write any more, so that refusal is dropped.

/** The world's file that says his interrupt is due, and the one that says what it cut off is over. */
export const INTERRUPTING = '/w/interrupting'
export const SETTLED = '/w/settled'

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
