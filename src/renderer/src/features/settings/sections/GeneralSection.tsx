import { APP_LOCALES, TIME_FORMATS } from '@shared/constants'
import type { AppLocale, AppSettingsPatch, TimeFormat } from '@shared/types'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { SettingLabel } from '@renderer/ui/Feedback'
import { SegmentedControl } from '@renderer/ui/SegmentedControl'
import { SelectField } from '@renderer/ui/SelectField'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

interface GeneralSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const GeneralSection = ({ onSettingsChange }: GeneralSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { t } = useTranslation()

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.general')}</h1>
          <p>{t('settings.interfaceLanguageDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.general')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.interfaceLanguage')}
              description={t('settings.interfaceLanguageDescription')}
            />
            <div className={styles.control}>
              <SelectField<AppLocale>
                value={settings.uiLanguage}
                ariaLabel={t('settings.interfaceLanguage')}
                options={APP_LOCALES.map((code) => ({
                  value: code,
                  label: t(`locales.${code}`),
                }))}
                onChange={(uiLanguage) => void onSettingsChange({ uiLanguage })}
              />
            </div>
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('settings.timeFormat')}
              description={t('settings.timeFormatDescription')}
            />
            <div className={styles.control}>
              <SegmentedControl<TimeFormat>
                value={settings.timeFormat}
                options={TIME_FORMATS.map((format) => ({
                  value: format,
                  label: t(`settings.timeFormats.${format}`),
                }))}
                onChange={(timeFormat) => void onSettingsChange({ timeFormat })}
              />
            </div>
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('settings.startOnStartup')}
              description={t('settings.startOnStartupDescription')}
            />
            <Switch
              checked={settings.startOnStartup}
              ariaLabel={t('settings.startOnStartup')}
              onChange={(startOnStartup) => void onSettingsChange({ startOnStartup })}
            />
          </div>
        </div>
      </section>
    </>
  )
}
