import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionStore } from '../src/main/sessions/SessionStore'
import type { EarthquakeEvent } from '../src/shared/types'

let rootPath = ''
let sessions: SessionStore

const earthquake = (
  id: string,
  magnitude: number,
  minute: number,
  revision = 1,
): EarthquakeEvent => ({
  id,
  kind: 'seismic-network',
  source: 'test',
  latitude: 39.9,
  longitude: 32.8,
  receivedAt: `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`,
  magnitude,
  revision,
})

beforeEach(async () => {
  rootPath = await mkdtemp(join(tmpdir(), 'earthquake-signal-sessions-'))
  sessions = new SessionStore(rootPath)
  await sessions.initialize()
})

afterEach(async () => {
  await rm(rootPath, { recursive: true, force: true })
})

describe('SessionStore', () => {
  it('creates and lists default sessions', async () => {
    const created = await sessions.createSession()
    const listed = await sessions.listSessions()

    expect(created).toMatchObject({ title: 'New Session', isDefaultTitle: true })
    expect(listed).toEqual([expect.objectContaining({ id: created.id })])
  })

  it('renames and reloads a session', async () => {
    const created = await sessions.createSession()
    const renamed = await sessions.renameSession(created.id, 'My Session')

    expect(renamed).toMatchObject({ title: 'My Session', isDefaultTitle: false })
    await expect(sessions.getSession(created.id)).resolves.toEqual(renamed)
  })

  it('deletes sessions and reports missing identifiers', async () => {
    const only = await sessions.createSession()
    await expect(sessions.deleteSession(only.id)).resolves.toEqual({ deleted: true })
    await expect(sessions.deleteSession(only.id)).resolves.toEqual({ deleted: false })
    expect(await sessions.listSessions()).toHaveLength(0)
  })

  it('deletes only earthquakes matching the selected magnitude filter', async () => {
    const belowFour = await sessions.upsertEarthquakeSession(earthquake('below-four', 3.9, 1), 'B')
    const fourPlus = await sessions.upsertEarthquakeSession(earthquake('four-plus', 4.2, 2), 'F')
    const fivePlus = await sessions.upsertEarthquakeSession(earthquake('five-plus', 5.1, 3), 'V')

    await expect(sessions.deleteAllSessions('5')).resolves.toEqual([fivePlus.id])
    expect((await sessions.listSessions()).map((session) => session.id)).toEqual([
      fourPlus.id,
      belowFour.id,
    ])

    await expect(sessions.deleteAllSessions('4')).resolves.toEqual([fourPlus.id])
    expect((await sessions.listSessions()).map((session) => session.id)).toEqual([belowFour.id])
  })

  it('updates later revisions in the same earthquake session', async () => {
    const first = await sessions.upsertEarthquakeSession(earthquake('event-42', 4.6, 0), 'Ankara')
    const updated = await sessions.upsertEarthquakeSession(
      earthquake('event-42', 5.1, 1, 2),
      'Ankara update',
    )

    expect(updated.id).toBe(first.id)
    expect(updated.earthquake?.revision).toBe(2)
    expect(await sessions.listSessions()).toEqual([
      expect.objectContaining({ id: first.id, magnitude: 5.1 }),
    ])
  })

  it('drops obsolete fields while loading older session documents', async () => {
    const created = await sessions.createSession()
    const filePath = join(rootPath, 'sessions', `${created.id}.json`)
    const legacy = JSON.parse(await readFile(filePath, 'utf8')) as Record<string, unknown>
    await writeFile(filePath, JSON.stringify({ ...legacy, removedContent: ['old'] }), 'utf8')

    const loaded = await sessions.getSession(created.id)
    expect(loaded).toEqual(created)
    expect(loaded).not.toHaveProperty('removedContent')
  })

  it('rejects invalid session identifiers before touching the disk', async () => {
    await expect(sessions.getSession('../escape')).rejects.toThrow('Invalid session identifier.')
  })
})
