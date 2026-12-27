import { Download, ExternalLink, RotateCcw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import logoUrl from '../../../build/icon.svg'
import styles from './App.module.css'
import { FullscreenEarthquakeAlert } from './features/workspace/FullscreenEarthquakeAlert'
import { SettingsPage } from './features/settings/SettingsPage'
import { WorkspacePage } from './features/workspace/WorkspacePage'
import { useAppBootstrap } from './hooks/useAppBootstrap'
import { useDesktopCommands } from './hooks/useDesktopCommands'
import { useSettingsCommands } from './hooks/useSettingsCommands'
import { ThemeProvider } from './hooks/useTheme'
import { useTranslation } from './hooks/useTranslation'
import { AppSidebar } from './layout/AppSidebar'
import { Titlebar } from './layout/Titlebar'
import { useAppSelector } from './state/useAppStore'
import { Button } from './ui/Button'
import { ToastProvider } from './ui/Toast'

const shouldShowUpdateNotice = (update: { state: string; pageUrl?: string }): boolean =>
  update.state === 'downloaded' || (update.state === 'available' && update.pageUrl !== undefined)

const AppContent = (): React.JSX.Element => {
  const { bootstrapFailed, retryBootstrap } = useAppBootstrap()
  const initialized = useAppSelector((state) => state.initialized)
  const page = useAppSelector((state) => state.page)
  const navbarPosition = useAppSelector((state) => state.settings.navbarPosition)
  const update = useAppSelector((state) => state.update)
  const settingsCommands = useSettingsCommands()
  const desktop = useDesktopCommands()
  const { t } = useTranslation()
  const [dismissedNoticeKey, setDismissedNoticeKey] = useState<string | null>(null)
  const [installingUpdate, setInstallingUpdate] = useState(false)

  useEffect(() => {
    if (update.state === 'checking') setDismissedNoticeKey(null)
  }, [update.state])

  const noticeKey = `${update.state}:${update.version ?? ''}`
  const showUpdateNotice = shouldShowUpdateNotice(update) && dismissedNoticeKey !== noticeKey

  const handleInstallUpdate = (): void => {
    setInstallingUpdate(true)
    void desktop.installUpdate().finally(() => setInstallingUpdate(false))
  }

  if (!initialized) {
    return (
      <div className={styles.loadingScreen}>
        <img className={styles.loadingLogo} src={logoUrl} alt="" />
        <span>{bootstrapFailed ? t('errors.generic') : t('common.loading')}</span>
        {bootstrapFailed && (
          <Button size="sm" icon={<RotateCcw size={13} />} onClick={retryBootstrap}>
            {t('common.retry')}
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className={styles.shell}>
      <Titlebar onSettingsChange={settingsCommands.saveSettings} />
      <div className={styles.body}>
        {navbarPosition === 'left' && (
          <AppSidebar onSettingsChange={settingsCommands.saveSettings} />
        )}
        <div className={styles.workspace}>
          {page === 'settings' ? (
            <SettingsPage onSettingsChange={settingsCommands.saveSettings} />
          ) : (
            <WorkspacePage />
          )}
        </div>
      </div>

      {showUpdateNotice && (
        <div className={styles.updateNotice} role="status" aria-live="polite">
          {update.state === 'downloaded' ? (
            <Download size={15} className={styles.updateNoticeIcon} />
          ) : (
            <ExternalLink size={15} className={styles.updateNoticeIcon} />
          )}
          <span className={styles.updateNoticeText}>
            {update.state === 'downloaded'
              ? t('settings.readyToInstall', { version: update.version })
              : t('settings.updateAvailable', { version: update.version })}
          </span>
          <Button
            size="sm"
            variant="primary"
            loading={update.state === 'downloaded' && installingUpdate}
            onClick={() =>
              update.state === 'downloaded'
                ? handleInstallUpdate()
                : update.pageUrl && void desktop.openExternal(update.pageUrl)
            }
          >
            {update.state === 'downloaded'
              ? t('settings.installNow')
              : t('settings.openDownloadPage')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('common.dismiss')}
            icon={<X size={14} />}
            onClick={() => setDismissedNoticeKey(noticeKey)}
          />
        </div>
      )}

      <FullscreenEarthquakeAlert />
    </div>
  )
}

export const App = (): React.JSX.Element => (
  <ThemeProvider>
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  </ThemeProvider>
)
