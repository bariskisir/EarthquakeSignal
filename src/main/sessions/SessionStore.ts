import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  DeleteSessionResult,
  EarthquakeEvent,
  EarthquakeFilter,
  SessionDocument,
  SessionSummary,
} from '@shared/types'
import { z } from 'zod'

const earthquakeEventSchema = z.object({
  id: z.string().min(1).max(300),
  kind: z.enum(['realtime', 'seismic-network']),
  source: z.string().min(1).max(200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  receivedAt: z.iso.datetime(),
  occurredAt: z.iso.datetime().optional(),
  magnitude: z.number().min(0).max(12).optional(),
  depthKm: z.number().min(-20).max(1_000).optional(),
  place: z.string().max(500).optional(),
  revision: z.number().int().min(0).optional(),
  sourceIntensity: z.number().min(0).max(12).optional(),
  estimatedIntensity: z.number().min(0).max(12).optional(),
  waveSpeedKmPerSecond: z.number().positive().max(20).optional(),
  alertDelaySeconds: z.number().min(0).max(86_400).optional(),
  distanceKm: z.number().min(0).max(30_000).optional(),
  magnitudeRange: z.number().min(0).max(12).optional(),
  reportCount: z.number().int().min(0).max(1_000_000).optional(),
  providerData: z.string().max(1_000).optional(),
  warning: z.string().max(1_000).optional(),
})

const sessionSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(200),
  isDefaultTitle: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  earthquake: earthquakeEventSchema.optional(),
  magnitude: z.number().min(-2).max(12).optional(),
})

const DEFAULT_SESSION_TITLE = 'New Session'
const LEGACY_DEFAULT_TITLE_PATTERN = /^\d{4}-\d{2}-\d{2}\s*(?:\u00b7|\.|T)\s*\d{2}:\d{2}$/
const INDEX_LOAD_CONCURRENCY = 32
const DELETE_CONCURRENCY = 32

export interface PreparedEarthquakeSession {
  session: SessionDocument
  persistence: Promise<SessionDocument>
}

const toSessionSummary = (doc: SessionDocument): SessionSummary => ({
  id: doc.id,
  title: doc.title,
  isDefaultTitle: doc.isDefaultTitle,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
  ...(doc.earthquake?.magnitude !== undefined ? { magnitude: doc.earthquake.magnitude } : {}),
  ...(doc.earthquake
    ? {
        latitude: doc.earthquake.latitude,
        longitude: doc.earthquake.longitude,
        ...(doc.earthquake.place !== undefined ? { place: doc.earthquake.place } : {}),
        ...(doc.earthquake.occurredAt !== undefined
          ? { occurredAt: doc.earthquake.occurredAt }
          : {}),
      }
    : {}),
})

const compareSessionSummariesDesc = (left: SessionSummary, right: SessionSummary): number => {
  if (right.createdAt > left.createdAt) return 1
  if (right.createdAt < left.createdAt) return -1
  return 0
}

const runWithConcurrency = async <T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> => {
  let cursor = 0
  const workerCount = Math.min(concurrency, items.length)
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < items.length) {
        const index = cursor
        cursor += 1
        const item = items[index]
        if (item !== undefined) await worker(item)
      }
    }),
  )
}

const migrateSession = (input: unknown): unknown => {
  if (!input || typeof input !== 'object') return input
  const session = input as Record<string, unknown>
  const hasLegacyDefaultTitle =
    typeof session.title === 'string' &&
    (session.title === DEFAULT_SESSION_TITLE || LEGACY_DEFAULT_TITLE_PATTERN.test(session.title))
  const isDefaultTitle =
    typeof session.isDefaultTitle === 'boolean' ? session.isDefaultTitle : hasLegacyDefaultTitle
  return {
    id: session.id,
    title:
      isDefaultTitle &&
      typeof session.title === 'string' &&
      LEGACY_DEFAULT_TITLE_PATTERN.test(session.title)
        ? DEFAULT_SESSION_TITLE
        : session.title,
    isDefaultTitle,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    earthquake: session.earthquake,
  }
}

const assertSessionId = (id: string): void => {
  if (!z.uuid().safeParse(id).success) throw new Error('Invalid session identifier.')
}

export class SessionStore {
  private readonly sessionsPath: string
  private readonly fileOperationTails = new Map<string, Promise<void>>()
  private readonly summaryIndex = new Map<string, SessionSummary>()
  private readonly earthquakeIdIndex = new Map<string, string>()
  private readonly sessionEarthquakeIds = new Map<string, string>()
  private indexLoaded = false
  private indexLoadPromise: Promise<void> | null = null

  public constructor(rootPath: string) {
    this.sessionsPath = join(rootPath, 'sessions')
  }

  public async initialize(): Promise<void> {
    await mkdir(this.sessionsPath, { recursive: true })
    await this.removeObsoleteTemporaryFiles()
    await this.ensureIndexLoaded()
  }

  public async createSession(title?: string): Promise<SessionDocument> {
    await this.ensureIndexLoaded()
    const now = new Date().toISOString()
    const normalizedTitle = title?.trim().slice(0, 200)
    const session: SessionDocument = {
      id: randomUUID(),
      title: normalizedTitle || DEFAULT_SESSION_TITLE,
      isDefaultTitle: !normalizedTitle,
      createdAt: now,
      updatedAt: now,
    }
    await this.writeSession(session)
    this.indexSessionDocument(session)
    return session
  }

  public async prepareEarthquakeSession(
    earthquake: EarthquakeEvent,
    title: string,
  ): Promise<PreparedEarthquakeSession> {
    if (!this.indexLoaded) await this.ensureIndexLoaded()

    const normalizedTitle = title.trim().slice(0, 200) || 'Earthquake'
    const existingId = this.earthquakeIdIndex.get(earthquake.id)
    const existingSummary = existingId ? this.summaryIndex.get(existingId) : undefined
    const isNewSession = existingId === undefined || existingSummary === undefined
    const sessionId = isNewSession ? randomUUID() : existingId
    const createdAt = isNewSession ? earthquake.receivedAt : existingSummary.createdAt

    const validated = sessionSchema.parse({
      id: sessionId,
      title: normalizedTitle,
      isDefaultTitle: false,
      createdAt,
      updatedAt: earthquake.receivedAt,
      earthquake,
      ...(earthquake.magnitude !== undefined ? { magnitude: earthquake.magnitude } : {}),
    })

    this.indexSessionDocument(validated)
    const indexedSummary = this.summaryIndex.get(validated.id)
    const filePath = this.sessionPath(validated.id)
    const persistence = this.writeJsonFile(filePath, validated).then(
      () => validated,
      (error: unknown) => {
        if (this.summaryIndex.get(validated.id) === indexedSummary) {
          if (isNewSession) {
            this.unindexSession(validated.id)
          } else if (existingSummary) {
            this.summaryIndex.set(validated.id, existingSummary)
          }
        }
        throw error
      },
    )

    return { session: validated, persistence }
  }

  public async upsertEarthquakeSession(
    earthquake: EarthquakeEvent,
    title: string,
  ): Promise<SessionDocument> {
    const { persistence } = await this.prepareEarthquakeSession(earthquake, title)
    return persistence
  }

  public async getSession(id: string): Promise<SessionDocument> {
    assertSessionId(id)
    const filePath = this.sessionPath(id)
    return this.withFileLock(filePath, () => this.readSessionUnlocked(filePath))
  }

  public async listSessions(): Promise<SessionSummary[]> {
    await this.ensureIndexLoaded()
    return Array.from(this.summaryIndex.values(), (summary) => ({ ...summary })).sort(
      compareSessionSummariesDesc,
    )
  }

  public async renameSession(id: string, title: string): Promise<SessionDocument> {
    await this.ensureIndexLoaded()
    const normalizedTitle = title.trim().slice(0, 200)
    if (!normalizedTitle) throw new Error('Session title cannot be empty.')
    const updated = await this.updateSession(id, (session) => {
      session.title = normalizedTitle
      session.isDefaultTitle = false
      session.updatedAt = new Date().toISOString()
    })
    this.indexSessionDocument(updated)
    return updated
  }

  public async deleteSession(id: string): Promise<DeleteSessionResult> {
    assertSessionId(id)
    return this.withFileLock(this.sessionsPath, () => this.deleteSessionUnlocked(id))
  }

  private async deleteSessionUnlocked(id: string): Promise<DeleteSessionResult> {
    await this.ensureIndexLoaded()
    const existingSummary = this.summaryIndex.get(id)
    if (!existingSummary) return { deleted: false }

    const existingEarthquakeId = this.sessionEarthquakeIds.get(id)
    this.unindexSession(id)
    const filePath = this.sessionPath(id)
    try {
      await this.withFileLock(filePath, () => unlink(filePath))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.summaryIndex.set(id, existingSummary)
        if (existingEarthquakeId) {
          this.sessionEarthquakeIds.set(id, existingEarthquakeId)
          if (!this.earthquakeIdIndex.has(existingEarthquakeId)) {
            this.earthquakeIdIndex.set(existingEarthquakeId, id)
          }
        }
        throw error
      }
    }
    return { deleted: true }
  }

  public async deleteAllSessions(filter: EarthquakeFilter = 'all'): Promise<string[]> {
    return this.withFileLock(this.sessionsPath, async () => {
      await this.ensureIndexLoaded()
      const threshold = filter === 'all' ? null : Number(filter)
      const targets: SessionSummary[] = []
      for (const summary of this.summaryIndex.values()) {
        if (threshold === null) {
          targets.push(summary)
        } else if (summary.magnitude !== undefined && summary.magnitude >= threshold) {
          targets.push(summary)
        }
      }

      for (const summary of targets) {
        this.unindexSession(summary.id)
      }

      await runWithConcurrency(targets, DELETE_CONCURRENCY, async (summary) => {
        const filePath = this.sessionPath(summary.id)
        try {
          await this.withFileLock(filePath, () => unlink(filePath))
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      })

      if (filter === 'all') {
        const entries = await readdir(this.sessionsPath, { withFileTypes: true })
        const strayFiles = entries
          .filter(
            (entry) =>
              entry.isFile() &&
              entry.name.endsWith('.json') &&
              !this.summaryIndex.has(entry.name.slice(0, -5)),
          )
          .map((entry) => join(this.sessionsPath, entry.name))
        await runWithConcurrency(strayFiles, DELETE_CONCURRENCY, async (filePath) => {
          try {
            await this.withFileLock(filePath, () => unlink(filePath))
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          }
        })
      }

      return targets.map((summary) => summary.id)
    })
  }

  private async ensureIndexLoaded(): Promise<void> {
    if (this.indexLoaded) return
    if (this.indexLoadPromise) return this.indexLoadPromise
    const load = this.loadIndexFromDisk()
      .then(() => {
        this.indexLoaded = true
      })
      .finally(() => {
        if (this.indexLoadPromise === load) this.indexLoadPromise = null
      })
    this.indexLoadPromise = load
    return load
  }

  private async loadIndexFromDisk(): Promise<void> {
    const entries = await readdir(this.sessionsPath, { withFileTypes: true })
    const files = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => join(this.sessionsPath, entry.name))
    await runWithConcurrency(files, INDEX_LOAD_CONCURRENCY, async (filePath) => {
      const doc = await this.tryReadSession(filePath)
      if (doc) this.indexSessionDocument(doc)
    })
  }

  private indexSessionDocument(doc: SessionDocument): void {
    this.summaryIndex.set(doc.id, toSessionSummary(doc))
    const previousEarthquakeId = this.sessionEarthquakeIds.get(doc.id)
    if (previousEarthquakeId && previousEarthquakeId !== doc.earthquake?.id) {
      if (this.earthquakeIdIndex.get(previousEarthquakeId) === doc.id) {
        this.earthquakeIdIndex.delete(previousEarthquakeId)
      }
      this.sessionEarthquakeIds.delete(doc.id)
    }
    if (doc.earthquake) {
      const existingId = this.earthquakeIdIndex.get(doc.earthquake.id)
      const existingSummary = existingId ? this.summaryIndex.get(existingId) : undefined
      if (!existingSummary || doc.createdAt >= existingSummary.createdAt) {
        this.earthquakeIdIndex.set(doc.earthquake.id, doc.id)
      }
      this.sessionEarthquakeIds.set(doc.id, doc.earthquake.id)
    }
  }

  private unindexSession(sessionId: string): void {
    this.summaryIndex.delete(sessionId)
    const earthquakeId = this.sessionEarthquakeIds.get(sessionId)
    if (earthquakeId) {
      this.sessionEarthquakeIds.delete(sessionId)
      if (this.earthquakeIdIndex.get(earthquakeId) === sessionId) {
        this.earthquakeIdIndex.delete(earthquakeId)
      }
    }
  }

  private async tryReadSession(filePath: string): Promise<SessionDocument | null> {
    try {
      return await this.withFileLock(filePath, () => this.readSessionUnlocked(filePath))
    } catch {
      return null
    }
  }

  private async updateSession(
    id: string,
    update: (session: SessionDocument) => void,
  ): Promise<SessionDocument> {
    assertSessionId(id)
    const filePath = this.sessionPath(id)
    return this.withFileLock(filePath, async () => {
      const session = await this.readSessionUnlocked(filePath)
      update(session)
      const validated = sessionSchema.parse(session)
      await this.writeJsonFileUnlocked(filePath, validated)
      return validated
    })
  }

  private async writeSession(session: SessionDocument): Promise<void> {
    const validated = sessionSchema.parse(session)
    await this.writeJsonFile(this.sessionPath(validated.id), validated)
  }

  private async readSessionUnlocked(filePath: string): Promise<SessionDocument> {
    const value: unknown = JSON.parse(await readFile(filePath, 'utf8'))
    return sessionSchema.parse(migrateSession(value))
  }

  private sessionPath(id: string): string {
    return join(this.sessionsPath, `${id}.json`)
  }

  private async writeJsonFile(filePath: string, value: unknown): Promise<void> {
    await this.withFileLock(filePath, () => this.writeJsonFileUnlocked(filePath, value))
  }

  private async writeJsonFileUnlocked(filePath: string, value: unknown): Promise<void> {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  }

  private async withFileLock<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.fileOperationTails.get(filePath) ?? Promise.resolve()
    let release = (): void => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.catch(() => undefined).then(() => gate)
    this.fileOperationTails.set(filePath, tail)
    await previous.catch(() => undefined)
    try {
      return await operation()
    } finally {
      release()
      if (this.fileOperationTails.get(filePath) === tail) this.fileOperationTails.delete(filePath)
    }
  }

  private async removeObsoleteTemporaryFiles(): Promise<void> {
    const entries = await readdir(this.sessionsPath, { withFileTypes: true })
    await Promise.allSettled(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.tmp'))
        .map((entry) => unlink(join(this.sessionsPath, entry.name))),
    )
  }
}
