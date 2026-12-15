import type { AppSettingsPatch } from '@shared/types'
import styles from './Layout.module.css'
import { NavigationActions } from './NavigationActions'

interface AppSidebarProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const AppSidebar = ({ onSettingsChange }: AppSidebarProps): React.JSX.Element => (
  <aside className={`${styles.appSidebar} no-drag`}>
    <NavigationActions placement="left" onSettingsChange={onSettingsChange} />
  </aside>
)
