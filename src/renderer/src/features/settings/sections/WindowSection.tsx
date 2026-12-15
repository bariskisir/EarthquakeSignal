import type { AppSettingsPatch } from '@shared/types'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { SettingLabel } from '@renderer/ui/Feedback'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

interface WindowSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const WindowSection = ({ onSettingsChange }: WindowSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { t } = useTranslation()

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.window')}</h1>
          <p>{t('settings.windowDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.windowSection')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.alwaysOnTop')}
              description={t('settings.alwaysOnTop')}
            />
            <Switch
              checked={settings.alwaysOnTop}
              ariaLabel={t('settings.alwaysOnTop')}
              onChange={(alwaysOnTop) => void onSettingsChange({ alwaysOnTop })}
            />
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('settings.contentProtection')}
              description={t('settings.contentProtectionDescription')}
            />
            <Switch
              checked={settings.contentProtection}
              ariaLabel={t('settings.contentProtection')}
              onChange={(contentProtection) => void onSettingsChange({ contentProtection })}
            />
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('settings.showTaskbar')}
              description={t('settings.showTaskbarDescription')}
            />
            <Switch
              checked={settings.showTaskbar}
              ariaLabel={t('settings.showTaskbar')}
              onChange={(showTaskbar) => void onSettingsChange({ showTaskbar })}
            />
          </div>
        </div>
      </section>
    </>
  )
}
