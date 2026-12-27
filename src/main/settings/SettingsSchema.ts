import {
  ACCENT_COLORS,
  APP_LOCALES,
  EARTHQUAKE_FILTERS,
  EARTHQUAKE_NOTIFICATION_PRESENTATIONS,
  LOG_LEVELS,
  MAP_THEME_MODES,
  MAP_TILE_PROVIDERS,
  NAVBAR_POSITIONS,
  PAGE_ZOOM_LIMITS,
  THEME_MODES,
  TIME_FORMATS,
} from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type {
  AccentColor,
  AppLocale,
  AppSettings,
  AppSettingsPatch,
  EarthquakeFilter,
  EarthquakeNotificationPresentation,
  LogLevel,
  MapThemeMode,
  MapTileProvider,
  NavbarPosition,
  ThemeMode,
  TimeFormat,
} from '@shared/types'

export type SafeParseResult<T> = { success: true; data: T } | { success: false; error: Error }

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const isOneOf = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)

const isFiniteInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

const isIntInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'

const isStringMax = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

type PatchKey = keyof AppSettingsPatch

const PATCH_VALIDATORS: { [K in PatchKey]: (value: unknown) => value is AppSettings[K] } = {
  uiLanguage: (v): v is AppLocale => isOneOf(v, APP_LOCALES),
  theme: (v): v is ThemeMode => isOneOf(v, THEME_MODES),
  accentColor: (v): v is AccentColor => isOneOf(v, ACCENT_COLORS),
  navbarPosition: (v): v is NavbarPosition => isOneOf(v, NAVBAR_POSITIONS),
  pageZoom: (v): v is number => isFiniteInRange(v, PAGE_ZOOM_LIMITS.min, PAGE_ZOOM_LIMITS.max),
  timeFormat: (v): v is TimeFormat => isOneOf(v, TIME_FORMATS),
  startOnStartup: isBoolean,
  alwaysOnTop: isBoolean,
  contentProtection: isBoolean,
  showTaskbar: isBoolean,
  showTrayIcon: isBoolean,
  minimizeToTrayOnClose: isBoolean,
  startMinimized: isBoolean,
  autoUpdate: isBoolean,
  telemetryEnabled: isBoolean,
  unattendedUpdates: isBoolean,
  logLevel: (v): v is LogLevel => isOneOf(v, LOG_LEVELS),
  earthquakeLatitude: (v): v is number => isFiniteInRange(v, -90, 90),
  earthquakeLongitude: (v): v is number => isFiniteInRange(v, -180, 180),
  fcmCheckIntervalMinutes: (v): v is number => isIntInRange(v, 1, 43_200),
  realtimeAlertsEnabled: isBoolean,
  realtimeSilentWhenMild: isBoolean,
  realtimeNotificationPresentation: (v): v is EarthquakeNotificationPresentation =>
    isOneOf(v, EARTHQUAKE_NOTIFICATION_PRESENTATIONS),
  seismicNotificationsEnabled: isBoolean,
  seismicMinimumMagnitude: (v): v is number => isFiniteInRange(v, 0, 10),
  seismicMaximumDistanceKm: (v): v is number => isIntInRange(v, 1, 20_000),
  seismicNotificationPresentation: (v): v is EarthquakeNotificationPresentation =>
    isOneOf(v, EARTHQUAKE_NOTIFICATION_PRESENTATIONS),
  earthquakeFilter: (v): v is EarthquakeFilter => isOneOf(v, EARTHQUAKE_FILTERS),
  mapTileProvider: (v): v is MapTileProvider => isOneOf(v, MAP_TILE_PROVIDERS),
  mapTheme: (v): v is MapThemeMode => isOneOf(v, MAP_THEME_MODES),
  mapApiKey: (v): v is string => isStringMax(v, 512),
}

const PATCH_KEYS = Object.keys(PATCH_VALIDATORS) as PatchKey[]

const parseSettings = (input: unknown): AppSettings => {
  const record = asRecord(input)
  if (!record) throw new Error('Settings must be an object.')
  if (record.settingsRevision !== 4) throw new Error('Unsupported settings revision.')

  const result: Record<string, unknown> = { settingsRevision: 4 }
  for (const key of PATCH_KEYS) {
    const value = record[key]
    if (!PATCH_VALIDATORS[key](value)) {
      throw new Error(`Invalid setting value for "${key}".`)
    }
    result[key] = value
  }

  const settings = result as unknown as AppSettings
  if (settings.minimizeToTrayOnClose && !settings.showTrayIcon) {
    throw new Error('Minimize to tray requires the tray icon to be enabled.')
  }
  if (settings.startMinimized && !settings.showTrayIcon) {
    throw new Error('Start minimized requires the tray icon to be enabled.')
  }
  return settings
}

const parseSettingsPatch = (input: unknown): AppSettingsPatch => {
  const record = asRecord(input)
  if (!record) throw new Error('Settings patch must be an object.')

  const patch: Record<string, unknown> = {}
  let fieldCount = 0
  for (const [key, value] of Object.entries(record)) {
    if (!Object.hasOwn(PATCH_VALIDATORS, key)) {
      throw new Error(`Unknown setting key "${key}".`)
    }
    if (value === undefined) continue
    const validator = PATCH_VALIDATORS[key as PatchKey]
    if (!validator(value)) {
      throw new Error(`Invalid setting value for "${key}".`)
    }
    patch[key] = value
    fieldCount += 1
  }

  if (fieldCount === 0) {
    throw new Error('At least one setting must be provided.')
  }
  return patch as AppSettingsPatch
}

const safeParse = <T>(parser: (input: unknown) => T, input: unknown): SafeParseResult<T> => {
  try {
    return { success: true, data: parser(input) }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error : new Error(String(error)) }
  }
}

export const settingsSchema = {
  parse: parseSettings,
  safeParse: (input: unknown): SafeParseResult<AppSettings> => safeParse(parseSettings, input),
}

export const settingsPatchSchema = {
  parse: parseSettingsPatch,
  safeParse: (input: unknown): SafeParseResult<AppSettingsPatch> =>
    safeParse(parseSettingsPatch, input),
}

export const normalizeSettings = (input: unknown): AppSettings => parseSettings(input)

export const parsePersistedSettings = (input: unknown): AppSettings => {
  const persisted = asRecord(input)
  if (!persisted) return structuredClone(DEFAULT_SETTINGS)

  const candidate: Record<string, unknown> = {
    ...structuredClone(DEFAULT_SETTINGS),
    ...persisted,
    settingsRevision: 4,
  }
  const previousRevision =
    typeof persisted.settingsRevision === 'number' ? persisted.settingsRevision : 1
  if (previousRevision < 3) {
    if (persisted.seismicMinimumMagnitude === 3) candidate.seismicMinimumMagnitude = 4
    if (persisted.seismicMaximumDistanceKm === 500) candidate.seismicMaximumDistanceKm = 1_000
  }
  if (persisted.mapTheme === 'auto') candidate.mapTheme = 'system'
  if (persisted.mapTileProvider === 'openFreeMap') candidate.mapTileProvider = 'google'
  if (
    typeof persisted.cartoApiKey === 'string' &&
    typeof candidate.mapApiKey === 'string' &&
    candidate.mapApiKey === ''
  ) {
    candidate.mapApiKey = persisted.cartoApiKey
  }
  const parsed = settingsSchema.safeParse(candidate)
  return parsed.success ? parsed.data : structuredClone(DEFAULT_SETTINGS)
}
