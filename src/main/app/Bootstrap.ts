import { join } from 'node:path'
import { APP_ID, APP_NAME } from '@shared/appInfo'
import {
  EARTHQUAKE_NOTIFICATION_PROTOCOL,
  parseEarthquakeNotificationUrl,
} from '@shared/earthquakeNotification'
import type { EarthquakeNotificationOpenEvent } from '@shared/types'
import { app, BrowserWindow, Menu, shell } from 'electron'
import { configureApplicationPaths } from './ApplicationPaths'
import { configureStartOnLogin, isHiddenStartupLaunch } from './Startup'
import { EarthquakeService } from '../earthquake/EarthquakeService'
import { registerIpc } from '../ipc/registerIpc'
import { Logger } from '../logging/Logger'
import { ensureNodeTrustsSystemCertificates } from '../net/TlsCertificates'
import { SessionStore } from '../sessions/SessionStore'
import { SettingsStore } from '../settings/SettingsStore'
import { TelemetryService } from '../telemetry/TelemetryService'
import { TrayManager } from '../tray/TrayManager'
import { UpdateService } from '../updates/UpdateService'
import { WindowManager } from '../window/WindowManager'

const DEVELOPMENT_TOAST_ACTIVATOR_CLSID = '{5AAEFD93-CF8E-47D7-A64B-B4C444502C09}'
const DEVELOPMENT_USER_MODEL_ID = `${APP_ID}.development`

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
  app.setName(APP_NAME)
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? APP_ID : DEVELOPMENT_USER_MODEL_ID)
    if (!app.isPackaged) app.setToastActivatorCLSID(DEVELOPMENT_TOAST_ACTIVATOR_CLSID)
  }

  const paths = configureApplicationPaths()
  ensureNodeTrustsSystemCertificates()
  const windowManager = new WindowManager(paths.dataRoot)
  const telemetry = new TelemetryService(paths.dataRoot)
  const hasSingleInstanceLock = app.requestSingleInstanceLock()

  let activeLogger: Logger | null = null
  let activeTray: TrayManager | null = null
  let activeEarthquake: EarthquakeService | null = null

  const openApplicationWindow = async (): Promise<void> => {
    const settingsStore = new SettingsStore(paths.dataRoot)
    const sessionStore = new SessionStore(paths.dataRoot)
    await Promise.all([settingsStore.initialize(), sessionStore.initialize()])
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
    const shouldStartHidden =
      (isHiddenStartupLaunch(process.argv) || settings.startMinimized) &&
      initialNotificationActivation === null

    await windowManager.createWindow(
      logger,
      (window) => {
        window.setAlwaysOnTop(settings.alwaysOnTop)
        window.setContentProtection(settings.contentProtection)
        window.setSkipTaskbar(process.platform === 'linux' ? false : !settings.showTaskbar)
        window.webContents.setZoomFactor(settings.pageZoom)
        activeEarthquake?.dispose()
        activeTray?.dispose()
        const tray = new TrayManager(
          window,
          shouldStartHidden ? { ...settings, showTrayIcon: true } : settings,
          logger,
        )
        activeTray = tray
        window.on('close', (event) => {
          if (!tray.shouldMinimizeOnClose()) return
          event.preventDefault()
          window.hide()
        })
        const earthquake = new EarthquakeService(
          sessionStore,
          logger,
          paths.dataRoot,
          window,
          settings,
          process.platform === 'win32' ? EARTHQUAKE_NOTIFICATION_PROTOCOL : null,
        )
        activeEarthquake = earthquake
        registerIpc(window, {
          settingsStore,
          sessionStore,
          earthquake,
          tray,
          updater,
          logger,
          windowManager,
        })
        window.on('closed', () => earthquake.dispose())
        if (initialNotificationActivation) {
          setTimeout(
            () => earthquake.openNotification(initialNotificationActivation.sessionId),
            750,
          )
        }
        void earthquake.start()
      },
      shouldStartHidden,
    )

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

  const reopenApplicationWindow = (): void => {
    void openApplicationWindow().catch((error: unknown) => {
      activeLogger?.error('Application', 'Application window could not be reopened.', error)
    })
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
    const window = windowManager.getMainWindow()
    if (!window) return
    const activation = parseNotificationActivation(argv)
    if (!activation && isHiddenStartupLaunch(argv)) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    if (activation) activeEarthquake?.openNotification(activation.sessionId)
  })

  void app
    .whenReady()
    .then(async () => {
      await openApplicationWindow()
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) reopenApplicationWindow()
      })
    })
    .catch((error: unknown) => {
      activeLogger?.error('Application', 'Application initialization failed.', error)
      app.quit()
    })

  app.on('before-quit', () => {
    activeTray?.prepareToQuit()
    activeEarthquake?.dispose()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
