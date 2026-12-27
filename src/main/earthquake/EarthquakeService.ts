import { createHash, randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  Notification,
  powerMonitor,
  safeStorage,
  screen,
  type BrowserWindow,
  type Rectangle,
} from 'electron'
import PushReceiver from '@eneris/push-receiver'
import type { Types } from '@eneris/push-receiver/dist/client'
import {
  calculateDestinationCoordinates,
  calculateDistanceKm,
  createEarthquakeTopics,
  estimateEarthquakeNetworkIntensity,
  isWithinStartupAlertQuietPeriod,
} from '@shared/earthquake'
import {
  createEarthquakeNotificationUrl,
  createWindowsEarthquakeToastXml,
} from '@shared/earthquakeNotification'
import type {
  AppSettings,
  EarthquakeEvent,
  EarthquakeEventKind,
  EarthquakeNotificationOpenEvent,
  EarthquakeReceivedEvent,
  EarthquakeServiceStatus,
  SessionDocument,
} from '@shared/types'
import {
  createFirebaseTopicMembershipUrl,
  EARTHQUAKE_NETWORK_FIREBASE_CONFIG,
  EARTHQUAKE_NETWORK_PACKAGE_ID,
  EARTHQUAKE_NETWORK_REGISTER_URL,
  EARTHQUAKE_NETWORK_UPDATE_LOCATION_URL,
  EARTHQUAKE_NETWORK_UPDATE_TILE_URL,
} from './EarthquakeNetworkConfig'
import type { AppLogger } from '../logging/Logger'
import type { SessionStore } from '../sessions/SessionStore'
import { httpFetch } from '../net/HttpClient'
import { isIgnoredMessage, parseEarthquakeEnvelope } from './EarthquakePayloadParser'

const TOPIC_PATTERN = /^[a-zA-Z0-9-_.~%]{1,900}$/
const DIGITS_PATTERN = /^\d+$/
const EXPIRES_IN_PATTERN = /^\d+s$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

const isFiniteInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

const parseFirebaseConfig = (input: unknown): Types.FirebaseConfig => {
  if (!isRecord(input)) throw new Error('Firebase config must be an object.')
  if (
    !isNonEmptyString(input.projectId) ||
    !isNonEmptyString(input.appId) ||
    !isNonEmptyString(input.apiKey) ||
    !isNonEmptyString(input.messagingSenderId)
  ) {
    throw new Error('Firebase config is missing required fields.')
  }
  const config: Types.FirebaseConfig = {
    projectId: input.projectId,
    appId: input.appId,
    apiKey: input.apiKey,
    messagingSenderId: input.messagingSenderId,
  }
  if (input.authDomain !== undefined) {
    if (typeof input.authDomain !== 'string') throw new Error('Invalid authDomain.')
    if (input.authDomain) config.authDomain = input.authDomain
  }
  if (input.databaseURL !== undefined) {
    if (typeof input.databaseURL !== 'string') throw new Error('Invalid databaseURL.')
    if (input.databaseURL) config.databaseURL = input.databaseURL
  }
  if (input.storageBucket !== undefined) {
    if (typeof input.storageBucket !== 'string') throw new Error('Invalid storageBucket.')
    if (input.storageBucket) config.storageBucket = input.storageBucket
  }
  if (input.measurementId !== undefined) {
    if (typeof input.measurementId !== 'string') throw new Error('Invalid measurementId.')
    if (input.measurementId) config.measurementId = input.measurementId
  }
  return config
}

const parseFirebaseAuthTokenResponse = (input: unknown): { token: string; expiresIn: string } => {
  if (!isRecord(input)) throw new Error('Firebase auth token response must be an object.')
  if (!isNonEmptyString(input.token)) throw new Error('Firebase auth token is missing.')
  if (typeof input.expiresIn !== 'string' || !EXPIRES_IN_PATTERN.test(input.expiresIn)) {
    throw new Error('Firebase auth token expiresIn is invalid.')
  }
  return { token: input.token, expiresIn: input.expiresIn }
}

const isCredentials = (value: unknown): value is Types.Credentials =>
  isRecord(value) &&
  isRecord(value.gcm) &&
  isRecord(value.fcm) &&
  isRecord(value.keys) &&
  isRecord(value.config)

interface ReceiverState {
  credentials?: Types.Credentials | undefined
  persistentIds: string[]
  subscribedTopics: string[]
  topicRegistrationFid?: string | undefined
  backendUserId?: string | undefined
  lastRegisteredLatitude?: number | undefined
  lastRegisteredLongitude?: number | undefined
}

const parseLegacyEncryptedReceiverState = (input: unknown): { encrypted: string } | null => {
  if (!isRecord(input) || !isNonEmptyString(input.encrypted)) return null
  return { encrypted: input.encrypted }
}

const parseReceiverState = (input: unknown): ReceiverState => {
  if (!isRecord(input)) throw new Error('Receiver state must be an object.')

  let credentials: Types.Credentials | undefined
  if (input.credentials !== undefined) {
    if (!isCredentials(input.credentials)) throw new Error('Invalid FCM credentials.')
    credentials = input.credentials
  }

  let persistentIds: string[] = []
  if (input.persistentIds !== undefined) {
    if (
      !Array.isArray(input.persistentIds) ||
      input.persistentIds.length > 500 ||
      !input.persistentIds.every((item) => typeof item === 'string')
    ) {
      throw new Error('Invalid persistentIds list.')
    }
    persistentIds = input.persistentIds
  }

  let subscribedTopics: string[] = []
  if (input.subscribedTopics !== undefined) {
    if (
      !Array.isArray(input.subscribedTopics) ||
      input.subscribedTopics.length > 10 ||
      !input.subscribedTopics.every((item) => typeof item === 'string' && TOPIC_PATTERN.test(item))
    ) {
      throw new Error('Invalid subscribedTopics list.')
    }
    subscribedTopics = input.subscribedTopics
  }

  let topicRegistrationFid: string | undefined
  if (input.topicRegistrationFid !== undefined) {
    if (
      typeof input.topicRegistrationFid !== 'string' ||
      input.topicRegistrationFid.length < 1 ||
      input.topicRegistrationFid.length > 100
    ) {
      throw new Error('Invalid topicRegistrationFid.')
    }
    topicRegistrationFid = input.topicRegistrationFid
  }

  let backendUserId: string | undefined
  if (input.backendUserId !== undefined) {
    if (typeof input.backendUserId !== 'string' || !DIGITS_PATTERN.test(input.backendUserId)) {
      throw new Error('Invalid backendUserId.')
    }
    backendUserId = input.backendUserId
  }

  let lastRegisteredLatitude: number | undefined
  if (input.lastRegisteredLatitude !== undefined) {
    if (!isFiniteInRange(input.lastRegisteredLatitude, -90, 90)) {
      throw new Error('Invalid lastRegisteredLatitude.')
    }
    lastRegisteredLatitude = input.lastRegisteredLatitude
  }

  let lastRegisteredLongitude: number | undefined
  if (input.lastRegisteredLongitude !== undefined) {
    if (!isFiniteInRange(input.lastRegisteredLongitude, -180, 180)) {
      throw new Error('Invalid lastRegisteredLongitude.')
    }
    lastRegisteredLongitude = input.lastRegisteredLongitude
  }

  return {
    ...(credentials ? { credentials } : {}),
    persistentIds,
    subscribedTopics,
    ...(topicRegistrationFid ? { topicRegistrationFid } : {}),
    ...(backendUserId ? { backendUserId } : {}),
    ...(lastRegisteredLatitude !== undefined ? { lastRegisteredLatitude } : {}),
    ...(lastRegisteredLongitude !== undefined ? { lastRegisteredLongitude } : {}),
  }
}

interface FullscreenWindowState {
  bounds: Rectangle
  maximized: boolean
  visible: boolean
  createdForAlert: boolean
}

export interface EarthquakeWindowController {
  getWindow(): BrowserWindow | null
  ensureWindowForAlert(): Promise<BrowserWindow | null>
  ensureWindowForNotification(sessionId: string): Promise<BrowserWindow | null>
  shouldCloseAfterFullscreenDismiss?(): boolean
}

const isWindowController = (
  target: BrowserWindow | EarthquakeWindowController,
): target is EarthquakeWindowController =>
  typeof (target as EarthquakeWindowController).getWindow === 'function'

const createDirectWindowController = (window: BrowserWindow): EarthquakeWindowController => ({
  getWindow: () => (window.isDestroyed() ? null : window),
  ensureWindowForAlert: async () => (window.isDestroyed() ? null : window),
  ensureWindowForNotification: async () => (window.isDestroyed() ? null : window),
  shouldCloseAfterFullscreenDismiss: () => false,
})

type StatusListener = (status: EarthquakeServiceStatus) => void
type EarthquakeListener = (event: EarthquakeReceivedEvent) => void
type NotificationOpenListener = (event: EarthquakeNotificationOpenEvent) => void

type EarthquakeProcessingSource = 'receiver' | 'test'

export class EarthquakeService {
  private readonly windowController: EarthquakeWindowController
  private settings: AppSettings
  private receiver: PushReceiver | null = null
  private checkTimer: NodeJS.Timeout | null = null
  private refreshPromise: Promise<EarthquakeServiceStatus> | null = null
  private refreshAfterCurrent = false
  private stateWriteTail: Promise<void> = Promise.resolve()
  private receiverState: ReceiverState | null = null
  private pendingPersistentIds: string[] | null = null
  private persistentIdsFlushPromise: Promise<void> | null = null
  private fullscreenWindowState: FullscreenWindowState | null = null
  private fullscreenRetryTimers: NodeJS.Timeout[] = []
  private powerMonitoringActive = false
  private readonly startedAtMs = Date.now()
  private status: EarthquakeServiceStatus
  private readonly activeNotifications = new Set<Notification>()
  private readonly statusListeners = new Set<StatusListener>()
  private readonly earthquakeListeners = new Set<EarthquakeListener>()
  private readonly notificationOpenListeners = new Set<NotificationOpenListener>()
  private readonly handleSystemResume = (): void => {
    this.logger.info('EarthquakeService', 'System resumed; refreshing the FCM transport.')
    void this.refresh()
  }

  public constructor(
    private readonly storage: SessionStore,
    private readonly logger: AppLogger,
    private readonly dataRoot: string,
    windowTarget: BrowserWindow | EarthquakeWindowController,
    settings: AppSettings,
    private readonly notificationProtocol: string | null,
  ) {
    this.windowController = isWindowController(windowTarget)
      ? windowTarget
      : createDirectWindowController(windowTarget)
    this.settings = settings
    this.status = {
      state: 'disconnected',
      topics: createEarthquakeTopics(settings.earthquakeLatitude, settings.earthquakeLongitude),
      subscribedTopics: [],
    }
  }

  public async start(): Promise<EarthquakeServiceStatus> {
    if (!this.powerMonitoringActive) {
      powerMonitor.on('resume', this.handleSystemResume)
      this.powerMonitoringActive = true
    }
    return this.refresh()
  }

  public getStatus(): EarthquakeServiceStatus {
    return structuredClone(this.status)
  }

  public applySettings(settings: AppSettings): void {
    const connectionChanged =
      settings.earthquakeLatitude !== this.settings.earthquakeLatitude ||
      settings.earthquakeLongitude !== this.settings.earthquakeLongitude ||
      settings.fcmCheckIntervalMinutes !== this.settings.fcmCheckIntervalMinutes
    this.settings = settings
    this.status = {
      ...this.status,
      topics: createEarthquakeTopics(settings.earthquakeLatitude, settings.earthquakeLongitude),
      ...(connectionChanged ? { subscribedTopics: [], topicMembershipConfirmed: false } : {}),
    }
    this.scheduleNextCheck()
    if (connectionChanged) {
      if (this.refreshPromise) this.refreshAfterCurrent = true
      else void this.refresh()
    }
  }

  public onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  public onEarthquake(listener: EarthquakeListener): () => void {
    this.earthquakeListeners.add(listener)
    return () => this.earthquakeListeners.delete(listener)
  }

  public onNotificationOpen(listener: NotificationOpenListener): () => void {
    this.notificationOpenListeners.add(listener)
    return () => this.notificationOpenListeners.delete(listener)
  }

  public openNotification(sessionId: string): void {
    const existing = this.windowController.getWindow()
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      const event = { sessionId }
      this.notificationOpenListeners.forEach((listener) => {
        listener(event)
      })
      return
    }
    void this.windowController.ensureWindowForNotification(sessionId).catch((error: unknown) => {
      this.logger.error('EarthquakeService', 'Window could not be opened for notification.', error)
    })
  }

  public refresh(): Promise<EarthquakeServiceStatus> {
    if (this.refreshPromise) return this.refreshPromise
    this.refreshPromise = this.connectReceiver().finally(() => {
      this.refreshPromise = null
      this.scheduleNextCheck()
      if (this.refreshAfterCurrent) {
        this.refreshAfterCurrent = false
        void this.refresh()
      }
    })
    return this.refreshPromise
  }

  public async resetRegistration(): Promise<EarthquakeServiceStatus> {
    if (this.refreshPromise) await this.refreshPromise
    if (this.checkTimer) clearTimeout(this.checkTimer)
    this.checkTimer = null
    this.receiver?.destroy()
    this.receiver = null
    this.pendingPersistentIds = null
    await this.persistentIdsFlushPromise?.catch(() => undefined)
    await this.stateWriteTail.catch(() => undefined)
    this.receiverState = null
    const statePath = join(this.dataRoot, 'fcm-state.json')
    await rm(statePath, { force: true })
    this.refreshAfterCurrent = false
    this.updateStatus({
      state: 'disconnected',
      topics: createEarthquakeTopics(
        this.settings.earthquakeLatitude,
        this.settings.earthquakeLongitude,
      ),
      subscribedTopics: [],
      message: 'The previous FCM registration was removed.',
    })
    this.logger.info('EarthquakeService', 'Local FCM registration state removed and reset started.')
    return this.refresh()
  }

  public async test(kind: EarthquakeEventKind): Promise<SessionDocument> {
    const requestedDistanceKm = 10 + Math.random() * 490
    const [latitude, longitude] = calculateDestinationCoordinates(
      this.settings.earthquakeLatitude,
      this.settings.earthquakeLongitude,
      requestedDistanceKm,
      Math.random() * 360,
    )
    const distanceKm = calculateDistanceKm(
      this.settings.earthquakeLatitude,
      this.settings.earthquakeLongitude,
      latitude,
      longitude,
    )
    const magnitude = Number((5 + Math.random() * 3).toFixed(1))
    const receivedAt = new Date().toISOString()
    const earthquake: EarthquakeEvent = {
      id: createHash('sha256').update(`test:${randomUUID()}`).digest('hex'),
      kind,
      source: 'Earthquake Signal Test',
      latitude: Number(latitude.toFixed(4)),
      longitude: Number(longitude.toFixed(4)),
      receivedAt,
      occurredAt: receivedAt,
      magnitude,
      depthKm: Number((5 + Math.random() * 15).toFixed(1)),
      place: `${Math.round(distanceKm)} km test event`,
      distanceKm: Number(distanceKm.toFixed(1)),
      ...(kind === 'realtime'
        ? {
            revision: 1,
            estimatedIntensity: estimateEarthquakeNetworkIntensity(magnitude, distanceKm),
            alertDelaySeconds: Math.round(Math.random() * 10),
            warning: 'Realtime alert test',
          }
        : { warning: 'Seismic network notification test' }),
    }
    return (await this.processEarthquake(earthquake, 'test')).session
  }

  public dispose(): void {
    if (this.checkTimer) clearTimeout(this.checkTimer)
    this.checkTimer = null
    this.receiver?.destroy()
    this.receiver = null
    this.pendingPersistentIds = null
    this.clearFullscreenRetries()
    for (const notification of this.activeNotifications) {
      try {
        notification.close?.()
      } catch {
        // Ignore notification close failures on shutdown.
      }
    }
    this.activeNotifications.clear()
    this.statusListeners.clear()
    this.earthquakeListeners.clear()
    this.notificationOpenListeners.clear()
    if (this.powerMonitoringActive) {
      powerMonitor.removeListener('resume', this.handleSystemResume)
      this.powerMonitoringActive = false
    }
  }

  private async connectReceiver(): Promise<EarthquakeServiceStatus> {
    const firebase = this.loadFirebaseConfig()
    const topics = createEarthquakeTopics(
      this.settings.earthquakeLatitude,
      this.settings.earthquakeLongitude,
    )
    if (!firebase) {
      this.logger.warn(
        'EarthquakeService',
        'FCM receiver is not configured; EARTHQUAKE_FIREBASE_CONFIG is missing or invalid.',
      )
      this.updateStatus({
        state: 'not-configured',
        topics,
        subscribedTopics: [],
        lastCheckedAt: new Date().toISOString(),
        message: 'Firebase client configuration is not configured.',
      })
      return this.getStatus()
    }

    this.updateStatus({ state: 'connecting', topics, subscribedTopics: [] })
    this.receiver?.destroy()
    const persisted = await this.loadReceiverState()
    const vapidKey = process.env.EARTHQUAKE_FIREBASE_VAPID_KEY ?? ''
    const reusableCredentials = persisted.credentials
      ? await this.refreshFirebaseInstallationIfNeeded(persisted.credentials, firebase, vapidKey)
      : undefined
    const receiver = new PushReceiver({
      firebase,
      debug: false,
      persistentIds: persisted.persistentIds,
      ...(reusableCredentials ? { credentials: reusableCredentials } : {}),
      ...(vapidKey ? { vapidKey } : {}),
      bundleId: EARTHQUAKE_NETWORK_PACKAGE_ID,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    this.receiver = receiver
    let activeBackendUserId = persisted.backendUserId
    let activeRegisteredLatitude = persisted.lastRegisteredLatitude
    let activeRegisteredLongitude = persisted.lastRegisteredLongitude
    let activeSubscribedTopics = persisted.subscribedTopics
    let activeTopicRegistrationFid = persisted.topicRegistrationFid
    receiver.onCredentialsChanged(({ newCredentials }) => {
      void this.saveReceiverState({
        credentials: newCredentials,
        persistentIds: receiver.persistentIds.slice(-500),
        subscribedTopics: activeSubscribedTopics,
        ...(activeTopicRegistrationFid ? { topicRegistrationFid: activeTopicRegistrationFid } : {}),
        ...(activeBackendUserId ? { backendUserId: activeBackendUserId } : {}),
        ...(activeRegisteredLatitude === undefined
          ? {}
          : { lastRegisteredLatitude: activeRegisteredLatitude }),
        ...(activeRegisteredLongitude === undefined
          ? {}
          : { lastRegisteredLongitude: activeRegisteredLongitude }),
      })
    })
    receiver.onNotification((envelope) => {
      void this.receiveEnvelope(envelope, receiver)
    })
    receiver.on('ON_CONNECT', () => {
      if (this.receiver !== receiver) return
      this.updateStatus({
        ...this.status,
        state: 'connecting',
        message: 'FCM transport socket connected; waiting for authentication.',
      })
    })
    receiver.onReady(() => {
      if (this.receiver !== receiver) return
      this.updateStatus({
        ...this.status,
        state: 'connected',
        lastCheckedAt: new Date().toISOString(),
        message: 'FCM transport connected.',
      })
    })
    receiver.on('ON_DISCONNECT', () => {
      if (this.receiver !== receiver) return
      this.updateStatus({
        ...this.status,
        state: 'disconnected',
        message: 'FCM transport disconnected; automatic reconnection is in progress.',
      })
    })

    try {
      await receiver.connect()
      const token = receiver.fcmToken
      const credentials = await receiver.registerIfNeeded()
      let backendRegistered = false
      let tileRegistered = false
      let locationSynchronized = false
      let topicMembershipConfirmed = false
      try {
        activeBackendUserId = await this.registerEarthquakeNetworkBackend(
          token,
          activeBackendUserId,
        )
        backendRegistered = true
      } catch (error) {
        this.logger.error(
          'EarthquakeService',
          'Earthquake Network backend registration failed.',
          error,
        )
      }
      if (activeBackendUserId && backendRegistered) {
        try {
          await this.updateEarthquakeNetworkTile(activeBackendUserId, topics[1] ?? '')
          tileRegistered = true
        } catch (error) {
          this.logger.error('EarthquakeService', 'Earthquake Network tile update failed.', error)
        }
        try {
          await this.updateEarthquakeNetworkLocation(
            activeBackendUserId,
            activeRegisteredLatitude,
            activeRegisteredLongitude,
          )
          activeRegisteredLatitude = this.settings.earthquakeLatitude
          activeRegisteredLongitude = this.settings.earthquakeLongitude
          locationSynchronized = true
        } catch (error) {
          this.logger.error(
            'EarthquakeService',
            'Earthquake Network location synchronization failed.',
            error,
          )
        }
      }
      const installationFid = credentials.fcm.installation.fid
      const previouslySubscribedTopics =
        persisted.topicRegistrationFid === installationFid
          ? persisted.subscribedTopics
          : persisted.credentials?.fcm.installation.fid === installationFid &&
              persisted.lastRegisteredLatitude !== undefined &&
              persisted.lastRegisteredLongitude !== undefined
            ? createEarthquakeTopics(
                persisted.lastRegisteredLatitude,
                persisted.lastRegisteredLongitude,
              )
            : []
      activeSubscribedTopics = previouslySubscribedTopics
      activeTopicRegistrationFid = installationFid
      try {
        await this.synchronizeFirebaseTopics(
          firebase,
          credentials.fcm.installation,
          topics,
          previouslySubscribedTopics,
        )
        activeSubscribedTopics = [...topics]
        topicMembershipConfirmed = true
      } catch (error) {
        this.logger.error(
          'EarthquakeService',
          'Official Firebase topic membership synchronization failed; the receiver will remain connected.',
          error,
        )
      }
      await this.saveReceiverState({
        credentials,
        persistentIds: receiver.persistentIds.slice(-500),
        subscribedTopics: activeSubscribedTopics,
        topicRegistrationFid: activeTopicRegistrationFid,
        ...(activeBackendUserId ? { backendUserId: activeBackendUserId } : {}),
        ...(activeRegisteredLatitude === undefined
          ? {}
          : { lastRegisteredLatitude: activeRegisteredLatitude }),
        ...(activeRegisteredLongitude === undefined
          ? {}
          : { lastRegisteredLongitude: activeRegisteredLongitude }),
      })
      const message = !topicMembershipConfirmed
        ? 'FCM transport connected, but Firebase topic membership could not be confirmed.'
        : !backendRegistered
          ? 'FCM topics are subscribed, but Earthquake Network backend registration failed.'
          : !tileRegistered || !locationSynchronized
            ? 'FCM topics are subscribed; Earthquake Network location metadata is incomplete.'
            : 'FCM token, topics, tile, and fixed location are registered.'
      this.updateStatus({
        state: 'connected',
        topics,
        subscribedTopics: topicMembershipConfirmed ? topics : [],
        token,
        ...(activeBackendUserId ? { backendUserId: activeBackendUserId } : {}),
        backendRegistered,
        tileRegistered,
        locationSynchronized,
        topicMembershipConfirmed,
        firebaseInstallationId: credentials.fcm.installation.fid,
        gcmAndroidId: credentials.gcm.androidId,
        gcmAppId: credentials.gcm.appId,
        firebaseProjectId: credentials.config.projectId,
        packageId: credentials.config.bundleId,
        installationCreatedAt: new Date(credentials.fcm.installation.createdAt).toISOString(),
        authTokenExpiresAt: new Date(
          credentials.fcm.installation.createdAt + credentials.fcm.installation.expiresIn,
        ).toISOString(),
        persistentMessageCount: receiver.persistentIds.length,
        lastCheckedAt: new Date().toISOString(),
        message,
      })
      this.logger.info('EarthquakeService', 'FCM receiver connected.', {
        topics,
        subscribedTopics: topicMembershipConfirmed ? topics : [],
        token,
        backendUserId: activeBackendUserId,
        backendRegistered,
        tileRegistered,
        locationSynchronized,
        topicMembershipConfirmed,
        firebaseInstallationId: credentials.fcm.installation.fid,
        gcmAndroidId: credentials.gcm.androidId,
        gcmAppId: credentials.gcm.appId,
        firebaseProjectId: credentials.config.projectId,
        packageId: credentials.config.bundleId,
        installationCreatedAt: new Date(credentials.fcm.installation.createdAt).toISOString(),
        authTokenExpiresAt: new Date(
          credentials.fcm.installation.createdAt + credentials.fcm.installation.expiresIn,
        ).toISOString(),
        persistentMessageCount: receiver.persistentIds.length,
        latitude: this.settings.earthquakeLatitude,
        longitude: this.settings.earthquakeLongitude,
      })
    } catch (error) {
      receiver.destroy()
      if (this.receiver === receiver) this.receiver = null
      this.updateStatus({
        state: 'error',
        topics,
        subscribedTopics: [],
        lastCheckedAt: new Date().toISOString(),
        message: error instanceof Error ? error.message : 'FCM connection failed.',
      })
      this.logger.error('EarthquakeService', 'FCM receiver could not connect.', error)
    }
    return this.getStatus()
  }

  private loadFirebaseConfig(): Types.FirebaseConfig | null {
    const serialized = process.env.EARTHQUAKE_FIREBASE_CONFIG
    if (!serialized) return { ...EARTHQUAKE_NETWORK_FIREBASE_CONFIG }
    try {
      return parseFirebaseConfig(JSON.parse(serialized) as unknown)
    } catch (error) {
      this.logger.warn('EarthquakeService', 'Firebase client configuration is invalid.', error)
      return null
    }
  }

  private async registerEarthquakeNetworkBackend(
    token: string,
    existingUserId?: string,
  ): Promise<string> {
    const response = await httpFetch(EARTHQUAKE_NETWORK_REGISTER_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({
        u_id: existingUserId ?? '0',
        r_id: token,
        lat: String(this.settings.earthquakeLatitude),
        lon: String(this.settings.earthquakeLongitude),
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error(`Earthquake Network registration returned HTTP ${response.status}.`)
    }
    const userId = (await response.text()).trim()
    if (!DIGITS_PATTERN.test(userId) || userId === '0') {
      throw new Error('Earthquake Network registration returned an invalid user id.')
    }
    this.logger.info('EarthquakeService', 'FCM token registered with Earthquake Network backend.', {
      endpoint: EARTHQUAKE_NETWORK_REGISTER_URL,
      request: {
        u_id: existingUserId ?? '0',
        r_id: token,
        lat: this.settings.earthquakeLatitude,
        lon: this.settings.earthquakeLongitude,
      },
      response: { backendUserId: userId },
    })
    return userId
  }

  private async updateEarthquakeNetworkTile(userId: string, tile: string): Promise<void> {
    if (!tile) throw new Error('Earthquake Network tile topic is empty.')
    const response = await httpFetch(EARTHQUAKE_NETWORK_UPDATE_TILE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({ u_id: userId, tile }),
      signal: AbortSignal.timeout(15_000),
    })
    await response.body?.cancel().catch(() => undefined)
    if (!response.ok) {
      throw new Error(`Earthquake Network tile update returned HTTP ${response.status}.`)
    }
    this.logger.info('EarthquakeService', 'Earthquake Network tile registration updated.', {
      endpoint: EARTHQUAKE_NETWORK_UPDATE_TILE_URL,
      backendUserId: userId,
      tile,
    })
  }

  private async updateEarthquakeNetworkLocation(
    userId: string,
    previousLatitude?: number,
    previousLongitude?: number,
  ): Promise<void> {
    const latitude = this.settings.earthquakeLatitude
    const longitude = this.settings.earthquakeLongitude
    const changed =
      previousLatitude === undefined ||
      previousLongitude === undefined ||
      Math.abs(latitude - previousLatitude) >= 0.1 ||
      Math.abs(longitude - previousLongitude) >= 0.1
    const request = {
      u_id: userId,
      lat: String(latitude),
      lon: String(longitude),
      acc: '-1',
      upd: changed ? '1' : '0',
    }
    const response = await httpFetch(EARTHQUAKE_NETWORK_UPDATE_LOCATION_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams(request),
      signal: AbortSignal.timeout(15_000),
    })
    await response.body?.cancel().catch(() => undefined)
    if (!response.ok) {
      throw new Error(`Earthquake Network location update returned HTTP ${response.status}.`)
    }
    this.logger.info('EarthquakeService', 'Earthquake Network fixed location synchronized.', {
      endpoint: EARTHQUAKE_NETWORK_UPDATE_LOCATION_URL,
      request,
    })
  }

  private async refreshFirebaseInstallationIfNeeded(
    credentials: Types.Credentials,
    firebase: Types.FirebaseConfig,
    vapidKey: string,
  ): Promise<Types.Credentials | undefined> {
    const expectedConfig = {
      bundleId: EARTHQUAKE_NETWORK_PACKAGE_ID,
      projectId: firebase.projectId,
      vapidKey,
    }
    if (JSON.stringify(credentials.config) !== JSON.stringify(expectedConfig)) return undefined

    const installation = credentials.fcm.installation
    const refreshBufferMs = 60 * 60 * 1000
    if (Date.now() + refreshBufferMs < installation.createdAt + installation.expiresIn) {
      return credentials
    }

    try {
      const endpoint =
        `https://firebaseinstallations.googleapis.com/v1/projects/` +
        `${encodeURIComponent(firebase.projectId)}/installations/` +
        `${encodeURIComponent(installation.fid)}/authTokens:generate`
      const response = await httpFetch(endpoint, {
        method: 'POST',
        headers: {
          authorization: `FIS_v2 ${installation.refreshToken}`,
          'content-type': 'application/json',
          'x-goog-api-key': firebase.apiKey,
        },
        body: JSON.stringify({ installation: { sdkVersion: 'a:19.1.2' } }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error(`Firebase installation refresh returned HTTP ${response.status}.`)
      }
      const refreshed = parseFirebaseAuthTokenResponse((await response.json()) as unknown)
      const expiresIn = Number.parseInt(refreshed.expiresIn.slice(0, -1), 10) * 1000
      const updated = structuredClone(credentials)
      updated.fcm.installation = {
        ...installation,
        token: refreshed.token,
        createdAt: Date.now(),
        expiresIn,
      }
      this.logger.info('EarthquakeService', 'Firebase installation auth token refreshed.', {
        firebaseInstallationId: installation.fid,
        installationAuthToken: refreshed.token,
        refreshedAt: new Date(updated.fcm.installation.createdAt).toISOString(),
        expiresAt: new Date(
          updated.fcm.installation.createdAt + updated.fcm.installation.expiresIn,
        ).toISOString(),
        expiresInMs: updated.fcm.installation.expiresIn,
      })
      return updated
    } catch (error) {
      this.logger.warn(
        'EarthquakeService',
        'Firebase installation refresh failed; a new installation will be registered.',
        error,
      )
      return undefined
    }
  }

  private async synchronizeFirebaseTopics(
    firebase: Types.FirebaseConfig,
    installation: Types.InstallationData,
    desiredTopics: string[],
    previousTopics: string[],
  ): Promise<void> {
    for (const topic of desiredTopics) {
      await this.changeFirebaseTopicMembership(firebase, installation, topic, 'subscribe')
    }
    for (const topic of previousTopics) {
      if (!desiredTopics.includes(topic)) {
        await this.changeFirebaseTopicMembership(firebase, installation, topic, 'unsubscribe')
      }
    }
  }

  private async changeFirebaseTopicMembership(
    firebase: Types.FirebaseConfig,
    installation: Types.InstallationData,
    topic: string,
    operation: 'subscribe' | 'unsubscribe',
  ): Promise<void> {
    const endpoint = createFirebaseTopicMembershipUrl(
      firebase.projectId,
      installation.fid,
      topic,
      operation,
    )
    const response = await httpFetch(endpoint, {
      method: 'POST',
      headers: {
        'x-goog-api-key': firebase.apiKey,
        'x-goog-firebase-installations-auth': installation.token,
      },
      signal: AbortSignal.timeout(15_000),
    })
    const responseBody = await response.text()
    const details = {
      endpoint,
      operation,
      topic,
      firebaseInstallationId: installation.fid,
      projectId: firebase.projectId,
      status: response.status,
      statusText: response.statusText,
      responseBody,
    }
    if (!response.ok) {
      this.logger.error('EarthquakeService', 'Firebase topic membership request failed.', details)
      throw new Error(
        `Firebase topic ${operation} failed for ${topic} with HTTP ${response.status}.`,
      )
    }
    this.logger.info('EarthquakeService', 'Firebase topic membership confirmed.', details)
  }

  private async receiveEnvelope(
    envelope: Types.MessageEnvelope,
    receiver: PushReceiver,
  ): Promise<void> {
    this.logger.info('EarthquakeService', 'Raw FCM message received.', envelope)
    try {
      const data = envelope.message.data ?? {}
      if (isIgnoredMessage(data)) return
      const earthquake = parseEarthquakeEnvelope(
        envelope,
        this.settings.earthquakeLatitude,
        this.settings.earthquakeLongitude,
      )
      if (earthquake) {
        await this.processEarthquake(earthquake)
      } else {
        this.logger.warn('EarthquakeService', 'An FCM message had no valid earthquake coordinates.')
      }
      const persistentIds = receiver.persistentIds.slice(-500)
      this.status = {
        ...this.status,
        persistentMessageCount: receiver.persistentIds.length,
      }
      this.emitStatus()
      this.persistPersistentIdsInBackground(persistentIds, receiver)
    } catch (error) {
      this.logger.error(
        'EarthquakeService',
        'FCM earthquake message could not be processed.',
        error,
      )
    }
  }

  private persistPersistentIdsInBackground(persistentIds: string[], receiver: PushReceiver): void {
    if (this.receiver !== receiver) return
    if (this.receiverState) {
      this.receiverState = { ...this.receiverState, persistentIds }
    }
    this.pendingPersistentIds = persistentIds
    if (this.persistentIdsFlushPromise) return

    const flush = (async () => {
      while (this.pendingPersistentIds !== null) {
        const nextPersistentIds = this.pendingPersistentIds
        this.pendingPersistentIds = null
        if (this.receiver !== receiver) return
        const baseState = this.receiverState ?? (await this.loadReceiverState())
        if (this.receiver !== receiver) return
        await this.saveReceiverState({
          ...baseState,
          persistentIds: nextPersistentIds,
        })
      }
    })()
      .catch((error: unknown) => {
        this.logger.warn(
          'EarthquakeService',
          'FCM persistent message IDs could not be persisted.',
          error,
        )
      })
      .finally(() => {
        if (this.persistentIdsFlushPromise === flush) {
          this.persistentIdsFlushPromise = null
        }
      })
    this.persistentIdsFlushPromise = flush
  }

  private async processEarthquake(
    earthquake: EarthquakeEvent,
    source: EarthquakeProcessingSource = 'receiver',
  ): Promise<EarthquakeReceivedEvent> {
    const title = this.createSessionTitle(earthquake)
    const { session, persistence } = await this.storage.prepareEarthquakeSession(earthquake, title)
    void persistence.catch((error: unknown) => {
      this.logger.error('EarthquakeService', 'Earthquake session could not be persisted.', error)
    })
    const suppressedForStartup =
      source === 'receiver' && isWithinStartupAlertQuietPeriod(this.startedAtMs)
    const shouldNotify = !suppressedForStartup && this.shouldNotify(earthquake)
    if (suppressedForStartup) {
      this.logger.info('EarthquakeService', 'Event received during startup quiet period.', {
        id: earthquake.id,
        kind: earthquake.kind,
        occurredAt: earthquake.occurredAt,
        receivedAt: earthquake.receivedAt,
      })
    }
    const presentation = this.resolvePresentation(earthquake, shouldNotify)
    const received: EarthquakeReceivedEvent = {
      session,
      presentation,
      shouldAlarm: this.shouldPlayAlarm(earthquake, presentation),
    }
    if (presentation === 'fullscreen') {
      await this.showFullscreenWindow()
    }
    this.earthquakeListeners.forEach((listener) => {
      listener(received)
    })
    if (shouldNotify) {
      this.showNativeNotification(earthquake, title, session.id)
    }
    return received
  }

  private shouldNotify(earthquake: EarthquakeEvent): boolean {
    if (earthquake.kind === 'realtime') {
      return this.settings.realtimeAlertsEnabled && (earthquake.estimatedIntensity ?? 0) >= 1.5
    }
    if (!this.settings.seismicNotificationsEnabled) return false
    const magnitude = earthquake.magnitude ?? 0
    const distance = earthquake.distanceKm ?? Number.POSITIVE_INFINITY
    return (
      magnitude >= this.settings.seismicMinimumMagnitude &&
      distance <= this.settings.seismicMaximumDistanceKm
    )
  }

  private resolvePresentation(
    earthquake: EarthquakeEvent,
    shouldNotify: boolean,
  ): EarthquakeReceivedEvent['presentation'] {
    if (!shouldNotify) return 'none'
    if (earthquake.kind === 'seismic-network') {
      return this.settings.seismicNotificationPresentation
    }
    if (this.settings.realtimeNotificationPresentation === 'normal') return 'normal'
    return 'fullscreen'
  }

  private async showFullscreenWindow(): Promise<void> {
    const existing = this.windowController.getWindow()
    if (existing && !existing.isDestroyed()) {
      this.enterFullscreen(existing, false)
      return
    }
    try {
      const created = await this.windowController.ensureWindowForAlert()
      if (created && !created.isDestroyed()) {
        this.enterFullscreen(created, true)
      }
    } catch (error) {
      this.logger.error('EarthquakeService', 'Alert window could not be opened.', error)
    }
  }

  private enterFullscreen(window: BrowserWindow, createdForAlert: boolean): void {
    if (!this.fullscreenWindowState) {
      this.fullscreenWindowState = {
        bounds: window.getNormalBounds(),
        maximized: window.isMaximized(),
        visible: createdForAlert ? false : window.isVisible(),
        createdForAlert,
      }
    }
    this.clearFullscreenRetries()
    if (window.isMinimized()) window.restore()
    window.show()
    const displayBounds = screen.getDisplayMatching(window.getBounds()).bounds
    if (window.isMaximized()) window.unmaximize()
    window.setBounds(displayBounds)
    window.setAlwaysOnTop(true, 'screen-saver')
    window.setFullScreen(true)
    window.focus()
    this.fullscreenRetryTimers = [150, 500].map((delay) =>
      setTimeout(() => {
        if (window.isDestroyed() || window.isFullScreen()) return
        window.setBounds(displayBounds)
        window.setFullScreen(true)
        window.show()
        window.focus()
      }, delay),
    )
  }

  public dismissFullscreen(): void {
    this.clearFullscreenRetries()
    const previous = this.fullscreenWindowState
    this.fullscreenWindowState = null
    const window = this.windowController.getWindow()
    if (!window || window.isDestroyed()) return
    let restored = false
    const restoreWindow = (): void => {
      if (restored || window.isDestroyed()) return
      restored = true
      window.setAlwaysOnTop(this.settings.alwaysOnTop)
      if (!previous) return
      if (previous.maximized) window.maximize()
      else window.setBounds(previous.bounds)
      if (!previous.visible) {
        if (
          previous.createdForAlert &&
          this.windowController.shouldCloseAfterFullscreenDismiss?.()
        ) {
          window.close()
        } else {
          window.hide()
        }
      }
    }
    if (!window.isFullScreen()) {
      restoreWindow()
      return
    }
    window.once('leave-full-screen', () => {
      setTimeout(restoreWindow, 100)
    })
    window.setFullScreen(false)
    setTimeout(restoreWindow, 750)
  }

  private clearFullscreenRetries(): void {
    this.fullscreenRetryTimers.forEach((timer) => {
      clearTimeout(timer)
    })
    this.fullscreenRetryTimers = []
  }

  private shouldPlayAlarm(
    earthquake: EarthquakeEvent,
    presentation: EarthquakeReceivedEvent['presentation'],
  ): boolean {
    if (presentation !== 'fullscreen' || earthquake.kind !== 'realtime') return false
    if (this.settings.realtimeSilentWhenMild && (earthquake.estimatedIntensity ?? 0) < 3) {
      return false
    }
    return true
  }

  private showNativeNotification(
    earthquake: EarthquakeEvent,
    title: string,
    sessionId: string,
  ): void {
    try {
      if (Notification.isSupported()) {
        const body = `${title}${earthquake.distanceKm === undefined ? '' : ` · ${earthquake.distanceKm.toFixed(0)} km`}`
        const protocolUrl = this.notificationProtocol
          ? createEarthquakeNotificationUrl(sessionId)
          : null
        const notification = new Notification(
          process.platform === 'win32' && protocolUrl
            ? {
                toastXml: createWindowsEarthquakeToastXml(
                  body,
                  protocolUrl,
                  earthquake.kind === 'realtime',
                ),
              }
            : {
                body,
                silent: earthquake.kind === 'realtime',
              },
        )
        const cleanup = (): void => {
          this.activeNotifications.delete(notification)
        }
        notification.on('click', () => {
          cleanup()
          this.openNotification(sessionId)
        })
        notification.on('close', cleanup)
        notification.on('failed', cleanup)
        this.activeNotifications.add(notification)
        notification.show()
      } else {
        this.logger.warn('EarthquakeService', 'Native notifications are not supported.')
      }
    } catch (error) {
      this.logger.warn('EarthquakeService', 'Native earthquake notification failed.', error)
    }
  }

  private createSessionTitle(earthquake: EarthquakeEvent): string {
    const magnitude =
      earthquake.magnitude === undefined ? '' : `M${earthquake.magnitude.toFixed(1)} `
    const place =
      earthquake.place ?? `${earthquake.latitude.toFixed(2)}, ${earthquake.longitude.toFixed(2)}`
    return `${magnitude}${place}`.trim()
  }

  private scheduleNextCheck(): void {
    if (this.checkTimer) clearTimeout(this.checkTimer)
    const intervalMs = this.settings.fcmCheckIntervalMinutes * 60_000
    const deadline = Date.now() + intervalMs
    const nextCheckAt = new Date(deadline).toISOString()
    this.status = { ...this.status, nextCheckAt }
    this.emitStatus()
    const scheduleRemaining = (): void => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        this.checkTimer = null
        void this.refresh()
        return
      }
      this.checkTimer = setTimeout(scheduleRemaining, Math.min(remaining, 2_147_000_000))
    }
    scheduleRemaining()
  }

  private updateStatus(status: EarthquakeServiceStatus): void {
    this.status = status
    this.emitStatus()
  }

  private emitStatus(): void {
    const snapshot = this.getStatus()
    this.statusListeners.forEach((listener) => {
      listener(snapshot)
    })
  }

  private async loadReceiverState(): Promise<ReceiverState> {
    try {
      const value: unknown = JSON.parse(
        await readFile(join(this.dataRoot, 'fcm-state.json'), 'utf8'),
      )
      const encrypted = parseLegacyEncryptedReceiverState(value)
      if (encrypted) {
        if (!safeStorage.isEncryptionAvailable()) {
          const empty: ReceiverState = { persistentIds: [], subscribedTopics: [] }
          this.receiverState = empty
          return empty
        }
        const decrypted = safeStorage.decryptString(Buffer.from(encrypted.encrypted, 'base64'))
        const migrated = parseReceiverState(JSON.parse(decrypted) as unknown)
        await this.saveReceiverState(migrated)
        return migrated
      }
      const parsed = parseReceiverState(value)
      this.receiverState = parsed
      return parsed
    } catch {
      const empty: ReceiverState = { persistentIds: [], subscribedTopics: [] }
      this.receiverState = empty
      return empty
    }
  }

  private async saveReceiverState(state: ReceiverState): Promise<void> {
    const validated = parseReceiverState(state)
    this.receiverState = validated
    const operation = this.stateWriteTail
      .catch(() => undefined)
      .then(() =>
        writeFile(
          join(this.dataRoot, 'fcm-state.json'),
          `${JSON.stringify(validated, null, 2)}\n`,
          {
            encoding: 'utf8',
            mode: 0o600,
          },
        ),
      )
    this.stateWriteTail = operation
    await operation
  }
}
