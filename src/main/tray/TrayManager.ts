import { join } from 'node:path'
import { APP_NAME } from '@shared/appInfo'
import type { AppSettings, ResolvedTheme, ThemeMode } from '@shared/types'
import { app, Menu, nativeImage, nativeTheme, Tray, type NativeImage } from 'electron'
import type { AppLogger } from '../logging/Logger'

type TraySettings = Pick<AppSettings, 'showTrayIcon' | 'minimizeToTrayOnClose'>

export interface TrayWindowActions {
  showWindow(): void
  showSettings(): void
}

export const resolveAppTheme = (mode: ThemeMode): ResolvedTheme => {
  if (mode === 'light' || mode === 'dark') return mode
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

export class TrayManager {
  private tray: Tray | null = null
  private defaultImageCache: NativeImage | null = null
  private settings: TraySettings
  private quitting = false

  public constructor(
    private readonly actions: TrayWindowActions,
    settings: TraySettings,
    private readonly logger: AppLogger,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {
    this.settings = {
      showTrayIcon: settings.showTrayIcon,
      minimizeToTrayOnClose: settings.minimizeToTrayOnClose,
    }
    this.updateTrayIcon()
  }

  public applySettings(settings: TraySettings): void {
    this.settings = {
      showTrayIcon: settings.showTrayIcon,
      minimizeToTrayOnClose: settings.minimizeToTrayOnClose,
    }
    this.updateTrayIcon()
  }

  public hasTrayIcon(): boolean {
    return this.tray !== null
  }

  public shouldMinimizeOnClose(): boolean {
    return !this.quitting && this.settings.minimizeToTrayOnClose && this.tray !== null
  }

  public prepareToQuit(): void {
    this.quitting = true
    this.destroyTrayIcon()
  }

  public dispose(): void {
    this.destroyTrayIcon()
  }

  private updateTrayIcon(): void {
    if (this.quitting || this.platform === 'linux' || !this.settings.showTrayIcon) {
      this.destroyTrayIcon()
      return
    }
    if (this.tray) return

    try {
      const trayImage = this.loadDefaultTrayImage()
      const tray = new Tray(trayImage)
      tray.setToolTip(APP_NAME)
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Open', click: () => this.actions.showWindow() },
          { label: 'Settings', click: () => this.actions.showSettings() },
          { label: 'Exit', role: 'quit' },
        ]),
      )
      tray.on('click', () => this.actions.showWindow())
      this.tray = tray
    } catch (error) {
      this.logger.error('TrayManager', 'System tray icon could not be created.', error)
      this.tray = null
    }
  }

  private loadDefaultTrayImage(): NativeImage {
    if (this.defaultImageCache) return this.defaultImageCache
    const iconPath = app.isPackaged
      ? join(process.resourcesPath, 'icon.png')
      : join(app.getAppPath(), 'build', 'icon.png')
    const sourceImage = nativeImage.createFromPath(iconPath)
    if (sourceImage.isEmpty()) throw new Error(`Tray icon could not be read from ${iconPath}.`)
    this.defaultImageCache =
      this.platform === 'win32' ? sourceImage : sourceImage.resize({ width: 16, height: 16 })
    return this.defaultImageCache
  }

  private destroyTrayIcon(): void {
    this.tray?.destroy()
    this.tray = null
    this.defaultImageCache = null
  }
}
