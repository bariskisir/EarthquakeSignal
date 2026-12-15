import type { AppSettingsPatch } from '@shared/types'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { AlertBanner, SettingLabel } from '@renderer/ui/Feedback'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

interface TraySectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const TraySection = ({ onSettingsChange }: TraySectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const platform = useAppSelector((state) => state.platform)
  const { t } = useTranslation()
  const trayUnavailable = platform === 'linux'

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.tray')}</h1>
          <p>{t('settings.showTrayIconDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.traySection')}</h2>
          {trayUnavailable && (
            <span className={styles.groupHint}>{t('settings.trayUnavailable')}</span>
          )}
        </div>
        <div className={styles.card}>
          {trayUnavailable && (
            <div className={styles.bannerRow}>
              <AlertBanner tone="info">{t('settings.trayUnavailable')}</AlertBanner>
            </div>
          )}

          <div className={`${styles.row} ${trayUnavailable ? styles.rowDisabled : ''}`}>
            <SettingLabel
              title={t('settings.showTrayIcon')}
              description={t('settings.showTrayIconDescription')}
            />
            <Switch
              checked={settings.showTrayIcon}
              disabled={trayUnavailable}
              ariaLabel={t('settings.showTrayIcon')}
              onChange={(showTrayIcon) =>
                void onSettingsChange({
                  showTrayIcon,
                  ...(!showTrayIcon ? { minimizeToTrayOnClose: false, startMinimized: false } : {}),
                })
              }
            />
          </div>

          <div className={`${styles.row} ${trayUnavailable ? styles.rowDisabled : ''}`}>
            <SettingLabel
              title={t('settings.minimizeToTrayOnClose')}
              description={t('settings.minimizeToTrayOnCloseDescription')}
            />
            <Switch
              checked={settings.minimizeToTrayOnClose}
              disabled={trayUnavailable}
              ariaLabel={t('settings.minimizeToTrayOnClose')}
              onChange={(minimizeToTrayOnClose) =>
                void onSettingsChange({
                  minimizeToTrayOnClose,
                  ...(minimizeToTrayOnClose ? { showTrayIcon: true } : {}),
                })
              }
            />
          </div>

          <div className={`${styles.row} ${trayUnavailable ? styles.rowDisabled : ''}`}>
            <SettingLabel
              title={t('settings.startMinimized')}
              description={t('settings.startMinimizedDescription')}
            />
            <Switch
              checked={settings.startMinimized}
              disabled={trayUnavailable}
              ariaLabel={t('settings.startMinimized')}
              onChange={(startMinimized) =>
                void onSettingsChange({
                  startMinimized,
                  ...(startMinimized ? { showTrayIcon: true } : {}),
                })
              }
            />
          </div>
        </div>
      </section>
    </>
  )
}
