import type {
  AppSettings,
  AppSettingsPatch,
  BootstrapPayload,
  DeleteSessionResult,
  EarthquakeEventKind,
  EarthquakeFilter,
  EarthquakeNotificationOpenEvent,
  EarthquakeReceivedEvent,
  EarthquakeServiceStatus,
  RendererLogEntry,
  ResolvedTheme,
  SessionDocument,
  SidebarState,
  UpdateStateEvent,
} from './types'

export enum IpcChannel {
  AppBootstrap = 'app:bootstrap',
  SettingsSave = 'settings:save',
  SessionGet = 'session:get',
  SessionRename = 'session:rename',
  SessionDelete = 'session:delete',
  SessionDeleteAll = 'session:delete-all',
  WindowAlwaysOnTop = 'window:always-on-top',
  WindowMinimize = 'window:minimize',
  WindowToggleMaximize = 'window:toggle-maximize',
  WindowClose = 'window:close',
  WindowIsMaximized = 'window:is-maximized',
  WindowSidebarStateSet = 'window:sidebar-state-set',
  ThemeSet = 'theme:set',
  ShellOpenExternal = 'shell:open-external',
  LogsOpenDirectory = 'logs:open-directory',
  LogWrite = 'logs:write',
  UpdatesCheck = 'updates:check',
  UpdatesInstall = 'updates:install',
  EarthquakeRefresh = 'earthquake:refresh',
  EarthquakeResetRegistration = 'earthquake:reset-registration',
  EarthquakeTest = 'earthquake:test',
  EarthquakeDismissFullscreen = 'earthquake:dismiss-fullscreen',
  UpdateState = 'event:update-state',
  EarthquakeStatus = 'event:earthquake-status',
  EarthquakeReceived = 'event:earthquake-received',
  EarthquakeNotificationOpened = 'event:earthquake-notification-opened',
  WindowMaximizedChanged = 'event:window-maximized-changed',
  SettingsOpenRequested = 'event:settings-open-requested',
}

export interface EarthquakeSignalApi {
  bootstrap(): Promise<BootstrapPayload>
  saveSettings(patch: AppSettingsPatch): Promise<AppSettings>
  getSession(id: string): Promise<SessionDocument>
  renameSession(id: string, title: string): Promise<SessionDocument>
  deleteSession(id: string): Promise<DeleteSessionResult>
  deleteAllSessions(filter: EarthquakeFilter): Promise<string[]>
  setAlwaysOnTop(enabled: boolean): Promise<void>
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<boolean>
  closeWindow(): Promise<void>
  isWindowMaximized(): Promise<boolean>
  setSidebarState(state: SidebarState): Promise<void>
  setTheme(theme: ResolvedTheme): Promise<void>
  openExternal(url: string): Promise<void>
  openLogsDirectory(): Promise<void>
  writeLog(entry: RendererLogEntry): void
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  refreshEarthquakeConnection(): Promise<EarthquakeServiceStatus>
  resetEarthquakeRegistration(): Promise<EarthquakeServiceStatus>
  testEarthquake(kind: EarthquakeEventKind): Promise<SessionDocument>
  dismissFullscreenEarthquake(): Promise<void>
  onUpdateState(listener: (event: UpdateStateEvent) => void): () => void
  onWindowMaximizedChange(listener: (maximized: boolean) => void): () => void
  onSettingsOpenRequested(listener: () => void): () => void
  onEarthquakeStatus(listener: (status: EarthquakeServiceStatus) => void): () => void
  onEarthquakeReceived(listener: (event: EarthquakeReceivedEvent) => void): () => void
  onEarthquakeNotificationOpened(
    listener: (event: EarthquakeNotificationOpenEvent) => void,
  ): () => void
}
