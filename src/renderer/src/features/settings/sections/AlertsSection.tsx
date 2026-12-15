import { EARTHQUAKE_NOTIFICATION_PRESENTATIONS } from '@shared/constants'
import type { AppSettingsPatch, EarthquakeNotificationPresentation } from '@shared/types'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { SettingLabel } from '@renderer/ui/Feedback'
import { DecimalField, StepperField } from '@renderer/ui/Fields'
import { SegmentedControl } from '@renderer/ui/SegmentedControl'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

interface AlertsSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const AlertsSection = ({ onSettingsChange }: AlertsSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { t } = useTranslation()

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.alerts')}</h1>
          <p>{t('settings.alertsDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('earthquake.realtimeGroup')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.realtimeAlerts')}
              description={t('earthquake.realtimeAlertsDescription')}
            />
            <Switch
              checked={settings.realtimeAlertsEnabled}
              ariaLabel={t('earthquake.realtimeAlerts')}
              onChange={(realtimeAlertsEnabled) => void onSettingsChange({ realtimeAlertsEnabled })}
            />
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.notificationPresentation')}
              description={t('earthquake.realtimeNotificationPresentationDescription')}
            />
            <SegmentedControl<EarthquakeNotificationPresentation>
              value={settings.realtimeNotificationPresentation}
              disabled={!settings.realtimeAlertsEnabled}
              options={EARTHQUAKE_NOTIFICATION_PRESENTATIONS.map((presentation) => ({
                value: presentation,
                label: t(`earthquake.presentations.${presentation}`),
              }))}
              onChange={(realtimeNotificationPresentation) =>
                void onSettingsChange({ realtimeNotificationPresentation })
              }
            />
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.silentWhenMild')}
              description={t('earthquake.silentWhenMildDescription')}
            />
            <Switch
              checked={settings.realtimeSilentWhenMild}
              disabled={!settings.realtimeAlertsEnabled}
              ariaLabel={t('earthquake.silentWhenMild')}
              onChange={(realtimeSilentWhenMild) =>
                void onSettingsChange({ realtimeSilentWhenMild })
              }
            />
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('earthquake.seismicGroup')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.seismicNotifications')}
              description={t('earthquake.seismicNotificationsDescription')}
            />
            <Switch
              checked={settings.seismicNotificationsEnabled}
              ariaLabel={t('earthquake.seismicNotifications')}
              onChange={(seismicNotificationsEnabled) =>
                void onSettingsChange({ seismicNotificationsEnabled })
              }
            />
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.notificationPresentation')}
              description={t('earthquake.seismicNotificationPresentationDescription')}
            />
            <SegmentedControl<EarthquakeNotificationPresentation>
              value={settings.seismicNotificationPresentation}
              disabled={!settings.seismicNotificationsEnabled}
              options={EARTHQUAKE_NOTIFICATION_PRESENTATIONS.map((presentation) => ({
                value: presentation,
                label: t(`earthquake.presentations.${presentation}`),
              }))}
              onChange={(seismicNotificationPresentation) =>
                void onSettingsChange({ seismicNotificationPresentation })
              }
            />
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.minimumMagnitude')}
              description={t('earthquake.minimumMagnitudeDescription')}
            />
            <div className={styles.control}>
              <DecimalField
                value={settings.seismicMinimumMagnitude}
                min={0}
                max={10}
                step={0.1}
                className={styles.numberCompact}
                ariaLabel={t('earthquake.minimumMagnitude')}
                onChange={(seismicMinimumMagnitude) =>
                  void onSettingsChange({ seismicMinimumMagnitude })
                }
              />
            </div>
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.maximumDistance')}
              description={t('earthquake.maximumDistanceDescription')}
            />
            <div className={styles.control}>
              <StepperField
                value={settings.seismicMaximumDistanceKm}
                min={1}
                max={20_000}
                ariaLabel={t('earthquake.maximumDistance')}
                onChange={(seismicMaximumDistanceKm) =>
                  void onSettingsChange({ seismicMaximumDistanceKm })
                }
              />
              <span className={styles.unitLabel}>{t('earthquake.kilometres')}</span>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
