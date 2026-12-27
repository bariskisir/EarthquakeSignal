import { join } from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { APP_ID, APP_NAME } from '@shared/appInfo'
import {
  EARTHQUAKE_NOTIFICATION_PROTOCOL,
  parseEarthquakeNotificationUrl,
} from '@shared/earthquakeNotification'
import { IpcChannel } from '@shared/IpcChannel'
import type { EarthquakeNotificationOpenEvent, EarthquakeReceivedEvent } from '@shared/types'
import { app, type BrowserWindow, Menu, shell } from 'electron'
import { configureApplicationPaths } from './ApplicationPaths'
import { MemoryTrimmer } from './MemoryTrimmer'
import { configureStartOnLogin, isHiddenStartupLaunch } from './Startup'
import { EarthquakeService } from '../earthquake/EarthquakeService'
import { attachWindowIpcEvents, registerIpc } from '../ipc/registerIpc'
import { Logger } from '../logging/Logger'
import { ensureNodeTrustsSystemCertificates } from '../net/TlsCertificates'
import { SessionStore } from '../sessions/SessionStore'
import { SettingsStore } from '../settings/SettingsStore'
import { TelemetryService } from '../telemetry/TelemetryService'
import { resolveAppTheme, TrayManager } from '../tray/TrayManager'
import { UpdateService } from '../updates/UpdateService'
import { WindowManager } from '../window/WindowManager'

const DEVELOPMENT_TOAST_ACTIVATOR_CLSID = '{5AAEFD93-CF8E-47D7-A64B-B4C444502C09}'
const DEVELOPMENT_USER_MODEL_ID = `${APP_ID}.development`

const DISABLED_CHROMIUM_FEATURES = [
  'AutofillServerCommunication',
  'BackForwardCache',
  'CalculateNativeWinOcclusion',
  'CertificateTransparencyComponentUpdater',
  'InterestFeedContentSuggestions',
  'MediaRouter',
  'OptimizationHints',
  'SpareRendererForSitePerProcess',
  'Translate',
].join(',')

const parseNotificationActivation = (argv: string[]): EarthquakeNotificationOpenEvent | null => {
  const argument = argv.find((value) => value.startsWith(`${EARTHQUAKE_NOTIFICATION_PROTOCOL}://`))
  return argument ? parseEarthquakeNotificationUrl(argument) : null
}

const configureWindowsNotificationIntegration = (logger: Logger): void => {
  if (process.platform !== 'win32') return
  const protocolArgs = app.isPackaged ? [] : [app.getAppPath()]
  if (
    !app.setAsDefaultProtocolClient(
      EARTHQUAKE_NOTIFICATION_PROTOCOL,
      process.execPath,
      protocolArgs,
    )
  ) {
    logger.warn('Application', 'Windows notification protocol could not be registered.')
  }
  if (app.isPackaged) return
  const shortcutPath = join(
    app.getPath('appData'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Earthquake Signal Development.lnk',
  )
  try {
    const created = shell.writeShortcutLink(shortcutPath, 'create', {
      target: process.execPath,
      args: `"${app.getAppPath()}"`,
      cwd: app.getAppPath(),
      description: 'Earthquake Signal development application',
      icon: process.execPath,
      iconIndex: 0,
      appUserModelId: DEVELOPMENT_USER_MODEL_ID,
      toastActivatorClsid: DEVELOPMENT_TOAST_ACTIVATOR_CLSID,
    })
    if (!created) {
      logger.warn('Application', 'Windows development notification shortcut could not be created.')
    }
  } catch (error) {
    logger.warn('Application', 'Windows development notification shortcut failed.', error)
  }
}

export const runApplication = (): void => {
  try {
    setFlagsFromString('--optimize-for-size --max-semi-space-size=2')
  } catch {
    // Ignore unsupported V8 flags on non-standard runtimes.
  }

  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  app.commandLine.appendSwitch('wm-window-animations-disabled')
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('disable-direct-composition')
  app.commandLine.appendSwitch('disable-http-cache')
  app.commandLine.appendSwitch('disable-background-networking')
  app.commandLine.appendSwitch('disable-extensions')
  app.commandLine.appendSwitch('disable-component-extensions-with-background-pages')
  app.commandLine.appendSwitch('disable-default-apps')
  app.commandLine.appendSwitch('disable-sync')
  app.commandLine.appendSwitch('disable-translate')
  app.commandLine.appendSwitch('disable-speech-api')
  app.commandLine.appendSwitch('disable-features', DISABLED_CHROMIUM_FEATURES)
  app.commandLine.appendSwitch('disk-cache-size', '1')
  app.commandLine.appendSwitch('media-cache-size', '1')
  app.commandLine.appendSwitch('renderer-process-limit', '2')
  app.commandLine.appendSwitch(
    'js-flags',
    '--max-old-space-size=96 --max-semi-space-size=2 --optimize-for-size',
  )
  if (process.platform !== 'darwin') {
    app.commandLine.appendSwitch('in-process-gpu')
  }
  app.disableHardwareAcceleration()
  app.setName(APP_NAME)
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? APP_ID : DEVELOPMENT_USER_MODEL_ID)
    if (!app.isPackaged) app.setToastActivatorCLSID(DEVELOPMENT_TOAST_ACTIVATOR_CLSID)
  }

  const paths = configureApplicationPaths()
  ensureNodeTrustsSystemCertificates()
  const windowManager = new WindowManager(paths.dataRoot)
  const telemetry = new TelemetryService(paths.dataRoot)
  const memoryTrimmer = new MemoryTrimmer()
  const hasSingleInstanceLock = app.requestSingleInstanceLock()

  let activeSettingsStore: SettingsStore | null = null
  let activeLogger: Logger | null = null
  let activeTray: TrayManager | null = null
  let activeEarthquake: EarthquakeService | null = null
  let pendingWindowCreation: Promise<BrowserWindow> | null = null
  let rendererReady = false
  let pendingOpenSettings = false
  let pendingNotificationSessionId: string | null = null
  let pendingFullscreenAlert: EarthquakeReceivedEvent | null = null
  let quitting = false

  const flushPendingWindowEvents = (window: BrowserWindow): void => {
    if (window.isDestroyed()) return
    if (pendingFullscreenAlert) {
      const alert = pendingFullscreenAlert
      pendingFullscreenAlert = null
      window.webContents.send(IpcChannel.EarthquakeReceived, alert)
    }
    if (pendingNotificationSessionId) {
      const sessionId = pendingNotificationSessionId
      pendingNotificationSessionId = null
      window.webContents.send(IpcChannel.EarthquakeNotificationOpened, { sessionId })
    }
    if (pendingOpenSettings) {
      pendingOpenSettings = false
      window.webContents.send(IpcChannel.SettingsOpenRequested)
    }
  }

  const focusWindow = (
    window: BrowserWindow,
    options: { openSettings?: boolean; notificationSessionId?: string },
  ): void => {
    if (window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    if (options.notificationSessionId) {
      if (rendererReady) {
        window.webContents.send(IpcChannel.EarthquakeNotificationOpened, {
          sessionId: options.notificationSessionId,
        })
      } else {
        pendingNotificationSessionId = options.notificationSessionId
      }
    }
    if (options.openSettings) {
      if (rendererReady) window.webContents.send(IpcChannel.SettingsOpenRequested)
      else pendingOpenSettings = true
    }
  }

  const ensureMainWindow = async (
    options: { openSettings?: boolean; notificationSessionId?: string } = {},
  ): Promise<BrowserWindow | null> => {
    memoryTrimmer.cancel()
    const existing = windowManager.getMainWindow()
    if (existing) {
      focusWindow(existing, options)
      return existing
    }

    if (options.openSettings) pendingOpenSettings = true
    if (options.notificationSessionId) pendingNotificationSessionId = options.notificationSessionId

    if (pendingWindowCreation) {
      const window = await pendingWindowCreation
      focusWindow(window, options)
      return window
    }

    const settingsStore = activeSettingsStore
    const logger = activeLogger
    if (!settingsStore || !logger) return null

    const creation = (async (): Promise<BrowserWindow> => {
      rendererReady = false
      const settings = await settingsStore.loadSettings()
      const window = await windowManager.createWindow(
        logger,
        true,
        false,
        resolveAppTheme(settings.theme),
        (createdWindow) => {
          createdWindow.setAlwaysOnTop(settings.alwaysOnTop)
          createdWindow.setContentProtection(settings.contentProtection)
          createdWindow.setSkipTaskbar(process.platform === 'linux' ? false : !settings.showTaskbar)
          createdWindow.webContents.setZoomFactor(settings.pageZoom)
          attachWindowIpcEvents(createdWindow)
        },
      )
      window.once('closed', () => {
        rendererReady = false
        if (!quitting && !activeTray?.shouldMinimizeOnClose() && process.platform !== 'darwin') {
          app.quit()
          return
        }
        memoryTrimmer.schedule()
      })
      return window
    })()

    pendingWindowCreation = creation
    try {
      const window = await creation
      if (rendererReady && !window.isDestroyed()) {
        flushPendingWindowEvents(window)
      }
      return window
    } finally {
      if (pendingWindowCreation === creation) pendingWindowCreation = null
    }
  }

  const initializeApplication = async (startHidden = false): Promise<void> => {
    const settingsStore = new SettingsStore(paths.dataRoot)
    const sessionStore = new SessionStore(paths.dataRoot)
    await Promise.all([settingsStore.initialize(), sessionStore.initialize()])
    activeSettingsStore = settingsStore
    const settings = await settingsStore.loadSettings()
    configureStartOnLogin(app, process.platform, settings.startOnStartup)

    const logger = new Logger(paths.logsRoot, settings.logLevel)
    activeLogger = logger
    void telemetry
      .trackStartup({
        appName: APP_NAME,
        enabled: settings.telemetryEnabled,
        version: app.getVersion(),
        platform: process.platform,
        locale: settings.uiLanguage,
      })
      .catch((error: unknown) => {
        logger.warn('TelemetryService', 'Startup telemetry could not be sent.', error)
      })
    configureWindowsNotificationIntegration(logger)

    const updater = new UpdateService(logger)
    updater.applySettings(settings)

    const initialNotificationActivation = parseNotificationActivation(process.argv)
    const startHiddenRequested =
      (startHidden || settings.startMinimized) && initialNotificationActivation === null

    activeTray?.dispose()
    const tray = new TrayManager(
      {
        showWindow: () => {
          void ensureMainWindow().catch((error: unknown) => {
            logger.error('Application', 'Application window could not be opened.', error)
          })
        },
        showSettings: () => {
          void ensureMainWindow({ openSettings: true }).catch((error: unknown) => {
            logger.error('Application', 'Application settings could not be opened.', error)
          })
        },
      },
      startHiddenRequested ? { ...settings, showTrayIcon: true } : settings,
      logger,
      process.platform,
    )
    activeTray = tray

    activeEarthquake?.dispose()
    const earthquake = new EarthquakeService(
      sessionStore,
      logger,
      paths.dataRoot,
      {
        getWindow: () => windowManager.getMainWindow(),
        ensureWindowForAlert: () => ensureMainWindow(),
        ensureWindowForNotification: (sessionId) =>
          ensureMainWindow({ notificationSessionId: sessionId }),
        shouldCloseAfterFullscreenDismiss: () => tray.shouldMinimizeOnClose(),
      },
      settings,
      process.platform === 'win32' ? EARTHQUAKE_NOTIFICATION_PROTOCOL : null,
    )
    activeEarthquake = earthquake

    registerIpc(() => windowManager.getMainWindow(), {
      settingsStore,
      sessionStore,
      earthquake,
      tray,
      updater,
      logger,
      windowManager,
      onWindowBootstrapped: (window) => {
        rendererReady = true
        flushPendingWindowEvents(window)
      },
      onEarthquakeEvent: (event) => {
        const window = windowManager.getMainWindow()
        if (window && !window.isDestroyed() && rendererReady) {
          window.webContents.send(IpcChannel.EarthquakeReceived, event)
          return
        }
        if (event.presentation === 'fullscreen') {
          pendingFullscreenAlert = event
          return
        }
        if (!window) memoryTrimmer.schedule()
      },
      onNotificationOpenEvent: (event) => {
        const window = windowManager.getMainWindow()
        if (window && !window.isDestroyed() && rendererReady) {
          window.webContents.send(IpcChannel.EarthquakeNotificationOpened, event)
          return
        }
        pendingNotificationSessionId = event.sessionId
      },
    })

    const shouldStartHidden = startHiddenRequested && tray.hasTrayIcon()
    if (!shouldStartHidden) {
      await ensureMainWindow(
        initialNotificationActivation
          ? { notificationSessionId: initialNotificationActivation.sessionId }
          : {},
      )
    } else {
      logger.info('Application', 'Earthquake Signal started hidden in the system tray.')
      memoryTrimmer.schedule()
    }

    void earthquake.start()

    logger.info('Application', 'Earthquake Signal desktop started.', {
      version: app.getVersion(),
      platform: process.platform,
    })

    if (settings.autoUpdate && app.isPackaged) {
      void updater.checkForUpdates().catch((error: unknown) => {
        logger.warn('Application', 'Startup update check failed.', error)
      })
    }
  }

  process.on('uncaughtException', (error) =>
    activeLogger?.error('Application', 'Uncaught exception.', error),
  )
  process.on('unhandledRejection', (error) =>
    activeLogger?.error('Application', 'Unhandled rejection.', error),
  )

  if (!hasSingleInstanceLock) {
    app.quit()
    return
  }

  app.on('second-instance', (_event, argv) => {
    const activation = parseNotificationActivation(argv)
    if (!activation && isHiddenStartupLaunch(argv)) return
    void ensureMainWindow(activation ? { notificationSessionId: activation.sessionId } : {}).catch(
      (error: unknown) => {
        activeLogger?.error('Application', 'Application window could not be reopened.', error)
      },
    )
  })

  void app
    .whenReady()
    .then(async () => {
      await initializeApplication(isHiddenStartupLaunch(process.argv))
      app.on('activate', () => {
        if (!windowManager.getMainWindow()) {
          void ensureMainWindow().catch((error: unknown) => {
            activeLogger?.error('Application', 'Application window could not be reopened.', error)
          })
        }
      })
    })
    .catch((error: unknown) => {
      activeLogger?.error('Application', 'Application initialization failed.', error)
      app.quit()
    })

  app.on('before-quit', () => {
    quitting = true
    memoryTrimmer.dispose()
    activeTray?.prepareToQuit()
    activeEarthquake?.dispose()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !activeTray?.hasTrayIcon()) app.quit()
  })
}
