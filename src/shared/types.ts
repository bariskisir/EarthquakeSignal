import type {
  ACCENT_COLORS,
  APP_LOCALES,
  EARTHQUAKE_FILTERS,
  EARTHQUAKE_NOTIFICATION_PRESENTATIONS,
  LOG_LEVELS,
  MAP_THEME_MODES,
  MAP_TILE_PROVIDERS,
  NAVBAR_POSITIONS,
  RESOLVED_THEMES,
  THEME_MODES,
  TIME_FORMATS,
} from './constants'

export type AppLocale = (typeof APP_LOCALES)[number]
export type ThemeMode = (typeof THEME_MODES)[number]
export type ResolvedTheme = (typeof RESOLVED_THEMES)[number]
export type AccentColor = (typeof ACCENT_COLORS)[number]
export type NavbarPosition = (typeof NAVBAR_POSITIONS)[number]
export type TimeFormat = (typeof TIME_FORMATS)[number]
export type LogLevel = (typeof LOG_LEVELS)[number]
export type EarthquakeNotificationPresentation =
  (typeof EARTHQUAKE_NOTIFICATION_PRESENTATIONS)[number]
export type MapTileProvider = (typeof MAP_TILE_PROVIDERS)[number]
export type MapThemeMode = (typeof MAP_THEME_MODES)[number]
export type EarthquakeFilter = (typeof EARTHQUAKE_FILTERS)[number]
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'

export interface AppSettings {
  settingsRevision: 4
  uiLanguage: AppLocale
  theme: ThemeMode
  accentColor: AccentColor
  navbarPosition: NavbarPosition
  pageZoom: number
  timeFormat: TimeFormat
  startOnStartup: boolean
  alwaysOnTop: boolean
  contentProtection: boolean
  showTaskbar: boolean
  showTrayIcon: boolean
  minimizeToTrayOnClose: boolean
  startMinimized: boolean
  autoUpdate: boolean
  telemetryEnabled: boolean
  unattendedUpdates: boolean
  logLevel: LogLevel
  earthquakeLatitude: number
  earthquakeLongitude: number
  fcmCheckIntervalMinutes: number
  realtimeAlertsEnabled: boolean
  realtimeSilentWhenMild: boolean
  realtimeNotificationPresentation: EarthquakeNotificationPresentation
  seismicNotificationsEnabled: boolean
  seismicMinimumMagnitude: number
  seismicMaximumDistanceKm: number
  seismicNotificationPresentation: EarthquakeNotificationPresentation
  earthquakeFilter: EarthquakeFilter
  mapTileProvider: MapTileProvider
  mapTheme: MapThemeMode
  mapApiKey: string
}

export type AppSettingsPatch = {
  [Key in keyof Omit<AppSettings, 'settingsRevision'>]?: AppSettings[Key] | undefined
}

export type EarthquakeEventKind = 'realtime' | 'seismic-network'

export interface EarthquakeEvent {
  id: string
  kind: EarthquakeEventKind
  source: string
  latitude: number
  longitude: number
  receivedAt: string
  occurredAt?: string | undefined
  magnitude?: number | undefined
  depthKm?: number | undefined
  place?: string | undefined
  revision?: number | undefined
  sourceIntensity?: number | undefined
  estimatedIntensity?: number | undefined
  waveSpeedKmPerSecond?: number | undefined
  alertDelaySeconds?: number | undefined
  distanceKm?: number | undefined
  magnitudeRange?: number | undefined
  reportCount?: number | undefined
  providerData?: string | undefined
  warning?: string | undefined
}

export interface SessionDocument {
  id: string
  title: string
  isDefaultTitle: boolean
  createdAt: string
  updatedAt: string
  earthquake?: EarthquakeEvent | undefined
  magnitude?: number | undefined
}

export interface SessionSummary {
  id: string
  title: string
  isDefaultTitle: boolean
  createdAt: string
  updatedAt: string
  magnitude?: number | undefined
  latitude?: number | undefined
  longitude?: number | undefined
  place?: string | undefined
  occurredAt?: string | undefined
}

export interface SidebarState {
  open: boolean
  width?: number | undefined
}

export interface BootstrapPayload {
  settings: AppSettings
  sessions: SessionSummary[]
  currentSession: SessionDocument | null
  sidebar: SidebarState | null
  platform: DesktopPlatform
  version: string
  earthquakeStatus: EarthquakeServiceStatus
}

export type EarthquakeConnectionState =
  'not-configured' | 'connecting' | 'connected' | 'disconnected' | 'error'

export interface EarthquakeServiceStatus {
  state: EarthquakeConnectionState
  topics: string[]
  subscribedTopics: string[]
  token?: string
  backendUserId?: string
  backendRegistered?: boolean
  tileRegistered?: boolean
  locationSynchronized?: boolean
  topicMembershipConfirmed?: boolean
  firebaseInstallationId?: string
  gcmAndroidId?: string
  gcmAppId?: string
  firebaseProjectId?: string
  packageId?: string
  installationCreatedAt?: string
  authTokenExpiresAt?: string
  persistentMessageCount?: number
  lastCheckedAt?: string
  nextCheckAt?: string
  message?: string
}

export interface EarthquakeReceivedEvent {
  session: SessionDocument
  presentation: EarthquakeNotificationPresentation | 'none'
  shouldAlarm: boolean
}

export interface EarthquakeNotificationOpenEvent {
  sessionId: string
}

export interface DeleteSessionResult {
  deleted: boolean
}

export interface RendererLogEntry {
  level: LogLevel
  module: string
  message: string
  details?: string
}

export interface UpdateStateEvent {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error'
  version?: string
  percent?: number
  releaseNotes?: string
  message?: string
  pageUrl?: string
}
