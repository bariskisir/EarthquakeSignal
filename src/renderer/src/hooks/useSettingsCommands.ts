import type { AppSettings, AppSettingsPatch, EarthquakeEventKind } from '@shared/types'
import { useCallback } from 'react'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import {
  applySettingsPatch,
  SettingsPersistenceQueue,
} from '@renderer/state/SettingsPersistenceQueue'
import { useToast } from '@renderer/ui/Toast'
import { useTranslation } from './useTranslation'

const logger = createRendererLogger('SettingsCommands')
const persistenceQueue = new SettingsPersistenceQueue()

let latestGeneration = 0
let inFlightWrites = 0
let lastConfirmedSettings: AppSettings | null = null

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const useSettingsCommands = () => {
  const { showError, showSuccess } = useToast()
  const { t } = useTranslation()

  const saveSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<boolean> => {
      if (Object.keys(patch).length === 0) return true

      const current = appStore.getState().settings
      if (inFlightWrites === 0) lastConfirmedSettings = current
      inFlightWrites += 1
      const generation = ++latestGeneration

      const optimistic = applySettingsPatch(current, patch)
      appStore.setSettings(optimistic)
      document.documentElement.lang = optimistic.uiLanguage

      try {
        const saved = await persistenceQueue.enqueue(patch, window.app.saveSettings)
        lastConfirmedSettings = saved
        if (generation === latestGeneration) {
          appStore.setSettings(saved)
          document.documentElement.lang = saved.uiLanguage
        }
        return true
      } catch (error) {
        logger.error('Settings could not be saved.', error)
        if (generation === latestGeneration && lastConfirmedSettings !== null) {
          appStore.setSettings(lastConfirmedSettings)
          document.documentElement.lang = lastConfirmedSettings.uiLanguage
        }
        showError(errorText(error))
        return false
      } finally {
        inFlightWrites = Math.max(0, inFlightWrites - 1)
        if (inFlightWrites === 0) lastConfirmedSettings = null
      }
    },
    [showError],
  )

  const refreshEarthquakeConnection = useCallback(async (): Promise<void> => {
    try {
      appStore.setEarthquakeStatus(await window.app.refreshEarthquakeConnection())
    } catch (error) {
      logger.error('Earthquake connection could not be refreshed.', error)
      showError(t('errors.generic'))
    }
  }, [showError, t])

  const resetEarthquakeRegistration = useCallback(async (): Promise<void> => {
    try {
      appStore.setEarthquakeStatus(await window.app.resetEarthquakeRegistration())
      showSuccess(t('earthquake.resetRegistrationComplete'))
    } catch (error) {
      logger.error('Earthquake registration could not be reset.', error)
      showError(t('errors.generic'))
    }
  }, [showError, showSuccess, t])

  const testEarthquake = useCallback(
    async (kind: EarthquakeEventKind): Promise<void> => {
      try {
        await window.app.testEarthquake(kind)
        showSuccess(t('earthquake.testCreated'))
      } catch (error) {
        logger.error('Test earthquake could not be created.', error)
        showError(t('errors.generic'))
      }
    },
    [showError, showSuccess, t],
  )

  return {
    refreshEarthquakeConnection,
    resetEarthquakeRegistration,
    saveSettings,
    testEarthquake,
  }
}
