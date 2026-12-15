import type { EarthquakeFilter } from '@shared/types'
import { useCallback } from 'react'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { useToast } from '@renderer/ui/Toast'
import { toSessionSummary } from '@renderer/utils/formatters'
import { useTranslation } from './useTranslation'

const logger = createRendererLogger('SessionCommands')
let selectionRevision = 0

export const useSessionCommands = () => {
  const sessions = useAppSelector((state) => state.sessions)
  const currentSessionId = useAppSelector((state) => state.currentSession?.id ?? null)
  const { showError } = useToast()
  const { t } = useTranslation()

  const openSession = useCallback(
    async (id: string): Promise<void> => {
      const revision = ++selectionRevision
      try {
        const session = await window.app.getSession(id)
        if (revision === selectionRevision) appStore.setCurrentSession(session)
      } catch (error) {
        if (revision !== selectionRevision) return
        logger.error('Session could not be loaded.', error)
        showError(t('errors.generic'))
      }
    },
    [showError, t],
  )

  const clearSession = useCallback((): void => {
    selectionRevision += 1
    appStore.setCurrentSession(null)
  }, [])

  const renameSession = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      try {
        const session = await window.app.renameSession(id, title)
        appStore.replaceSessionSummary(toSessionSummary(session))
        appStore.replaceCurrentSession(session)
        return true
      } catch (error) {
        logger.error('Session could not be renamed.', error)
        showError(t('errors.generic'))
        return false
      }
    },
    [showError, t],
  )

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      const revision = ++selectionRevision
      try {
        const result = await window.app.deleteSession(id)
        if (!result.deleted) return
        appStore.removeSessionSummary(id)
        if (currentSessionId !== id) return
        const remaining = sessions.filter((item) => item.id !== id)
        const nextSession = remaining[0] ? await window.app.getSession(remaining[0].id) : null
        if (revision === selectionRevision) appStore.setCurrentSession(nextSession)
      } catch (error) {
        logger.error('Session could not be deleted.', error)
        showError(t('errors.generic'))
      }
    },
    [currentSessionId, sessions, showError, t],
  )

  const deleteAllSessions = useCallback(
    async (filter: EarthquakeFilter): Promise<boolean> => {
      const revision = ++selectionRevision
      try {
        const deletedIds = await window.app.deleteAllSessions(filter)
        deletedIds.forEach((id) => {
          appStore.removeSessionSummary(id)
        })
        if (
          currentSessionId !== null &&
          deletedIds.includes(currentSessionId) &&
          revision === selectionRevision
        ) {
          appStore.setCurrentSession(null)
        }
        return true
      } catch (error) {
        logger.error('Sessions could not be deleted.', error)
        showError(t('errors.generic'))
        return false
      }
    },
    [currentSessionId, showError, t],
  )

  return { clearSession, deleteAllSessions, deleteSession, openSession, renameSession, sessions }
}
