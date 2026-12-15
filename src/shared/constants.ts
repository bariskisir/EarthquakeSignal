export const APP_LOCALES = ['en', 'tr', 'de', 'fr', 'pt', 'zh', 'es', 'ru', 'ja', 'ko'] as const
export const THEME_MODES = ['system', 'light', 'dark'] as const
export const RESOLVED_THEMES = ['light', 'dark'] as const
export const ACCENT_COLORS = [
  'default',
  'orange',
  'bark',
  'sage',
  'olive',
  'viridian',
  'prussian-green',
  'blue',
  'purple',
  'magenta',
  'red',
] as const
export const NAVBAR_POSITIONS = ['left', 'top'] as const
export const TIME_FORMATS = ['24-hour', '12-hour'] as const
export const LOG_LEVELS = ['error', 'warn', 'info', 'debug', 'verbose'] as const
export const PAGE_ZOOM_LIMITS = { min: 0.5, max: 2, step: 0.1, default: 1 } as const
export const SIDEBAR_WIDTH_LIMITS = { min: 140, max: 420, default: 190 } as const
export const EARTHQUAKE_NOTIFICATION_PRESENTATIONS = ['fullscreen', 'normal'] as const
export const MAP_TILE_PROVIDERS = [
  'esri',
  'esriStreet',
  'esriImagery',
  'esriTopo',
  'osm',
  'osmHot',
  'openTopoMap',
  'cyclOsm',
  'wikimedia',
  'carto',
  'google',
] as const
export const MAP_TILE_PROVIDERS_REQUIRING_API_KEY = ['carto'] as const
export const MAP_THEME_MODES = ['system', 'light', 'dark'] as const
export const EARTHQUAKE_FILTERS = ['all', '3', '4', '5'] as const
