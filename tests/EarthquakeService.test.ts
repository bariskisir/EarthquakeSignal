import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import { SessionStore } from '../src/main/sessions/SessionStore'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import type { EarthquakeReceivedEvent, SessionDocument } from '../src/shared/types'

const electronMock = vi.hoisted(() => {
  const shownNotifications: Array<Record<string, unknown>> = []
  class MockNotification {
    public static isSupported = vi.fn(() => true)
    private readonly options: Record<string, unknown>
    public constructor(options: Record<string, unknown>) {
      this.options = options
    }
    public on = vi.fn()
    public show = vi.fn(() => {
      shownNotifications.push(this.options)
    })
  }
  return {
    shownNotifications,
    Notification: MockNotification,
    powerMonitor: {
      on: vi.fn(),
      removeListener: vi.fn(),
    },
    safeStorage: {
      isEncryptionAvailable: vi.fn(() => false),
      decryptString: vi.fn(() => ''),
    },
    screen: {
      getDisplayMatching: vi.fn(() => ({
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      })),
    },
  }
})

vi.mock('electron', () => ({
  Notification: electronMock.Notification,
  powerMonitor: electronMock.powerMonitor,
  safeStorage: electronMock.safeStorage,
  screen: electronMock.screen,
}))

vi.mock('@eneris/push-receiver', () => ({
  default: vi.fn(),
}))

import { EarthquakeService } from '../src/main/earthquake/EarthquakeService'

const createMockWindow = (): BrowserWindow =>
  ({
    getNormalBounds: vi.fn(() => ({ x: 10, y: 10, width: 1180, height: 760 })),
    getBounds: vi.fn(() => ({ x: 10, y: 10, width: 1180, height: 760 })),
    isMaximized: vi.fn(() => false),
    isVisible: vi.fn(() => true),
    isMinimized: vi.fn(() => false),
    isDestroyed: vi.fn(() => false),
    isFullScreen: vi.fn(() => false),
    restore: vi.fn(),
    show: vi.fn(),
    unmaximize: vi.fn(),
    setBounds: vi.fn(),
    setAlwaysOnTop: vi.fn(),
    setFullScreen: vi.fn(),
    focus: vi.fn(),
    once: vi.fn(),
    maximize: vi.fn(),
    hide: vi.fn(),
  }) as unknown as BrowserWindow

const createMockLogger = (): AppLogger => ({
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
})

let rootPath = ''
let service: EarthquakeService | null = null

beforeEach(async () => {
  electronMock.shownNotifications.length = 0
  rootPath = await mkdtemp(join(tmpdir(), 'earthquake-signal-service-'))
})

afterEach(async () => {
  service?.dispose()
  service = null
  vi.restoreAllMocks()
  await rm(rootPath, { recursive: true, force: true })
})

describe('EarthquakeService alert latency', () => {
  it('dispatches fullscreen alert and notification before session disk persistence resolves', async () => {
    const store = new SessionStore(rootPath)
    await store.initialize()

    let releasePersistence: (session: SessionDocument) => void = () => undefined
    const persistenceBlocked = new Promise<SessionDocument>((resolve) => {
      releasePersistence = resolve
    })

    const originalPrepare = store.prepareEarthquakeSession.bind(store)
    vi.spyOn(store, 'prepareEarthquakeSession').mockImplementation(async (earthquake, title) => {
      const prepared = await originalPrepare(earthquake, title)
      return {
        session: prepared.session,
        persistence: persistenceBlocked.then(() => prepared.persistence),
      }
    })

    const window = createMockWindow()
    const logger = createMockLogger()
    service = new EarthquakeService(
      store,
      logger,
      rootPath,
      window,
      {
        ...DEFAULT_SETTINGS,
        realtimeAlertsEnabled: true,
        realtimeNotificationPresentation: 'fullscreen',
      },
      null,
    )

    const receivedEvents: EarthquakeReceivedEvent[] = []
    service.onEarthquake((event) => receivedEvents.push(event))

    const session = await service.test('realtime')

    expect(receivedEvents).toHaveLength(1)
    expect(receivedEvents[0]?.session.id).toBe(session.id)
    expect(receivedEvents[0]?.presentation).toBe('fullscreen')
    expect(window.setFullScreen).toHaveBeenCalledWith(true)
    expect(electronMock.shownNotifications).toHaveLength(1)

    releasePersistence(session)
    await persistenceBlocked
  })

  it('logs persistence errors without blocking or rejecting the alert flow', async () => {
    const store = new SessionStore(rootPath)
    await store.initialize()

    const originalPrepare = store.prepareEarthquakeSession.bind(store)
    vi.spyOn(store, 'prepareEarthquakeSession').mockImplementation(async (earthquake, title) => {
      const prepared = await originalPrepare(earthquake, title)
      void prepared.persistence.catch(() => undefined)
      return {
        session: prepared.session,
        persistence: Promise.reject(new Error('Disk full')),
      }
    })

    const window = createMockWindow()
    const logger = createMockLogger()
    service = new EarthquakeService(store, logger, rootPath, window, DEFAULT_SETTINGS, null)

    const receivedEvents: EarthquakeReceivedEvent[] = []
    service.onEarthquake((event) => receivedEvents.push(event))

    await service.test('realtime')
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(receivedEvents).toHaveLength(1)
    expect(logger.error).toHaveBeenCalledWith(
      'EarthquakeService',
      'Earthquake session could not be persisted.',
      expect.any(Error),
    )
  })

  it('dispatches real FCM alerts before fcm-state.json persistence finishes', async () => {
    const store = new SessionStore(rootPath)
    await store.initialize()

    const window = createMockWindow()
    const logger = createMockLogger()
    service = new EarthquakeService(
      store,
      logger,
      rootPath,
      window,
      {
        ...DEFAULT_SETTINGS,
        earthquakeLatitude: 39.9,
        earthquakeLongitude: 32.8,
        realtimeAlertsEnabled: true,
        realtimeNotificationPresentation: 'fullscreen',
      },
      null,
    )

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000)

    const events: string[] = []
    service.onEarthquake(() => events.push('alert-dispatched'))

    const internal = service as unknown as {
      receiver: unknown
      receiverState: { persistentIds: string[]; subscribedTopics: string[] }
      saveReceiverState: (state: unknown) => Promise<void>
      receiveEnvelope: (envelope: unknown, receiver: unknown) => Promise<void>
      persistentIdsFlushPromise: Promise<void> | null
    }
    const originalSaveReceiverState = internal.saveReceiverState.bind(service)
    let releaseStateSave: () => void = () => undefined
    const stateSaveGate = new Promise<void>((resolve) => {
      releaseStateSave = resolve
    })
    vi.spyOn(internal, 'saveReceiverState').mockImplementation(async (state) => {
      events.push('state-save-started')
      await stateSaveGate
      await originalSaveReceiverState(state)
      events.push('state-save-finished')
    })

    const fakeReceiver = { persistentIds: ['pid-1', 'pid-2'], destroy: vi.fn() }
    internal.receiver = fakeReceiver
    internal.receiverState = { persistentIds: [], subscribedTopics: ['global', 'x21y12'] }

    await internal.receiveEnvelope(
      {
        persistentId: 'pid-2',
        message: {
          fcmMessageId: 'msg-1',
          data: {
            type: 'eqn',
            code: 'real-eq-1',
            lat: '39.95',
            lon: '32.85',
            mag: '6.2',
            place: 'Ankara',
          },
        },
      },
      fakeReceiver,
    )

    expect(events[0]).toBe('alert-dispatched')
    expect(window.setFullScreen).toHaveBeenCalledWith(true)
    expect(electronMock.shownNotifications).toHaveLength(1)

    releaseStateSave()
    await internal.persistentIdsFlushPromise

    expect(events).toEqual(['alert-dispatched', 'state-save-started', 'state-save-finished'])
    const saved = JSON.parse(await readFile(join(rootPath, 'fcm-state.json'), 'utf8')) as {
      persistentIds: string[]
    }
    expect(saved.persistentIds).toEqual(['pid-1', 'pid-2'])
  })

  it('lazily creates the window for fullscreen alerts and closes it on dismiss when minimized to tray', async () => {
    const store = new SessionStore(rootPath)
    await store.initialize()

    const mockWindow = {
      ...createMockWindow(),
      close: vi.fn(),
    } as unknown as BrowserWindow
    let activeWindow: BrowserWindow | null = null
    const ensureWindowForAlert = vi.fn(async () => {
      activeWindow = mockWindow
      return mockWindow
    })

    const logger = createMockLogger()
    service = new EarthquakeService(
      store,
      logger,
      rootPath,
      {
        getWindow: () => activeWindow,
        ensureWindowForAlert,
        ensureWindowForNotification: vi.fn(async () => mockWindow),
        shouldCloseAfterFullscreenDismiss: () => true,
      },
      {
        ...DEFAULT_SETTINGS,
        realtimeAlertsEnabled: true,
        realtimeNotificationPresentation: 'fullscreen',
      },
      null,
    )

    await service.test('realtime')

    expect(ensureWindowForAlert).toHaveBeenCalledTimes(1)
    expect(mockWindow.setFullScreen).toHaveBeenCalledWith(true)

    service.dismissFullscreen()
    expect((mockWindow as unknown as { close: ReturnType<typeof vi.fn> }).close).toHaveBeenCalled()
  })
})
