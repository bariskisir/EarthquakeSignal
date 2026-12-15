import { describe, expect, it } from 'vitest'
import { AppStore } from '../src/renderer/src/state/AppStore'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import type { BootstrapPayload, SessionDocument } from '../src/shared/types'

const session = (id: string, title = 'New Session'): SessionDocument => ({
  id,
  title,
  isDefaultTitle: title === 'New Session',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

const bootstrap = (overrides: Partial<BootstrapPayload> = {}): BootstrapPayload => ({
  settings: { ...DEFAULT_SETTINGS, theme: 'light' },
  sessions: [session('00000000-0000-4000-8000-000000000001')],
  currentSession: session('00000000-0000-4000-8000-000000000001'),
  sidebar: null,
  platform: 'linux',
  version: '1.0.0',
  earthquakeStatus: {
    state: 'connected',
    topics: ['global', 'x21y12'],
    subscribedTopics: ['global', 'x21y12'],
  },
  ...overrides,
})

describe('AppStore', () => {
  it('hydrates application state once', () => {
    const store = new AppStore()
    store.hydrate(bootstrap({ sidebar: { open: false } }))
    store.hydrate(bootstrap({ version: '2.0.0' }))

    expect(store.getState()).toMatchObject({
      initialized: true,
      version: '1.0.0',
      sessionsSidebarOpen: false,
      platform: 'linux',
    })
    expect(store.getState().settings.theme).toBe('light')
  })

  it('notifies subscribers when state changes', () => {
    const store = new AppStore()
    let calls = 0
    const unsubscribe = store.subscribe(() => {
      calls += 1
    })

    store.setPage('settings')
    store.setPage('settings')
    unsubscribe()
    store.setPage('workspace')

    expect(calls).toBe(1)
  })

  it('adds, replaces, and removes session summaries', () => {
    const store = new AppStore()
    const first = session('00000000-0000-4000-8000-000000000001')
    store.addSessionSummary(first)
    store.replaceSessionSummary({ ...first, title: 'Renamed', isDefaultTitle: false })
    store.removeSessionSummary(first.id)

    expect(store.getState().sessions).toHaveLength(0)
  })

  it('keeps earthquake sessions ordered by creation time', () => {
    const store = new AppStore()
    store.addSessionSummary({
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Older',
      isDefaultTitle: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    store.addSessionSummary({
      id: '00000000-0000-4000-8000-000000000002',
      title: 'Newer',
      isDefaultTitle: false,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    })

    expect(store.getState().sessions.map((item) => item.title)).toEqual(['Newer', 'Older'])
  })

  it('updates only the active session document', () => {
    const store = new AppStore()
    const first = session('00000000-0000-4000-8000-000000000001')
    store.setCurrentSession(first)
    store.replaceCurrentSession(session('00000000-0000-4000-8000-000000000002', 'Other'))
    store.replaceCurrentSession({ ...first, title: 'Renamed', isDefaultTitle: false })

    expect(store.getState().currentSession?.title).toBe('Renamed')
  })

  it('hydrates and clamps the persisted sidebar width', () => {
    const store = new AppStore()
    store.hydrate(bootstrap({ sidebar: { open: true, width: 900 } }))

    expect(store.getState().sessionsSidebarWidth).toBe(420)

    const roundedStore = new AppStore()
    roundedStore.hydrate(bootstrap({ sidebar: { open: true, width: 251.6 } }))

    expect(roundedStore.getState().sessionsSidebarWidth).toBe(252)
  })

  it('clamps sidebar width updates', () => {
    const store = new AppStore()
    store.setSessionsSidebarWidth(100)
    expect(store.getState().sessionsSidebarWidth).toBe(140)
    store.setSessionsSidebarWidth(500)
    expect(store.getState().sessionsSidebarWidth).toBe(420)
    store.setSessionsSidebarWidth(250.4)
    expect(store.getState().sessionsSidebarWidth).toBe(250)
  })

  it('tracks filters, sidebar visibility, and updater state', () => {
    const store = new AppStore()
    store.setSessionsSidebarOpen(false)
    store.setEarthquakeFilter('5')
    store.setUpdateState({ state: 'available', version: '1.9.0' })

    expect(store.getState()).toMatchObject({
      sessionsSidebarOpen: false,
      earthquakeFilter: '5',
      update: { state: 'available', version: '1.9.0' },
    })
  })

  it('applies received earthquakes in a single store notification', () => {
    const store = new AppStore()
    const existing = session('00000000-0000-4000-8000-000000000001', 'First')
    store.setCurrentSession(existing)
    store.addSessionSummary(existing)

    let notifications = 0
    store.subscribe(() => {
      notifications += 1
    })

    const incoming: SessionDocument = {
      id: '00000000-0000-4000-8000-000000000002',
      title: 'M6.4 Alert',
      isDefaultTitle: false,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    }
    store.applyEarthquakeReceived(incoming, incoming, true)

    expect(notifications).toBe(1)
    expect(store.getState().fullscreenEarthquake).toEqual(incoming)
    expect(store.getState().currentSession).toEqual(existing)
    expect(store.getState().sessions.map((item) => item.id)).toEqual([incoming.id, existing.id])

    const updatedExisting = { ...existing, title: 'Updated First' }
    store.applyEarthquakeReceived(updatedExisting, updatedExisting, false)

    expect(notifications).toBe(2)
    expect(store.getState().currentSession).toEqual(updatedExisting)
    expect(store.getState().fullscreenEarthquake).toEqual(incoming)
  })
})
