import { useEffect, useRef } from 'react'
import { translate } from '@renderer/i18n'
import { playEarthquakeAlarm, stopEarthquakeAlarm } from '@renderer/services/EarthquakeAlarmService'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { useToast } from '@renderer/ui/Toast'
import { toSessionSummary } from '@renderer/utils/formatters'

const logger = createRendererLogger('AppBootstrap')

export const useAppBootstrap = (): void => {
  const initialized = useAppSelector((state) => state.initialized)
  const sessionsSidebarOpen = useAppSelector((state) => state.sessionsSidebarOpen)
  const sessionsSidebarWidth = useAppSelector((state) => state.sessionsSidebarWidth)
  const toast = useToast()
  const toastRef = useRef(toast)

  useEffect(() => {
    toastRef.current = toast
  }, [toast])

  useEffect(() => {
    if (!initialized) return
    void window.app
      .setSidebarState({ open: sessionsSidebarOpen, width: sessionsSidebarWidth })
      .catch((error: unknown) => {
        logger.warn('Sessions sidebar state could not be persisted.', error)
      })
  }, [initialized, sessionsSidebarOpen, sessionsSidebarWidth])

  useEffect(() => {
    let active = true

    const cleanup = [
      window.app.onUpdateState((event) => appStore.setUpdateState(event)),
      window.app.onSettingsOpenRequested(() => appStore.setPage('settings')),
      window.app.onEarthquakeStatus((status) => appStore.setEarthquakeStatus(status)),
      window.app.onEarthquakeReceived((event) => {
        appStore.replaceSessionSummary(toSessionSummary(event.session))
        appStore.replaceCurrentSession(event.session)
        if (event.presentation === 'fullscreen') {
          appStore.setFullscreenEarthquake(event.session)
        }
        if (event.shouldAlarm) {
          void playEarthquakeAlarm(event.presentation === 'fullscreen').catch((error: unknown) => {
            logger.warn('Realtime earthquake alarm could not be played.', error)
          })
        }
      }),
      window.app.onEarthquakeNotificationOpened((event) => {
        appStore.setPage('workspace')
        appStore.setSessionsSidebarOpen(true)
        void window.app
          .getSession(event.sessionId)
          .then((session) => appStore.setCurrentSession(session))
          .catch((error: unknown) => {
            logger.warn('Clicked earthquake session could not be opened.', error)
          })
      }),
    ]

    void window.app
      .bootstrap()
      .then((payload) => {
        if (!active) return
        appStore.hydrate(payload)
        document.documentElement.lang = payload.settings.uiLanguage
      })
      .catch((error: unknown) => {
        logger.error('Renderer bootstrap failed.', error)
        toastRef.current.showError(translate('en', 'errors.generic'))
      })

    return () => {
      active = false
      cleanup.forEach((unsubscribe) => {
        unsubscribe()
      })
      stopEarthquakeAlarm()
    }
  }, [])
}
