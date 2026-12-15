import { APP_AUTHOR_URL } from '@shared/appInfo'
import { EARTHQUAKE_FILTERS, LOG_LEVELS, SIDEBAR_WIDTH_LIMITS } from '@shared/constants'
import { IpcChannel } from '@shared/IpcChannel'
import type {
  AppSettingsPatch,
  BootstrapPayload,
  DesktopPlatform,
  EarthquakeNotificationOpenEvent,
  EarthquakeReceivedEvent,
  EarthquakeServiceStatus,
  UpdateStateEvent,
} from '@shared/types'
import { app, type BrowserWindow, ipcMain, shell, type WebContents } from 'electron'
import { z } from 'zod'
import { configureStartOnLogin } from '../app/Startup'
import type { EarthquakeService } from '../earthquake/EarthquakeService'
import type { Logger } from '../logging/Logger'
import type { SessionStore } from '../sessions/SessionStore'
import { settingsPatchSchema } from '../settings/SettingsSchema'
import type { SettingsStore } from '../settings/SettingsStore'
import type { TrayManager } from '../tray/TrayManager'
import type { UpdateService } from '../updates/UpdateService'
import type { WindowManager } from '../window/WindowManager'

const sessionIdSchema = z.uuid()
const sessionRenameSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),
})
const rendererLogSchema = z.object({
  level: z.enum(LOG_LEVELS),
  module: z.string().trim().min(1).max(100),
  message: z.string().trim().min(1).max(1_000),
  details: z.string().max(8_000).optional(),
})
const earthquakeTestKindSchema = z.enum(['realtime', 'seismic-network'])
const earthquakeFilterSchema = z.enum(EARTHQUAKE_FILTERS)
const sidebarStateSchema = z.object({
  open: z.boolean(),
  width: z.number().int().min(SIDEBAR_WIDTH_LIMITS.min).max(SIDEBAR_WIDTH_LIMITS.max).optional(),
})

const TRUSTED_EXTERNAL_ORIGINS = new Set(['https://github.com', APP_AUTHOR_URL])

interface IpcServices {
  settingsStore: SettingsStore
  sessionStore: SessionStore
  earthquake: EarthquakeService
  tray: TrayManager
  updater: UpdateService
  logger: Logger
  windowManager: WindowManager
}

const toDesktopPlatform = (platform: NodeJS.Platform): DesktopPlatform => {
  if (platform === 'darwin' || platform === 'linux') return platform
  return 'win32'
}

export const removeIpcHandlers = (): void => {
  for (const channel of Object.values(IpcChannel)) ipcMain.removeHandler(channel)
  ipcMain.removeAllListeners(IpcChannel.LogWrite)
}

export const registerIpc = (window: BrowserWindow, services: IpcServices): void => {
  removeIpcHandlers()

  const assertSender = (sender: WebContents): void => {
    if (sender.id !== window.webContents.id) throw new Error('Untrusted IPC sender.')
  }

  const send = <T>(channel: IpcChannel, payload: T): void => {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }

  services.updater.initialize((event: UpdateStateEvent) => send(IpcChannel.UpdateState, event))
  services.earthquake.onStatus((status: EarthquakeServiceStatus) =>
    send(IpcChannel.EarthquakeStatus, status),
  )
  services.earthquake.onEarthquake((earthquake: EarthquakeReceivedEvent) =>
    send(IpcChannel.EarthquakeReceived, earthquake),
  )
  services.earthquake.onNotificationOpen((event: EarthquakeNotificationOpenEvent) =>
    send(IpcChannel.EarthquakeNotificationOpened, event),
  )
  window.on('maximize', () => send(IpcChannel.WindowMaximizedChanged, true))
  window.on('unmaximize', () => send(IpcChannel.WindowMaximizedChanged, false))

  ipcMain.handle(IpcChannel.AppBootstrap, async (event): Promise<BootstrapPayload> => {
    assertSender(event.sender)
    const settings = await services.settingsStore.loadSettings()
    window.setAlwaysOnTop(settings.alwaysOnTop)
    window.webContents.setZoomFactor(settings.pageZoom)
    window.setContentProtection(settings.contentProtection)
    window.setSkipTaskbar(process.platform === 'linux' ? false : !settings.showTaskbar)
    const sessions = await services.sessionStore.listSessions()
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
    assertSender(event.sender)
    const patch = settingsPatchSchema.parse(input) as AppSettingsPatch
    if (process.platform === 'win32' && patch.startOnStartup === true) {
      patch.showTrayIcon = true
    }
    const saved = await services.settingsStore.updateSettings(patch)
    if (patch.startOnStartup !== undefined) {
      configureStartOnLogin(app, process.platform, saved.startOnStartup)
    }
    window.setAlwaysOnTop(saved.alwaysOnTop)
    window.setContentProtection(saved.contentProtection)
    window.setSkipTaskbar(process.platform === 'linux' ? false : !saved.showTaskbar)
    window.webContents.setZoomFactor(saved.pageZoom)
    services.tray.applySettings(saved)
    services.updater.applySettings(saved)
    services.logger.setLevel(saved.logLevel)
    services.earthquake.applySettings(saved)
    return saved
  })

  ipcMain.handle(IpcChannel.SessionGet, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.getSession(sessionIdSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.SessionRename, async (event, input: unknown) => {
    assertSender(event.sender)
    const { id, title } = sessionRenameSchema.parse(input)
    return services.sessionStore.renameSession(id, title)
  })

  ipcMain.handle(IpcChannel.SessionDelete, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.deleteSession(sessionIdSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.SessionDeleteAll, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.deleteAllSessions(earthquakeFilterSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.WindowAlwaysOnTop, (event, input: unknown) => {
    assertSender(event.sender)
    window.setAlwaysOnTop(z.boolean().parse(input))
  })

  ipcMain.handle(IpcChannel.WindowMinimize, (event) => {
    assertSender(event.sender)
    window.minimize()
  })

  ipcMain.handle(IpcChannel.WindowToggleMaximize, (event) => {
    assertSender(event.sender)
    if (window.isMaximized()) {
      window.unmaximize()
      return false
    }
    window.maximize()
    return true
  })

  ipcMain.handle(IpcChannel.WindowClose, (event) => {
    assertSender(event.sender)
    window.close()
  })

  ipcMain.handle(IpcChannel.WindowIsMaximized, (event) => {
    assertSender(event.sender)
    return window.isMaximized()
  })

  ipcMain.handle(IpcChannel.WindowSidebarStateSet, (event, input: unknown) => {
    assertSender(event.sender)
    services.windowManager.setSidebarState(sidebarStateSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.ThemeSet, (event, theme: unknown) => {
    assertSender(event.sender)
    if (theme !== 'light' && theme !== 'dark') throw new Error('Invalid theme.')
    if (process.platform === 'darwin') {
      window.setTitleBarOverlay({
        color: theme === 'dark' ? '#1f1f1f' : '#f4f4f4',
        symbolColor: theme === 'dark' ? '#ffffff99' : '#00000099',
        height: 42,
      })
    }
  })

  ipcMain.handle(IpcChannel.ShellOpenExternal, async (event, input: unknown) => {
    assertSender(event.sender)
    const url = new URL(z.url().parse(input))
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
    const parsed = rendererLogSchema.safeParse(input)
    if (!parsed.success) return
    services.logger.writeRenderer({
      level: parsed.data.level,
      module: parsed.data.module,
      message: parsed.data.message,
      ...(parsed.data.details === undefined ? {} : { details: parsed.data.details }),
    })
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
    return services.earthquake.test(earthquakeTestKindSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.EarthquakeDismissFullscreen, (event) => {
    assertSender(event.sender)
    services.earthquake.dismissFullscreen()
  })
}
