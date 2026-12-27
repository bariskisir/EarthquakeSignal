import { APP_AUTHOR_URL } from '@shared/appInfo'
import { EARTHQUAKE_FILTERS, LOG_LEVELS, SIDEBAR_WIDTH_LIMITS } from '@shared/constants'
import { IpcChannel } from '@shared/IpcChannel'
import type {
  BootstrapPayload,
  DesktopPlatform,
  EarthquakeEventKind,
  EarthquakeFilter,
  EarthquakeNotificationOpenEvent,
  EarthquakeReceivedEvent,
  EarthquakeServiceStatus,
  LogLevel,
  RendererLogEntry,
  SidebarState,
  UpdateStateEvent,
} from '@shared/types'
import { app, type BrowserWindow, ipcMain, shell, type WebContents } from 'electron'
import { configureStartOnLogin } from '../app/Startup'
import type { EarthquakeService } from '../earthquake/EarthquakeService'
import type { Logger } from '../logging/Logger'
import type { SessionStore } from '../sessions/SessionStore'
import { settingsPatchSchema } from '../settings/SettingsSchema'
import type { SettingsStore } from '../settings/SettingsStore'
import type { TrayManager } from '../tray/TrayManager'
import type { UpdateService } from '../updates/UpdateService'
import type { WindowManager } from '../window/WindowManager'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const parseUuid = (input: unknown): string => {
  if (typeof input !== 'string' || !UUID_PATTERN.test(input)) {
    throw new Error('Invalid session identifier.')
  }
  return input
}

const parseSessionRename = (input: unknown): { id: string; title: string } => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid session rename payload.')
  }
  const record = input as Record<string, unknown>
  const id = parseUuid(record.id)
  if (typeof record.title !== 'string') throw new Error('Invalid session title.')
  const title = record.title.trim()
  if (title.length < 1 || title.length > 200) throw new Error('Invalid session title.')
  return { id, title }
}

const parseRendererLogEntry = (input: unknown): RendererLogEntry | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (typeof record.level !== 'string' || !LOG_LEVELS.includes(record.level as LogLevel)) {
    return null
  }
  if (typeof record.module !== 'string' || typeof record.message !== 'string') return null
  const module = record.module.trim()
  const message = record.message.trim()
  if (
    module.length === 0 ||
    module.length > 100 ||
    message.length === 0 ||
    message.length > 1_000
  ) {
    return null
  }
  if (record.details !== undefined) {
    if (typeof record.details !== 'string' || record.details.length > 8_000) return null
    return { level: record.level as LogLevel, module, message, details: record.details }
  }
  return { level: record.level as LogLevel, module, message }
}

const parseEarthquakeTestKind = (input: unknown): EarthquakeEventKind => {
  if (input === 'realtime' || input === 'seismic-network') return input
  throw new Error('Invalid earthquake test kind.')
}

const parseEarthquakeFilter = (input: unknown): EarthquakeFilter => {
  if (typeof input === 'string' && EARTHQUAKE_FILTERS.includes(input as EarthquakeFilter)) {
    return input as EarthquakeFilter
  }
  throw new Error('Invalid earthquake filter.')
}

const parseSidebarState = (input: unknown): SidebarState => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid sidebar state.')
  }
  const record = input as Record<string, unknown>
  if (typeof record.open !== 'boolean') throw new Error('Invalid sidebar state.')
  if (record.width !== undefined) {
    if (
      typeof record.width !== 'number' ||
      !Number.isInteger(record.width) ||
      record.width < SIDEBAR_WIDTH_LIMITS.min ||
      record.width > SIDEBAR_WIDTH_LIMITS.max
    ) {
      throw new Error('Invalid sidebar width.')
    }
    return { open: record.open, width: record.width }
  }
  return { open: record.open }
}

const TRUSTED_EXTERNAL_ORIGINS = new Set(['https://github.com', APP_AUTHOR_URL])

export interface IpcServices {
  settingsStore: SettingsStore
  sessionStore: SessionStore
  earthquake: EarthquakeService
  tray: TrayManager
  updater: UpdateService
  logger: Logger
  windowManager: WindowManager
  onWindowBootstrapped?: (window: BrowserWindow) => void
  onEarthquakeEvent?: (event: EarthquakeReceivedEvent) => void
  onNotificationOpenEvent?: (event: EarthquakeNotificationOpenEvent) => void
}

const toDesktopPlatform = (platform: NodeJS.Platform): DesktopPlatform => {
  if (platform === 'darwin' || platform === 'linux') return platform
  return 'win32'
}

export const removeIpcHandlers = (): void => {
  for (const channel of Object.values(IpcChannel)) ipcMain.removeHandler(channel)
  ipcMain.removeAllListeners(IpcChannel.LogWrite)
}

export const attachWindowIpcEvents = (window: BrowserWindow): void => {
  const sendMaximized = (maximized: boolean): void => {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.WindowMaximizedChanged, maximized)
  }
  window.on('maximize', () => sendMaximized(true))
  window.on('unmaximize', () => sendMaximized(false))
}

export const registerIpc = (
  windowTarget: BrowserWindow | (() => BrowserWindow | null),
  services: IpcServices,
): void => {
  removeIpcHandlers()

  const getWindow = typeof windowTarget === 'function' ? windowTarget : () => windowTarget

  const assertSender = (sender: WebContents): BrowserWindow => {
    const window = getWindow()
    if (!window || window.isDestroyed() || sender.id !== window.webContents.id) {
      throw new Error('Untrusted IPC sender.')
    }
    return window
  }

  const send = <T>(channel: IpcChannel, payload: T): void => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
  }

  services.updater.initialize((event: UpdateStateEvent) => send(IpcChannel.UpdateState, event))
  services.earthquake.onStatus((status: EarthquakeServiceStatus) =>
    send(IpcChannel.EarthquakeStatus, status),
  )
  services.earthquake.onEarthquake((earthquake: EarthquakeReceivedEvent) => {
    if (services.onEarthquakeEvent) services.onEarthquakeEvent(earthquake)
    else send(IpcChannel.EarthquakeReceived, earthquake)
  })
  services.earthquake.onNotificationOpen((event: EarthquakeNotificationOpenEvent) => {
    if (services.onNotificationOpenEvent) services.onNotificationOpenEvent(event)
    else send(IpcChannel.EarthquakeNotificationOpened, event)
  })
  if (typeof windowTarget !== 'function') attachWindowIpcEvents(windowTarget)

  ipcMain.handle(IpcChannel.AppBootstrap, async (event): Promise<BootstrapPayload> => {
    const window = assertSender(event.sender)
    const settings = await services.settingsStore.loadSettings()
    if (!window.isDestroyed()) {
      window.setAlwaysOnTop(settings.alwaysOnTop)
      window.webContents.setZoomFactor(settings.pageZoom)
      window.setContentProtection(settings.contentProtection)
      window.setSkipTaskbar(process.platform === 'linux' ? false : !settings.showTaskbar)
    }

    const updateState = services.updater.getState()
    if (updateState.state !== 'idle') {
      send(IpcChannel.UpdateState, updateState)
    }

    const sessions = await services.sessionStore.listSessions()
    if (!window.isDestroyed()) {
      services.onWindowBootstrapped?.(window)
    }
    return {
      settings,
      sessions,
      currentSession: null,
      sidebar: services.windowManager.getSidebarState(),
      platform: toDesktopPlatform(process.platform),
      version: app.getVersion(),
      earthquakeStatus: services.earthquake.getStatus(),
    }
  })

  ipcMain.handle(IpcChannel.SettingsSave, async (event, input: unknown) => {
    const window = assertSender(event.sender)
    const patch = settingsPatchSchema.parse(input)
    if (process.platform === 'win32' && patch.startOnStartup === true) {
      patch.showTrayIcon = true
    }
    const saved = await services.settingsStore.updateSettings(patch)
    if (patch.startOnStartup !== undefined) {
      configureStartOnLogin(app, process.platform, saved.startOnStartup)
    }
    if (!window.isDestroyed()) {
      window.setAlwaysOnTop(saved.alwaysOnTop)
      window.setContentProtection(saved.contentProtection)
      window.setSkipTaskbar(process.platform === 'linux' ? false : !saved.showTaskbar)
      window.webContents.setZoomFactor(saved.pageZoom)
    }
    services.tray.applySettings(saved)
    services.updater.applySettings(saved)
    services.logger.setLevel(saved.logLevel)
    services.earthquake.applySettings(saved)
    return saved
  })

  ipcMain.handle(IpcChannel.SessionGet, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.getSession(parseUuid(input))
  })

  ipcMain.handle(IpcChannel.SessionRename, async (event, input: unknown) => {
    assertSender(event.sender)
    const { id, title } = parseSessionRename(input)
    return services.sessionStore.renameSession(id, title)
  })

  ipcMain.handle(IpcChannel.SessionDelete, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.deleteSession(parseUuid(input))
  })

  ipcMain.handle(IpcChannel.SessionDeleteAll, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.deleteAllSessions(parseEarthquakeFilter(input))
  })

  ipcMain.handle(IpcChannel.WindowAlwaysOnTop, (event, input: unknown) => {
    const window = assertSender(event.sender)
    if (typeof input !== 'boolean') throw new Error('Invalid window preference.')
    window.setAlwaysOnTop(input)
  })

  ipcMain.handle(IpcChannel.WindowMinimize, (event) => {
    const window = assertSender(event.sender)
    window.minimize()
  })

  ipcMain.handle(IpcChannel.WindowToggleMaximize, (event) => {
    const window = assertSender(event.sender)
    if (window.isMaximized()) {
      window.unmaximize()
      return false
    }
    window.maximize()
    return true
  })

  ipcMain.handle(IpcChannel.WindowClose, (event) => {
    const window = assertSender(event.sender)
    window.close()
  })

  ipcMain.handle(IpcChannel.WindowIsMaximized, (event) => {
    const window = assertSender(event.sender)
    return window.isMaximized()
  })

  ipcMain.handle(IpcChannel.WindowSidebarStateSet, (event, input: unknown) => {
    assertSender(event.sender)
    services.windowManager.setSidebarState(parseSidebarState(input))
  })

  ipcMain.handle(IpcChannel.ThemeSet, (event, theme: unknown) => {
    const window = assertSender(event.sender)
    if (theme !== 'light' && theme !== 'dark') throw new Error('Invalid theme.')
    window.setBackgroundColor(theme === 'dark' ? '#141416' : '#f8f8fa')
    if (process.platform === 'darwin') {
      window.setTitleBarOverlay({
        color: theme === 'dark' ? '#18181b' : '#f2f2f5',
        symbolColor: theme === 'dark' ? '#ffffff99' : '#00000099',
        height: 42,
      })
    }
  })

  ipcMain.handle(IpcChannel.ShellOpenExternal, async (event, input: unknown) => {
    assertSender(event.sender)
    if (typeof input !== 'string') throw new Error('Invalid external URL.')
    const url = new URL(input)
    if (!TRUSTED_EXTERNAL_ORIGINS.has(url.origin)) throw new Error('This URL is not allowed.')
    await shell.openExternal(url.toString())
  })

  ipcMain.handle(IpcChannel.LogsOpenDirectory, async (event) => {
    assertSender(event.sender)
    const error = await shell.openPath(services.logger.getLogsDirectory())
    if (error) throw new Error(error)
  })

  ipcMain.on(IpcChannel.LogWrite, (event, input: unknown) => {
    assertSender(event.sender)
    const entry = parseRendererLogEntry(input)
    if (entry) services.logger.writeRenderer(entry)
  })

  ipcMain.handle(IpcChannel.UpdatesCheck, async (event) => {
    assertSender(event.sender)
    await services.updater.checkForUpdates()
  })

  ipcMain.handle(IpcChannel.UpdatesInstall, async (event) => {
    assertSender(event.sender)
    await services.updater.quitAndInstall()
  })

  ipcMain.handle(IpcChannel.EarthquakeRefresh, async (event) => {
    assertSender(event.sender)
    return services.earthquake.refresh()
  })

  ipcMain.handle(IpcChannel.EarthquakeResetRegistration, async (event) => {
    assertSender(event.sender)
    return services.earthquake.resetRegistration()
  })

  ipcMain.handle(IpcChannel.EarthquakeTest, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.earthquake.test(parseEarthquakeTestKind(input))
  })

  ipcMain.handle(IpcChannel.EarthquakeDismissFullscreen, (event) => {
    assertSender(event.sender)
    services.earthquake.dismissFullscreen()
  })
}
