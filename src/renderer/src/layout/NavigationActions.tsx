import type { AppSettingsPatch, ThemeMode } from '@shared/types'
import { Monitor, Moon, Pin, PinOff, Settings, Sun } from 'lucide-react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { Tooltip } from '@renderer/ui/Feedback'
import styles from './Layout.module.css'

interface NavigationActionsProps {
  placement: 'left' | 'top'
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
}

export const NavigationActions = ({
  placement,
  onSettingsChange,
}: NavigationActionsProps): React.JSX.Element => {
  const page = useAppSelector((state) => state.page)
  const theme = useAppSelector((state) => state.settings.theme)
  const alwaysOnTop = useAppSelector((state) => state.settings.alwaysOnTop)
  const { t } = useTranslation()
  const iconSize = placement === 'top' ? 16 : 18
  const tooltipPlacement = placement === 'left' ? 'right' : 'bottom'

  const themeIcon = (): React.JSX.Element => {
    if (theme === 'light') return <Sun size={iconSize} />
    if (theme === 'dark') return <Moon size={iconSize} />
    return <Monitor size={iconSize} />
  }

  return (
    <div
      className={`${styles.navActions} ${placement === 'left' ? styles.navActionsLeft : ''} no-drag`}
    >
      <Tooltip placement={tooltipPlacement} title={t('settings.alwaysOnTop')}>
        <Button
          variant="ghost"
          active={alwaysOnTop}
          aria-label={t('settings.alwaysOnTop')}
          icon={alwaysOnTop ? <Pin size={iconSize} /> : <PinOff size={iconSize} />}
          onClick={() => void onSettingsChange({ alwaysOnTop: !alwaysOnTop })}
        />
      </Tooltip>
      <Tooltip placement={tooltipPlacement} title={t(`themes.${theme}`)}>
        <Button
          variant="ghost"
          aria-label={t(`themes.${theme}`)}
          icon={themeIcon()}
          onClick={() => void onSettingsChange({ theme: NEXT_THEME[theme] })}
        />
      </Tooltip>
      <Tooltip placement={tooltipPlacement} title={t('nav.settings')}>
        <Button
          variant="ghost"
          active={page === 'settings'}
          aria-label={t('nav.settings')}
          icon={<Settings size={iconSize} />}
          onClick={() => appStore.setPage(page === 'settings' ? 'workspace' : 'settings')}
        />
      </Tooltip>
    </div>
  )
}
