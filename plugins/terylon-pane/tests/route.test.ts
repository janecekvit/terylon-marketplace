// WHERE TERYLON'S PROMPTS GO, chosen for the whole machine on Health: any open session (the lease's rules), only the
// session marked as Terylon's, or nowhere; and the open sessions, listed so the owner marks one of them. The owner saw
// a story's prompt land in sessions doing other work. Other sessions are stood in for by what they write into the
// shared store, as lease.test.ts and one-session.test.ts do.

import { test, expect } from 'claude-code/testing'
import type { On } from 'claude-code'

import { PANE_PROPS, SESSION, WORLD_NOW, events, exact, moreWith, storyMoved, world } from './fixtures'

const PANE = { plugin: 'terylon-pane', component: 'Pane', requestId: 'terylon', props: PANE_PROPS } as const
const BAND = { plugin: 'terylon-pane', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 3, bodyColumns: 80, scroll: { top: 0, bodyRows: 3 }, view: {} } } as never

const THIS = 'session-a'
const OTHER = 'session-b'
const SEEN = { lastSeq: 18100, lastSeenAt: Date.parse('2026-10-11T21:59:00Z') }
const HOURS_10 = 10 * 3600000

type Lease = { session: string; since: number; until: number; seen: boolean }

function machine(on: On, seed: Record<string, unknown>): Map<string, unknown> {
  const kept = new Map<string, unknown>(Object.entries(seed))
  on('session.id', async () => ({ value: THIS }) as never)
  on('store.get', async ($, e) => ({ value: kept.get(e.key) }) as never)
  on('store.set', async ($, e) => {
    kept.set(e.key, e.value)
    return { value: undefined } as never
  })
  on('store.delete', async ($, e) => {
    kept.delete(e.key)
    return { value: undefined } as never
  })

  return kept
}

function moving(terylon: ReturnType<typeof world>): { moved: Record<string, unknown>[] } {
  const log = { moved: [] as Record<string, unknown>[] }
  terylon.answers.events_since = (args: Record<string, unknown>) => events(Number(args.since), log.moved.filter(event => Number(event.seq) > Number(args.since)))

  return log
}

function storyPrompts(terylon: ReturnType<typeof world>): string[] {
  return terylon.prompts.filter(prompt => prompt.startsWith('Story'))
}

// The owner at this session: its band drawn and a prompt typed, so every rule but the route would let it post.
async function ownerHere($: Parameters<Parameters<typeof test>[1]>[0]): Promise<void> {
  await (await $.ui.mount(BAND)).unmount()
  await $.prompt.submit({ text: 'how is goal 3 going?', origin: { kind: 'composer' } } as never)
}

async function ticks(terylon: ReturnType<typeof world>, count: number): Promise<void> {
  for (let tick = 0; tick < count; tick += 1) {
    await terylon.clock.advance(30000)
  }
}

test('NOWHERE: no session takes the lease or posts, the one the owner sees and types in included, and it is no problem', async ($, on) => {
  const kept = machine(on, { ...SEEN, route: 'nowhere' })
  const terylon = world(on, { store: null })
  const log = moving(terylon)
  await $.session.start(SESSION)
  await terylon.clock.settle()
  await ownerHere($)

  log.moved = [storyMoved(18101, 327, 'Events since the last look', 'verified')]
  await ticks(terylon, 6)

  expect(kept.get('signaller')).toBeUndefined()
  expect(terylon.calls.filter(call => call.tool === 'events_since')).toEqual([])
  expect(storyPrompts(terylon)).toEqual([])
  expect(terylon.toasts).toEqual([])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await moreWith(ui, 'fold-diagnostics')
  expect(await ui.find({ type: 'Text', text: exact('⚠ No session is posting the done-signal') })).toBeUndefined()
  expect(await ui.find({ key: 'route-nowhere' })).toMatchObject({ text: '● Nowhere' })
})

test('ONLY THE MARKED SESSION: with the marked one closed, the session the owner types in does not take its place', async ($, on) => {
  const kept = machine(on, { ...SEEN, route: 'marked', home: { session: OTHER, since: WORLD_NOW - HOURS_10 }, signaller: { session: OTHER, since: WORLD_NOW - HOURS_10, until: WORLD_NOW - 1000, seen: true } })
  const terylon = world(on, { store: null })
  const log = moving(terylon)
  await $.session.start(SESSION)
  await terylon.clock.settle()
  await ownerHere($)

  log.moved = [storyMoved(18101, 327, 'Events since the last look', 'verified')]
  await ticks(terylon, 6)

  expect((kept.get('signaller') as Lease).session).toBe(OTHER)
  expect(storyPrompts(terylon)).toEqual([])
})

test('ONLY THE MARKED SESSION: the marked session posts, once', async ($, on) => {
  const kept = machine(on, { ...SEEN, route: 'marked', home: { session: THIS, since: WORLD_NOW - HOURS_10 } })
  const terylon = world(on, { store: null })
  const log = moving(terylon)
  await $.session.start(SESSION)
  await terylon.clock.settle()

  log.moved = [storyMoved(18101, 327, 'Events since the last look', 'verified')]
  await ticks(terylon, 2)

  expect((kept.get('signaller') as Lease).session).toBe(THIS)
  expect(storyPrompts(terylon)).toHaveLength(1)
})

test('THE OWNER CHOOSES THE ROUTE on Health: the choice is kept for every session, drawn chosen, and Any forgets it', async ($, on) => {
  const kept = machine(on, SEEN)
  const terylon = world(on, { store: null })
  await $.session.start(SESSION)
  await terylon.clock.settle()

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await moreWith(ui, 'fold-diagnostics')
    expect(await ui.find({ type: 'Text', text: exact("Where Terylon's prompts go") })).toBeDefined()
    expect(await ui.find({ key: 'route-any' })).toMatchObject({ text: '● Any open session' })
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await moreWith(ui, 'fold-diagnostics')
  await ui.press({ key: 'route-marked' })
  expect(kept.get('route')).toBe('marked')
  expect(await ui.find({ key: 'route-marked' })).toMatchObject({ text: '● Only the marked session' })
  expect(await ui.find({ type: 'Text', text: /^Only the marked session posts them\./ })).toBeDefined()

  await ui.press({ key: 'route-any' })
  expect(kept.has('route')).toBe(false)
  expect(await ui.find({ key: 'route-any' })).toMatchObject({ text: '● Any open session' })
})

test('THE OPEN SESSIONS are listed by folder and id, a closed one is dropped, and Mark makes another session Terylon\'s', async ($, on) => {
  const kept = machine(on, {
    ...SEEN,
    sessions: {
      [OTHER]: { folder: 'E:\\Git\\Opatro', seenAt: WORLD_NOW - 30000 },
      'session-closed': { folder: '/work/old', seenAt: WORLD_NOW - HOURS_10 },
      broken: { folder: 7 },
    },
  })
  const terylon = world(on, { store: null })
  await $.session.start({ ...SESSION, cwd: '/home/owner/Terylon' } as never)
  await terylon.clock.settle()

  expect(Object.keys(kept.get('sessions') as Record<string, unknown>).sort()).toEqual([THIS, OTHER].sort())

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await moreWith(ui, 'fold-diagnostics')
  expect(await ui.find({ type: 'Text', text: exact('Open sessions') })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: exact('Terylon · ession-a · this session') })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: exact('Opatro · ession-b') })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /old/ })).toBeUndefined()

  await ui.press({ key: 'session-mark-ession-b' })
  expect(kept.get('home')).toMatchObject({ session: OTHER })
  expect(await ui.find({ key: 'session-mark-ession-b' })).toMatchObject({ text: "● Terylon's" })
  expect(await ui.find({ key: 'session-mark-ession-a' })).toMatchObject({ text: 'Mark' })

  await ui.press({ key: 'session-mark-ession-a' })
  expect(kept.get('home')).toMatchObject({ session: THIS })
})

test('A SESSION NOBODY IS AT is not listed to be marked', async ($, on) => {
  const kept = machine(on, SEEN)
  const terylon = world(on, { store: null })
  await $.session.start({ ...SESSION, surface: null, isInteractive: false } as never)
  await terylon.clock.settle()
  await ticks(terylon, 2)

  expect(kept.get('sessions') as Record<string, unknown> | undefined ?? {}).not.toHaveProperty(THIS)
})
