import { MAP_TILE_PROVIDERS } from '@shared/constants'
import { doesProviderRequireApiKey, getMapTileConfig, resolveMapIsDark } from '@shared/mapTiles'
import type { AppSettingsPatch, MapThemeMode, MapTileProvider } from '@shared/types'
import { Monitor, Moon, Sun } from 'lucide-react'
import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { useTheme } from '@renderer/hooks/useTheme'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { SettingLabel } from '@renderer/ui/Feedback'
import { SecretField } from '@renderer/ui/Fields'
import { SegmentedControl } from '@renderer/ui/SegmentedControl'
import { SelectField } from '@renderer/ui/SelectField'
import styles from '../SettingsPage.module.css'

interface MapSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<boolean>
}

export const MapSection = ({ onSettingsChange }: MapSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { theme } = useTheme()
  const isDark = resolveMapIsDark(settings.mapTheme, theme)
  const { t } = useTranslation()
  const mapPreviewRef = useRef<HTMLDivElement | null>(null)
  const mapPreviewInstanceRef = useRef<L.Map | null>(null)
  const mapPreviewTileRef = useRef<L.TileLayer | null>(null)
  const initialPreviewRef = useRef({
    latitude: settings.earthquakeLatitude,
    longitude: settings.earthquakeLongitude,
    provider: settings.mapTileProvider,
    apiKey: settings.mapApiKey,
    isDark,
  })

  useEffect(() => {
    const element = mapPreviewRef.current
    if (!element || mapPreviewInstanceRef.current) return
    const initial = initialPreviewRef.current
    const map = L.map(element, {
      zoomControl: true,
      attributionControl: true,
    }).setView([initial.latitude, initial.longitude], 5)
    L.circleMarker([initial.latitude, initial.longitude], {
      radius: 8,
      color: '#ffffff',
      weight: 3,
      fillColor: '#4f46e5',
      fillOpacity: 1,
    }).addTo(map)
    const initialTile = getMapTileConfig(initial.provider, initial.isDark, initial.apiKey)
    const initialLayer = L.tileLayer(initialTile.url, {
      maxZoom: 19,
      attribution: initialTile.attribution,
      className: initialTile.className ?? '',
    }).addTo(map)
    mapPreviewTileRef.current = initialLayer
    mapPreviewInstanceRef.current = map
    const timer = window.setTimeout(() => map.invalidateSize(), 0)
    let refitTimer = 0
    const observer = new ResizeObserver(() => {
      window.clearTimeout(refitTimer)
      refitTimer = window.setTimeout(() => map.invalidateSize(), 150)
    })
    observer.observe(element)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(refitTimer)
      observer.disconnect()
      map.remove()
      mapPreviewInstanceRef.current = null
      mapPreviewTileRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapPreviewInstanceRef.current
    if (!map) return
    mapPreviewTileRef.current?.removeFrom(map)
    const tileConfig = getMapTileConfig(settings.mapTileProvider, isDark, settings.mapApiKey)
    const layer = L.tileLayer(tileConfig.url, {
      maxZoom: 19,
      attribution: tileConfig.attribution,
      className: tileConfig.className ?? '',
    }).addTo(map)
    mapPreviewTileRef.current = layer
  }, [settings.mapTileProvider, settings.mapApiKey, isDark])

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.map')}</h1>
          <p>{t('settings.mapDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.mapSettings')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.mapTileProvider')}
              description={t('settings.mapTileProviderDescription')}
            />
            <div className={styles.control}>
              <SelectField<MapTileProvider>
                value={settings.mapTileProvider}
                ariaLabel={t('settings.mapTileProvider')}
                options={MAP_TILE_PROVIDERS.map((provider) => ({
                  value: provider,
                  label: t(`settings.mapTileProviders.${provider}`),
                }))}
                onChange={(mapTileProvider) => void onSettingsChange({ mapTileProvider })}
              />
            </div>
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('settings.mapTheme')}
              description={t('settings.mapThemeDescription')}
            />
            <div className={styles.control}>
              <SegmentedControl<MapThemeMode>
                value={settings.mapTheme}
                options={[
                  {
                    value: 'system',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Monitor size={13} />
                        {t('settings.mapThemeModes.system')}
                      </span>
                    ),
                  },
                  {
                    value: 'light',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Sun size={13} />
                        {t('settings.mapThemeModes.light')}
                      </span>
                    ),
                  },
                  {
                    value: 'dark',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Moon size={13} />
                        {t('settings.mapThemeModes.dark')}
                      </span>
                    ),
                  },
                ]}
                onChange={(mapTheme) => void onSettingsChange({ mapTheme })}
              />
            </div>
          </div>

          {doesProviderRequireApiKey(settings.mapTileProvider) && (
            <div className={styles.row}>
              <SettingLabel
                title={t('settings.mapApiKey')}
                description={t('settings.mapApiKeyDescription')}
              />
              <div className={styles.wideControl}>
                <SecretField
                  value={settings.mapApiKey}
                  placeholder={t('settings.mapApiKeyPlaceholder')}
                  ariaLabel={t('settings.mapApiKey')}
                  onChange={(mapApiKey) => void onSettingsChange({ mapApiKey })}
                />
              </div>
            </div>
          )}

          <div className={styles.mapPreviewRow}>
            <div ref={mapPreviewRef} className={styles.mapPreview} />
          </div>
        </div>
      </section>
    </>
  )
}
