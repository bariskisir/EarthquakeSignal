import { createEarthquakeTopics } from '@shared/earthquake'
import type { AppSettingsPatch, EarthquakeEventKind } from '@shared/types'
import { useMemo, useState } from 'react'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tag } from '@renderer/ui/Feedback'
import { StepperField } from '@renderer/ui/Fields'
import { ConfirmModal } from '@renderer/ui/Modal'
import { EarthquakeLocationMap } from '../components/EarthquakeLocationMap'
import styles from '../SettingsPage.module.css'

interface EarthquakeSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

type StatusTone = 'default' | 'primary' | 'success' | 'warning' | 'error'

export const EarthquakeSection = ({
  onSettingsChange,
}: EarthquakeSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const status = useAppSelector((state) => state.earthquakeStatus)
  const { refreshEarthquakeConnection, resetEarthquakeRegistration, testEarthquake } =
    useSettingsCommands()
  const { t } = useTranslation()
  const [latitude, setLatitude] = useState(settings.earthquakeLatitude)
  const [longitude, setLongitude] = useState(settings.earthquakeLongitude)
  const [savingLocation, setSavingLocation] = useState(false)
  const [checking, setChecking] = useState(false)
  const [resettingRegistration, setResettingRegistration] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [testing, setTesting] = useState<EarthquakeEventKind | null>(null)
  const topics = useMemo(() => createEarthquakeTopics(latitude, longitude), [latitude, longitude])

  const saveLocation = async (): Promise<void> => {
    if (savingLocation) return
    setSavingLocation(true)
    try {
      const saved = await onSettingsChange({
        earthquakeLatitude: latitude,
        earthquakeLongitude: longitude,
      })
      if (saved) await refreshEarthquakeConnection()
    } finally {
      setSavingLocation(false)
    }
  }

  const checkConnection = async (): Promise<void> => {
    if (checking) return
    setChecking(true)
    try {
      await refreshEarthquakeConnection()
    } finally {
      setChecking(false)
    }
  }

  const resetRegistration = async (): Promise<void> => {
    if (resettingRegistration) return
    setResettingRegistration(true)
    try {
      await resetEarthquakeRegistration()
      setConfirmReset(false)
    } finally {
      setResettingRegistration(false)
    }
  }

  const runTest = async (kind: EarthquakeEventKind): Promise<void> => {
    if (testing) return
    setTesting(kind)
    try {
      await testEarthquake(kind)
    } finally {
      setTesting(null)
    }
  }

  const statusDescription =
    status.state === 'not-configured'
      ? t('earthquake.fcmNotConfiguredDescription')
      : status.state === 'connected' && status.subscribedTopics.length === 0
        ? t('earthquake.topicSubscriptionFailedDescription')
        : (status.message ?? t('earthquake.fcmStatusDescription'))

  const statusTone: StatusTone =
    status.state === 'connected'
      ? status.subscribedTopics.length === status.topics.length
        ? 'success'
        : 'warning'
      : status.state === 'error'
        ? 'error'
        : status.state === 'connecting'
          ? 'primary'
          : 'default'

  const confirmedTag = (confirmed: boolean): React.JSX.Element => (
    <Tag tone={confirmed ? 'success' : 'error'}>
      {t(confirmed ? 'earthquake.confirmed' : 'earthquake.notConfirmed')}
    </Tag>
  )

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('earthquake.title')}</h1>
          <p>{t('earthquake.locationDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('earthquake.locationGroup')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.locationGrid}>
            <SettingLabel
              title={t('earthquake.location')}
              description={t('earthquake.locationDescription')}
            />
            <div className={styles.mapColumn}>
              <EarthquakeLocationMap
                latitude={latitude}
                longitude={longitude}
                onChange={(nextLatitude, nextLongitude) => {
                  setLatitude(nextLatitude)
                  setLongitude(nextLongitude)
                }}
              />
              <div className={styles.locationSaveArea}>
                <span className={styles.selectedLocation}>
                  {longitude.toFixed(4)}, {latitude.toFixed(4)}
                </span>
                <Button
                  variant="primary"
                  loading={savingLocation}
                  onClick={() => void saveLocation()}
                >
                  {t('earthquake.saveLocation')}
                </Button>
              </div>
              <div className={styles.topicList}>
                <span>{t('earthquake.topics')}</span>
                {topics.map((topic) => (
                  <Tag key={topic}>{topic}</Tag>
                ))}
              </div>
            </div>
          </div>

          <div className={styles.rowStacked}>
            <div className={styles.rowTop}>
              <SettingLabel title={t('earthquake.fcmStatus')} description={statusDescription} />
              <Tag tone={statusTone}>{t(`earthquake.states.${status.state}`)}</Tag>
            </div>
            <div className={styles.fcmDetails}>
              {status.token && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.token')}</span>
                  <code className={styles.fcmToken}>{status.token}</code>
                </div>
              )}
              {status.backendUserId && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.backendUserId')}</span>
                  <code>{status.backendUserId}</code>
                </div>
              )}
              {status.backendRegistered !== undefined && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.backendRegistration')}</span>
                  {confirmedTag(status.backendRegistered)}
                </div>
              )}
              {status.tileRegistered !== undefined && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.tileRegistration')}</span>
                  {confirmedTag(status.tileRegistered)}
                </div>
              )}
              {status.locationSynchronized !== undefined && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.locationSynchronization')}</span>
                  {confirmedTag(status.locationSynchronized)}
                </div>
              )}
              {status.topicMembershipConfirmed !== undefined && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.topicMembership')}</span>
                  {confirmedTag(status.topicMembershipConfirmed)}
                </div>
              )}
              {status.firebaseInstallationId && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.firebaseInstallationId')}</span>
                  <code>{status.firebaseInstallationId}</code>
                </div>
              )}
              {status.gcmAndroidId && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.gcmAndroidId')}</span>
                  <code>{status.gcmAndroidId}</code>
                </div>
              )}
              {status.gcmAppId && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.gcmAppId')}</span>
                  <code>{status.gcmAppId}</code>
                </div>
              )}
              {status.firebaseProjectId && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.firebaseProjectId')}</span>
                  <code>{status.firebaseProjectId}</code>
                </div>
              )}
              {status.packageId && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.packageId')}</span>
                  <code>{status.packageId}</code>
                </div>
              )}
              {status.installationCreatedAt && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.installationCreated')}</span>
                  <time dateTime={status.installationCreatedAt}>
                    {new Date(status.installationCreatedAt).toLocaleString()}
                  </time>
                </div>
              )}
              {status.authTokenExpiresAt && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.authTokenExpires')}</span>
                  <time dateTime={status.authTokenExpiresAt}>
                    {new Date(status.authTokenExpiresAt).toLocaleString()}
                  </time>
                </div>
              )}
              {status.persistentMessageCount !== undefined && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.persistentMessageCount')}</span>
                  <code>{status.persistentMessageCount}</code>
                </div>
              )}
              {status.lastCheckedAt && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.lastCheck')}</span>
                  <time dateTime={status.lastCheckedAt}>
                    {new Date(status.lastCheckedAt).toLocaleString()}
                  </time>
                </div>
              )}
              {status.nextCheckAt && (
                <div className={styles.fcmDetail}>
                  <span>{t('earthquake.nextCheck')}</span>
                  <time dateTime={status.nextCheckAt}>
                    {new Date(status.nextCheckAt).toLocaleString()}
                  </time>
                </div>
              )}
            </div>
            <div className={styles.subscribedTopics}>
              <span>{t('earthquake.subscribedTopics')}</span>
              {status.subscribedTopics.length === 0 ? (
                <em>{t('earthquake.noSubscribedTopics')}</em>
              ) : (
                status.subscribedTopics.map((topic) => (
                  <Tag tone="success" key={topic}>
                    {topic}
                  </Tag>
                ))
              )}
            </div>
            <div className={styles.testButtons}>
              <Button size="sm" loading={checking} onClick={() => void checkConnection()}>
                {t('earthquake.checkNow')}
              </Button>
              <Button
                variant="danger-soft"
                size="sm"
                loading={resettingRegistration}
                onClick={() => setConfirmReset(true)}
              >
                {t('earthquake.resetRegistration')}
              </Button>
            </div>
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('earthquake.checkInterval')}
              description={t('earthquake.checkIntervalDescription')}
            />
            <div className={styles.control}>
              <StepperField
                value={settings.fcmCheckIntervalMinutes}
                min={1}
                max={43_200}
                ariaLabel={t('earthquake.checkInterval')}
                onChange={(fcmCheckIntervalMinutes) =>
                  void onSettingsChange({ fcmCheckIntervalMinutes })
                }
              />
              <span className={styles.unitLabel}>{t('earthquake.minutes')}</span>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('earthquake.testGroup')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.testButtons}>
            <Button
              variant="danger-soft"
              loading={testing === 'realtime'}
              disabled={testing !== null && testing !== 'realtime'}
              onClick={() => void runTest('realtime')}
            >
              {t('earthquake.realtimeTest')}
            </Button>
            <Button
              loading={testing === 'seismic-network'}
              disabled={testing !== null && testing !== 'seismic-network'}
              onClick={() => void runTest('seismic-network')}
            >
              {t('earthquake.seismicTest')}
            </Button>
          </div>
        </div>
      </section>

      <ConfirmModal
        open={confirmReset}
        title={t('earthquake.resetRegistration')}
        description={t('earthquake.resetRegistrationConfirm')}
        confirmLabel={t('earthquake.resetRegistration')}
        cancelLabel={t('common.cancel')}
        danger
        loading={resettingRegistration}
        onConfirm={() => void resetRegistration()}
        onCancel={() => setConfirmReset(false)}
      />
    </>
  )
}
