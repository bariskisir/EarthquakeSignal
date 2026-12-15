import type { AppSettingsPatch } from '@shared/types'
import { PanelLeftClose, PanelRightClose, Radio } from 'lucide-react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { Tooltip } from '@renderer/ui/Feedback'
import logoUrl from '../../../../build/icon.svg'
import styles from './Layout.module.css'
import { NavigationActions } from './NavigationActions'
import { WindowControls } from './WindowControls'

interface TitlebarProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const Titlebar = ({ onSettingsChange }: TitlebarProps): React.JSX.Element => {
  const page = useAppSelector((state) => state.page)
  const sidebarOpen = useAppSelector((state) => state.sessionsSidebarOpen)
  const navbarPosition = useAppSelector((state) => state.settings.navbarPosition)
  const platform = useAppSelector((state) => state.platform)
  const earthquakeStatus = useAppSelector((state) => state.earthquakeStatus)
  const { t } = useTranslation()

  const connectionClass =
    earthquakeStatus.state === 'connected' &&
    earthquakeStatus.subscribedTopics.length === earthquakeStatus.topics.length
      ? styles.fcmConnected
      : earthquakeStatus.state === 'error'
        ? styles.fcmError
        : styles.fcmPending

  return (
    <header
      className={`${styles.titlebar} ${platform === 'darwin' ? styles.nativeControls : ''} drag-region`}
    >
      <div className={`${styles.topActions} no-drag`}>
        <Tooltip placement="bottom" title={t('app.name')}>
          <Button
            variant="ghost"
            className={styles.titleButton}
            aria-label={t('app.name')}
            icon={<img className={styles.titleLogo} src={logoUrl} alt="" />}
            onClick={() => appStore.setPage('workspace')}
          />
        </Tooltip>

        {page === 'workspace' && (
          <Tooltip
            placement="bottom"
            title={t(sidebarOpen ? 'sidebar.hideSidebar' : 'sidebar.showSidebar')}
          >
            <Button
              variant="ghost"
              className={styles.titleButton}
              aria-label={t(sidebarOpen ? 'sidebar.hideSidebar' : 'sidebar.showSidebar')}
              icon={sidebarOpen ? <PanelLeftClose size={18} /> : <PanelRightClose size={18} />}
              onClick={() => appStore.setSessionsSidebarOpen(!sidebarOpen)}
            />
          </Tooltip>
        )}
      </div>

      <div className={`${styles.fcmIndicator} ${connectionClass}`}>
        <Radio size={12} />
        <span className={styles.fcmState}>{t(`earthquake.states.${earthquakeStatus.state}`)}</span>
        <span className={styles.fcmChannels}>
          {earthquakeStatus.topics.map((topic) => (
            <span
              className={
                earthquakeStatus.subscribedTopics.includes(topic)
                  ? styles.channelConnected
                  : styles.channelDisconnected
              }
              key={topic}
            >
              {topic}
            </span>
          ))}
        </span>
      </div>

      <div className={styles.rightActions}>
        {navbarPosition === 'top' && (
          <NavigationActions placement="top" onSettingsChange={onSettingsChange} />
        )}
        <WindowControls />
      </div>
    </header>
  )
}
