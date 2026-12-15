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

  public constructor(rootPath: string) {
    this.sessionsPath = join(rootPath, 'sessions')
  }

  public async initialize(): Promise<void> {
    await mkdir(this.sessionsPath, { recursive: true })
    await this.removeObsoleteTemporaryFiles()
  }

  public async createSession(title?: string): Promise<SessionDocument> {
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
    return session
  }

  public async upsertEarthquakeSession(
    earthquake: EarthquakeEvent,
    title: string,
  ): Promise<SessionDocument> {
    const summaries = await this.listSessions()
    for (const summary of summaries) {
      const existing = await this.tryReadSession(this.sessionPath(summary.id))
      if (existing?.earthquake?.id !== earthquake.id) continue
      return this.updateSession(existing.id, (session) => {
        session.title = title.trim().slice(0, 200) || 'Earthquake'
        session.isDefaultTitle = false
        session.updatedAt = earthquake.receivedAt
        session.earthquake = earthquake
        session.magnitude = earthquake.magnitude
      })
    }

    const session: SessionDocument = {
      id: randomUUID(),
      title: title.trim().slice(0, 200) || 'Earthquake',
      isDefaultTitle: false,
      createdAt: earthquake.receivedAt,
      updatedAt: earthquake.receivedAt,
      earthquake,
      magnitude: earthquake.magnitude,
    }
    await this.writeSession(session)
    return session
  }

  public async getSession(id: string): Promise<SessionDocument> {
    assertSessionId(id)
    const filePath = this.sessionPath(id)
    return this.withFileLock(filePath, () => this.readSessionUnlocked(filePath))
  }

  public async listSessions(): Promise<SessionSummary[]> {
    const entries = await readdir(this.sessionsPath, { withFileTypes: true })
    const documents = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
        .map((entry) => this.tryReadSession(join(this.sessionsPath, entry.name))),
    )

    return documents
      .filter((document): document is SessionDocument => document !== null)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map((doc) => ({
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
      }))
  }

  public async renameSession(id: string, title: string): Promise<SessionDocument> {
    const normalizedTitle = title.trim().slice(0, 200)
    if (!normalizedTitle) throw new Error('Session title cannot be empty.')
    return this.updateSession(id, (session) => {
      session.title = normalizedTitle
      session.isDefaultTitle = false
      session.updatedAt = new Date().toISOString()
    })
  }

  public async deleteSession(id: string): Promise<DeleteSessionResult> {
    assertSessionId(id)
    return this.withFileLock(this.sessionsPath, () => this.deleteSessionUnlocked(id))
  }

  private async deleteSessionUnlocked(id: string): Promise<DeleteSessionResult> {
    const sessions = await this.listSessions()
    if (!sessions.some((session) => session.id === id)) return { deleted: false }

    try {
      await this.withFileLock(this.sessionPath(id), () => unlink(this.sessionPath(id)))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    return { deleted: true }
  }

  public async deleteAllSessions(filter: EarthquakeFilter = 'all'): Promise<string[]> {
    return this.withFileLock(this.sessionsPath, async () => {
      const entries = await readdir(this.sessionsPath, { withFileTypes: true })
      const candidates = await Promise.all(
        entries
          .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
          .map(async (entry) => {
            const filePath = join(this.sessionsPath, entry.name)
            return { document: await this.tryReadSession(filePath), filePath }
          }),
      )
      const threshold = filter === 'all' ? null : Number(filter)
      const targets = candidates.filter(({ document }) => {
        if (threshold === null) return true
        const magnitude = document?.earthquake?.magnitude
        return magnitude !== undefined && magnitude >= threshold
      })
      await Promise.all(
        targets.map(({ filePath }) => this.withFileLock(filePath, () => unlink(filePath))),
      )
      return targets.flatMap(({ document }) => (document ? [document.id] : []))
    })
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
