import { APP_AUTHOR, APP_AUTHOR_URL, APP_REPO_URL } from '@shared/appInfo'
import { ExternalLink, Info } from 'lucide-react'
import { useState } from 'react'
import logoUrl from '../../../../../../build/icon.svg'
import { useDesktopCommands } from '@renderer/hooks/useDesktopCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tag } from '@renderer/ui/Feedback'
import { Modal } from '@renderer/ui/Modal'
import styles from '../SettingsPage.module.css'
import { HowItWorksContent } from '../components/HowItWorksContent'

export const AboutSection = (): React.JSX.Element => {
  const version = useAppSelector((state) => state.version)
  const desktop = useDesktopCommands()
  const { t } = useTranslation()
  const [howOpen, setHowOpen] = useState(false)

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.about')}</h1>
          <p>{t('app.tagline')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.card}>
          <div className={styles.aboutHero}>
            <img className={styles.aboutLogo} src={logoUrl} alt="" />
            <div className={styles.aboutMeta}>
              <div className={styles.aboutTitleRow}>
                <h2>{t('app.name')}</h2>
                <Tag tone="primary">v{version}</Tag>
              </div>
              <p>{t('app.tagline')}</p>
            </div>
          </div>

          <div className={styles.row}>
            <SettingLabel title={t('settings.author')} />
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => void desktop.openExternal(APP_AUTHOR_URL)}
            >
              {APP_AUTHOR}
              <ExternalLink size={13} />
            </button>
          </div>

          <div className={styles.row}>
            <SettingLabel title={t('settings.sourceCode')} />
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => void desktop.openExternal(APP_REPO_URL)}
            >
              GitHub
              <ExternalLink size={13} />
            </button>
          </div>

          <div className={styles.row}>
            <SettingLabel title={t('about.howItWorks')} />
            <Button icon={<Info size={14} />} onClick={() => setHowOpen(true)}>
              {t('about.howItWorks')}
            </Button>
          </div>
        </div>
      </section>

      <Modal
        open={howOpen}
        wide
        title={t('about.howItWorksTitle')}
        onClose={() => setHowOpen(false)}
      >
        <HowItWorksContent />
      </Modal>
    </>
  )
}
