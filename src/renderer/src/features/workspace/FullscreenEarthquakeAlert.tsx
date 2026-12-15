import { getIntensityLabel } from '@shared/earthquake'
import { useCallback, useEffect } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { stopEarthquakeAlarm } from '@renderer/services/EarthquakeAlarmService'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { EarthquakeEventMap } from './EarthquakeEventMap'
import styles from './FullscreenEarthquakeAlert.module.css'

const logger = createRendererLogger('FullscreenEarthquakeAlert')

export const FullscreenEarthquakeAlert = (): React.JSX.Element | null => {
  const session = useAppSelector((state) => state.fullscreenEarthquake)
  const userLatitude = useAppSelector((state) => state.settings.earthquakeLatitude)
  const userLongitude = useAppSelector((state) => state.settings.earthquakeLongitude)
  const { t } = useTranslation()
  const earthquake = session?.earthquake

  const dismiss = useCallback((): void => {
    stopEarthquakeAlarm()
    appStore.setFullscreenEarthquake(null)
    void window.app.dismissFullscreenEarthquake().catch((error: unknown) => {
      logger.warn('Fullscreen earthquake warning could not be dismissed.', error)
    })
  }, [])

  useEffect(() => {
    if (!earthquake) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [earthquake, dismiss])

  if (!session || !earthquake) return null

  const location = earthquake.place ?? `${earthquake.latitude}, ${earthquake.longitude}`
  const magnitude =
    earthquake.magnitude === undefined ? 'M —' : `M ${earthquake.magnitude.toFixed(1)}`
  const intensityLabel =
    earthquake.estimatedIntensity !== undefined
      ? getIntensityLabel(earthquake.estimatedIntensity)
      : null

  return (
    <div
      className={`${styles.overlay} ${intensityLabel ? styles[intensityLabel] : ''}`}
      role="alertdialog"
      aria-modal="true"
    >
      <section className={styles.summary}>
        <span className={styles.eyebrow}>{t('earthquake.fullscreenAlert')}</span>
        <h1>
          {magnitude} – {location}
        </h1>
        {earthquake.estimatedIntensity !== undefined && (
          <p className={styles.intensity}>
            {t(`earthquake.intensityLabels.${getIntensityLabel(earthquake.estimatedIntensity)}`)}
          </p>
        )}
        {earthquake.distanceKm !== undefined && (
          <p>
            {earthquake.distanceKm.toFixed(0)} {t('earthquake.kilometres')}
          </p>
        )}
      </section>
      <div className={styles.mapPanel}>
        <EarthquakeEventMap
          key={earthquake.id}
          earthquake={earthquake}
          userLatitude={userLatitude}
          userLongitude={userLongitude}
          mode="fullscreen"
          showWave
        />
      </div>
      <button type="button" className={styles.dismiss} onClick={dismiss}>
        {t('windowControls.close')}
      </button>
    </div>
  )
}
