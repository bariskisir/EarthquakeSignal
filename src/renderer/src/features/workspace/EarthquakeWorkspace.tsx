import { Activity, Radio } from 'lucide-react'
import { filterSessionsByMagnitude } from '@shared/earthquakeFilters'
import { getEarthquakeProducedAt, getIntensityLabel } from '@shared/earthquake'
import { useMemo } from 'react'
import { useSessionCommands } from '@renderer/hooks/useSessionCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { EmptyState, Tag } from '@renderer/ui/Feedback'
import { formatDate } from '@renderer/utils/formatters'
import { EarthquakeEventMap } from './EarthquakeEventMap'
import { EarthquakeOverviewMap } from './EarthquakeOverviewMap'
import styles from './Workspace.module.css'

export const EarthquakeWorkspace = (): React.JSX.Element => {
  const session = useAppSelector((state) => state.currentSession)
  const sessions = useAppSelector((state) => state.sessions)
  const earthquakeFilter = useAppSelector((state) => state.earthquakeFilter)
  const sessionViewNonce = useAppSelector((state) => state.sessionViewNonce)
  const timeFormat = useAppSelector((state) => state.settings.timeFormat)
  const userLatitude = useAppSelector((state) => state.settings.earthquakeLatitude)
  const userLongitude = useAppSelector((state) => state.settings.earthquakeLongitude)
  const { t } = useTranslation()
  const { openSession } = useSessionCommands()
  const earthquake = session?.earthquake
  const producedAt = getEarthquakeProducedAt(earthquake?.occurredAt, earthquake?.alertDelaySeconds)
  const filteredSessions = useMemo(
    () => filterSessionsByMagnitude(sessions, earthquakeFilter),
    [earthquakeFilter, sessions],
  )

  if (!earthquake && filteredSessions.length === 0) {
    return (
      <div className={styles.workspace}>
        <div className={styles.emptyState}>
          <EmptyState icon={<Radio size={22} />} title={t('earthquake.waitingTitle')} />
        </div>
      </div>
    )
  }

  if (!earthquake) {
    return (
      <div className={styles.workspace}>
        <div className={styles.overviewMap}>
          <EarthquakeOverviewMap
            sessions={filteredSessions}
            userLatitude={userLatitude}
            userLongitude={userLongitude}
            timeFormat={timeFormat}
            onSelectSession={openSession}
          />
        </div>
      </div>
    )
  }

  return (
    <div className={styles.workspace}>
      <article className={styles.eventCard}>
        <header className={styles.eventHeader}>
          <div>
            <div className={styles.eventBadges}>
              <Tag tone={earthquake.kind === 'realtime' ? 'error' : 'primary'}>
                <span className={styles.badge}>
                  {earthquake.kind === 'realtime' ? <Radio size={12} /> : <Activity size={12} />}
                  {earthquake.kind === 'realtime'
                    ? t('earthquake.realtimeBadge')
                    : t('earthquake.seismicBadge')}
                </span>
              </Tag>
            </div>
            <h1>{session.title}</h1>
            {earthquake.place && <p>{earthquake.place}</p>}
          </div>
          {earthquake.magnitude !== undefined && (
            <div className={styles.magnitude}>
              <span>M</span>
              {earthquake.magnitude.toFixed(1)}
            </div>
          )}
        </header>
        <div className={styles.eventMap}>
          <EarthquakeEventMap
            key={`${earthquake.id}:${sessionViewNonce}`}
            earthquake={earthquake}
            userLatitude={userLatitude}
            userLongitude={userLongitude}
          />
        </div>
        <dl className={styles.metrics}>
          {earthquake.estimatedIntensity !== undefined && (
            <div>
              <dt>{t('earthquake.intensity')}</dt>
              <dd>
                {earthquake.estimatedIntensity.toFixed(1)}{' '}
                <span className={styles.intensityLabel}>
                  {t(
                    `earthquake.intensityLabels.${getIntensityLabel(earthquake.estimatedIntensity)}`,
                  )}
                </span>
              </dd>
            </div>
          )}
          {earthquake.distanceKm !== undefined && (
            <div>
              <dt>{t('earthquake.distance')}</dt>
              <dd>
                {earthquake.distanceKm.toFixed(1)} {t('earthquake.kilometres')}
              </dd>
            </div>
          )}
          {earthquake.depthKm !== undefined && (
            <div>
              <dt>{t('earthquake.depth')}</dt>
              <dd>
                {earthquake.depthKm.toFixed(1)} {t('earthquake.kilometres')}
              </dd>
            </div>
          )}
          <div>
            <dt>{t('earthquake.coordinates')}</dt>
            <dd>
              {earthquake.latitude.toFixed(4)}, {earthquake.longitude.toFixed(4)}
            </dd>
          </div>
          {earthquake.occurredAt && (
            <div>
              <dt>{t('earthquake.occurred')}</dt>
              <dd>
                {formatDate(earthquake.occurredAt, timeFormat)}
                <span className={styles.timeHint}>{t('earthquake.occurredHint')}</span>
              </dd>
            </div>
          )}
          {producedAt && (
            <div>
              <dt>{t('earthquake.produced')}</dt>
              <dd>
                {formatDate(producedAt, timeFormat)}
                <span className={styles.timeHint}>{t('earthquake.producedHint')}</span>
              </dd>
            </div>
          )}
          <div>
            <dt>{t('earthquake.received')}</dt>
            <dd>
              {formatDate(earthquake.receivedAt, timeFormat)}
              <span className={styles.timeHint}>{t('earthquake.receivedHint')}</span>
            </dd>
          </div>
          <div>
            <dt>{t('earthquake.source')}</dt>
            <dd>{earthquake.source}</dd>
          </div>
        </dl>
      </article>
    </div>
  )
}
