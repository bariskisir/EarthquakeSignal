import { useTranslation } from '@renderer/hooks/useTranslation'
import styles from '../SettingsPage.module.css'

const icons = ['📍', '🔗', '📡', '⚡', '🗺️', '💻']
const stepKeys = ['step1', 'step2', 'step3', 'step4', 'step5', 'step6'] as const

export const HowItWorksContent = (): React.JSX.Element => {
  const { t } = useTranslation()

  return (
    <div>
      <p className={styles.howItWorksIntro}>{t('about.howItWorksIntro')}</p>
      <ol className={styles.howItWorksList}>
        {stepKeys.map((key, index) => (
          <li key={key} className={styles.howItWorksStep}>
            <span className={styles.howItWorksIcon} aria-hidden="true">
              {icons[index]}
            </span>
            <span className={styles.howItWorksText}>{t(`about.howItWorksSteps.${key}`)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
