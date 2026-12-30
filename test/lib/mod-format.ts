// The issue format in the wiring world (./mod-world.ts), for the test/mods/*.test.ts suites: the look at a chat's
// first message for open issues out of it, told apart from the inbox count's read and answered from `world.gh.changed`, the line that
// look says, and the form a prompt hands the agent.

import { ok } from './mod-git.ts'

/** Whether what the world is about to answer (mkWorld's `opts.holds`) is a call of gh, as both questions of a first prompt are. */
export const isAsked = (what: any) => Array.isArray(what) && what[0].split('/').pop() === 'gh'

/** Whether a call the world saw is the look's read: `gh api` on a repo's issues. */
export const isLook = ({ argv }: any) => argv[1] === 'api' && argv.some((a: string) => a.includes('/issues'))

/** The looks a world saw, and its reads of the inbox count. */
export const looks = (w: any) => w.ghCalls().filter(isLook)
export const inboxReads = (w: any) => w.ghCalls().filter((c: any) => c.argv.includes('status:inbox'))

/** What gh answers the look: `changed` as its list, newest change first (none unless given), a read that fails for 'offline'. */
export const lookAnswer = (changed: any) => (changed === 'offline' ? ok('', 'error connecting to api.github.com\n', 1) : ok(JSON.stringify(changed ?? [])))

const FILED = ['## Problem', '## Reproduce', '## Solution', '## Done', '## Decisions']

/** An open issue at `status` as the look's read answers one, filled in under each heading due at filing but `without`. */
export const changedIssue = (number: number, { status = 'inbox', title = 'desktop: the window flickers', without = '' } = {}) => ({
  number,
  title,
  body: FILED.filter((heading) => heading !== without).map((heading) => `${heading}\n\nThe window is drawn twice.\n`).join('\n'),
  labels: [{ name: `status:${status}` }, { name: 'type:bug' }],
})

/** The line a context hands the look's issues over in; undefined for none. */
export const lookLine = (context: string) => context.split('\n').find((l) => l.includes('FORMAT:'))

/** An issue form due at filing as formIn reads it: its title's and its labels' line, then its headings. */
export const FORM = ['title:', 'labels:', ...FILED]

/** What a prompt's context holds of an issue form, in its order: `title:`, `labels:` and each `## ` heading's line. */
export const formIn = (context: string) => context.split('\n').filter((l) => /^(title: |labels: |## )/.test(l))
  .map((l) => (l.startsWith('## ') ? l : l.split(' ')[0]))
