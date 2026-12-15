import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

  it('reloads existing sessions into the in-memory index across store instances', async () => {
    const first = await sessions.upsertEarthquakeSession(earthquake('event-99', 4.3, 1), 'Izmir')
    const second = await sessions.upsertEarthquakeSession(earthquake('event-100', 5.4, 2), 'Van')

    const reloaded = new SessionStore(rootPath)
    await reloaded.initialize()

    expect((await reloaded.listSessions()).map((item) => item.id)).toEqual([second.id, first.id])

    const revised = await reloaded.upsertEarthquakeSession(
      earthquake('event-99', 4.9, 5, 2),
      'Izmir rev 2',
    )
    expect(revised.id).toBe(first.id)
    expect(revised.createdAt).toBe(first.createdAt)
    expect(await reloaded.listSessions()).toHaveLength(2)
  })

  it('serializes concurrent revisions for the same earthquake without duplicates', async () => {
    const [first, second, third] = await Promise.all([
      sessions.prepareEarthquakeSession(earthquake('burst-1', 4.1, 1, 1), 'Burst 1'),
      sessions.prepareEarthquakeSession(earthquake('burst-1', 4.5, 2, 2), 'Burst 2'),
      sessions.prepareEarthquakeSession(earthquake('burst-1', 5.2, 3, 3), 'Burst 3'),
    ])

    expect(second.session.id).toBe(first.session.id)
    expect(third.session.id).toBe(first.session.id)
    expect(third.session.createdAt).toBe(first.session.createdAt)

    const loaded = await sessions.getSession(first.session.id)
    expect(loaded.earthquake?.revision).toBe(3)
    expect(loaded.earthquake?.magnitude).toBe(5.2)

    await Promise.all([first.persistence, second.persistence, third.persistence])
    expect(await sessions.listSessions()).toHaveLength(1)
  })

  it('prepares a new earthquake session in O(1) without rescanning hundreds of existing files', async () => {
    const seededCount = 400
    await Promise.all(
      Array.from({ length: seededCount }, (_, index) => {
        const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
        const minute = index % 60
        const hour = Math.floor(index / 60) % 24
        const receivedAt = `2026-01-01T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`
        return writeFile(
          join(rootPath, 'sessions', `${id}.json`),
          JSON.stringify({
            id,
            title: `Seeded ${index}`,
            isDefaultTitle: false,
            createdAt: receivedAt,
            updatedAt: receivedAt,
            magnitude: 3.5,
            earthquake: {
              id: `seeded-${index}`,
              kind: 'seismic-network',
              source: 'test',
              latitude: 39.9,
              longitude: 32.8,
              receivedAt,
              magnitude: 3.5,
            },
          }),
          'utf8',
        )
      }),
    )

    const indexed = new SessionStore(rootPath)
    await indexed.initialize()

    const readSpy = vi.spyOn(
      indexed as unknown as { tryReadSession: (path: string) => Promise<unknown> },
      'tryReadSession',
    )

    const startedAt = performance.now()
    const prepared = await indexed.prepareEarthquakeSession(
      earthquake('brand-new-event', 6.1, 59),
      'M6.1 Brand New',
    )
    const elapsedMs = performance.now() - startedAt

    expect(readSpy).not.toHaveBeenCalled()
    expect(elapsedMs).toBeLessThan(100)
    expect(prepared.session.earthquake?.id).toBe('brand-new-event')
    const persisted = await indexed.getSession(prepared.session.id)
    expect(persisted).toMatchObject({
      id: prepared.session.id,
      title: prepared.session.title,
      earthquake: prepared.session.earthquake,
    })
    await prepared.persistence
    expect(await indexed.listSessions()).toHaveLength(seededCount + 1)
    expect(readSpy).not.toHaveBeenCalled()
  })
})
