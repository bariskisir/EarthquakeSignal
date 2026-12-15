import { SIDEBAR_WIDTH_LIMITS } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type {
  AppSettings,
  BootstrapPayload,
  DesktopPlatform,
  EarthquakeFilter,
  EarthquakeServiceStatus,
  SessionDocument,
  SessionSummary,
  UpdateStateEvent,
} from '@shared/types'

export type AppPage = 'workspace' | 'settings'
export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'map'
  | 'earthquake'
  | 'alerts'
  | 'window'
  | 'tray'
  | 'updates'
  | 'telemetry'
  | 'logging'
  | 'about'

export interface AppState {
  initialized: boolean
  page: AppPage
  settingsSection: SettingsSection
  settings: AppSettings
  platform: DesktopPlatform
  version: string
  update: UpdateStateEvent
  sessions: SessionSummary[]
  currentSession: SessionDocument | null
  sessionViewNonce: number
  sessionsSidebarOpen: boolean
  sessionsSidebarWidth: number
  settingsSidebarCollapsed: boolean
  earthquakeStatus: EarthquakeServiceStatus
  fullscreenEarthquake: SessionDocument | null
  earthquakeFilter: EarthquakeFilter
}

const compareSessionSummariesDesc = (left: SessionSummary, right: SessionSummary): number => {
  if (right.createdAt > left.createdAt) return 1
  if (right.createdAt < left.createdAt) return -1
  return 0
}

const sortSessions = (sessions: SessionSummary[]): SessionSummary[] =>
  [...sessions].sort(compareSessionSummariesDesc)

const upsertSortedSession = (
  sessions: SessionSummary[],
  summary: SessionSummary,
): SessionSummary[] => {
  const existingIndex = sessions.findIndex((item) => item.id === summary.id)
  if (existingIndex === -1) {
    const first = sessions[0]
    if (!first || summary.createdAt >= first.createdAt) return [summary, ...sessions]
    const insertAt = sessions.findIndex((item) => item.createdAt < summary.createdAt)
    if (insertAt === -1) return [...sessions, summary]
    return [...sessions.slice(0, insertAt), summary, ...sessions.slice(insertAt)]
  }
  const existing = sessions[existingIndex]
  if (existing && existing.createdAt === summary.createdAt) {
    const next = [...sessions]
    next[existingIndex] = summary
    return next
  }
  const withoutExisting = [
    ...sessions.slice(0, existingIndex),
    ...sessions.slice(existingIndex + 1),
  ]
  const insertAt = withoutExisting.findIndex((item) => item.createdAt < summary.createdAt)
  if (insertAt === -1) return [...withoutExisting, summary]
  if (insertAt === 0) return [summary, ...withoutExisting]
  return [...withoutExisting.slice(0, insertAt), summary, ...withoutExisting.slice(insertAt)]
}

export const createInitialAppState = (): AppState => ({
  initialized: false,
  page: 'workspace',
  settingsSection: 'general',
  settings: structuredClone(DEFAULT_SETTINGS),
  platform: 'win32',
  version: '0.0.0',
  update: { state: 'idle' },
  sessions: [],
  currentSession: null,
  sessionViewNonce: 0,
  sessionsSidebarOpen: true,
  sessionsSidebarWidth: SIDEBAR_WIDTH_LIMITS.default,
  settingsSidebarCollapsed: false,
  earthquakeStatus: { state: 'disconnected', topics: [], subscribedTopics: [] },
  fullscreenEarthquake: null,
  earthquakeFilter: 'all',
})

export class AppStore {
  private state: AppState
  private readonly listeners = new Set<() => void>()

  public constructor(initialState: AppState = createInitialAppState()) {
    this.state = initialState
  }

  public getState = (): AppState => this.state

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public hydrate(payload: BootstrapPayload): void {
    if (this.state.initialized) return
    this.update({
      ...this.state,
      initialized: true,
      settings: payload.settings,
      platform: payload.platform,
      version: payload.version,
      sessions: sortSessions(payload.sessions),
      currentSession: payload.currentSession,
      sessionsSidebarOpen: payload.sidebar?.open ?? this.state.sessionsSidebarOpen,
      sessionsSidebarWidth:
        payload.sidebar?.width !== undefined
          ? Math.min(
              SIDEBAR_WIDTH_LIMITS.max,
              Math.max(SIDEBAR_WIDTH_LIMITS.min, Math.round(payload.sidebar.width)),
            )
          : this.state.sessionsSidebarWidth,
      earthquakeStatus: payload.earthquakeStatus,
      earthquakeFilter: payload.settings.earthquakeFilter,
    })
  }

  public setPage(page: AppPage): void {
    if (this.state.page === page) return
    this.update({ ...this.state, page })
  }

  public setSettingsSection(settingsSection: SettingsSection): void {
    if (this.state.settingsSection === settingsSection) return
    this.update({ ...this.state, settingsSection })
  }

  public setSettings(settings: AppSettings): void {
    this.update({
      ...this.state,
      settings,
      earthquakeFilter: settings.earthquakeFilter,
    })
  }

  public addSessionSummary(summary: SessionSummary): void {
    this.update({
      ...this.state,
      sessions: upsertSortedSession(this.state.sessions, summary),
    })
  }

  public replaceSessionSummary(summary: SessionSummary): void {
    this.update({
      ...this.state,
      sessions: upsertSortedSession(this.state.sessions, summary),
    })
  }

  public applyEarthquakeReceived(
    session: SessionDocument,
    summary: SessionSummary,
    fullscreen: boolean,
  ): void {
    this.update({
      ...this.state,
      sessions: upsertSortedSession(this.state.sessions, summary),
      ...(this.state.currentSession?.id === session.id ? { currentSession: session } : {}),
      ...(fullscreen ? { fullscreenEarthquake: session } : {}),
    })
  }

  public removeSessionSummary(sessionId: string): void {
    this.update({
      ...this.state,
      sessions: this.state.sessions.filter((item) => item.id !== sessionId),
    })
  }

  public setCurrentSession(session: SessionDocument | null): void {
    this.update({
      ...this.state,
      currentSession: session,
      sessionViewNonce: this.state.sessionViewNonce + 1,
    })
  }

  public replaceCurrentSession(session: SessionDocument): void {
    if (this.state.currentSession?.id !== session.id) return
    this.update({ ...this.state, currentSession: session })
  }

  public setUpdateState(update: UpdateStateEvent): void {
    this.update({ ...this.state, update })
  }

  public setSessionsSidebarOpen(sessionsSidebarOpen: boolean): void {
    if (this.state.sessionsSidebarOpen === sessionsSidebarOpen) return
    this.update({ ...this.state, sessionsSidebarOpen })
  }

  public setSessionsSidebarWidth(width: number): void {
    const sessionsSidebarWidth = Math.min(
      SIDEBAR_WIDTH_LIMITS.max,
      Math.max(SIDEBAR_WIDTH_LIMITS.min, Math.round(width)),
    )
    if (this.state.sessionsSidebarWidth === sessionsSidebarWidth) return
    this.update({ ...this.state, sessionsSidebarWidth })
  }

  public setSettingsSidebarCollapsed(settingsSidebarCollapsed: boolean): void {
    if (this.state.settingsSidebarCollapsed === settingsSidebarCollapsed) return
    this.update({ ...this.state, settingsSidebarCollapsed })
  }

  public setEarthquakeStatus(earthquakeStatus: EarthquakeServiceStatus): void {
    this.update({ ...this.state, earthquakeStatus })
  }

  public setFullscreenEarthquake(fullscreenEarthquake: SessionDocument | null): void {
    this.update({ ...this.state, fullscreenEarthquake })
  }

  public setEarthquakeFilter(earthquakeFilter: EarthquakeFilter): void {
    if (this.state.earthquakeFilter === earthquakeFilter) return
    this.update({ ...this.state, earthquakeFilter })
  }

  private update(next: AppState): void {
    this.state = next
    for (const listener of this.listeners) listener()
  }
}

export const appStore = new AppStore()
