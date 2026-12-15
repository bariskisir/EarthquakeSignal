import { getMapTileConfig, resolveMapIsDark } from '@shared/mapTiles'
import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { useTheme } from '@renderer/hooks/useTheme'
import { useAppSelector } from '@renderer/state/useAppStore'
import styles from '../SettingsPage.module.css'

interface EarthquakeLocationMapProps {
  latitude: number
  longitude: number
  onChange: (latitude: number, longitude: number) => void
}

export const EarthquakeLocationMap = ({
  latitude,
  longitude,
  onChange,
}: EarthquakeLocationMapProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { theme } = useTheme()
  const isDark = resolveMapIsDark(settings.mapTheme, theme)
  const mapElementRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.Layer | null>(null)
  const markerRef = useRef<L.CircleMarker | null>(null)
  const onChangeRef = useRef(onChange)
  const initialLocationRef = useRef<[number, number]>([latitude, longitude])

  onChangeRef.current = onChange

  useEffect(() => {
    const element = mapElementRef.current
    if (!element || mapRef.current) return
    const initialLocation = initialLocationRef.current
    const map = L.map(element, { zoomControl: true, attributionControl: false }).setView(
      initialLocation,
      6,
    )
    const marker = L.circleMarker(initialLocation, {
      radius: 8,
      color: '#ffffff',
      weight: 3,
      fillColor: '#4f46e5',
      fillOpacity: 1,
    }).addTo(map)
    map.on('click', (event: L.LeafletMouseEvent) => {
      onChangeRef.current(Number(event.latlng.lat.toFixed(4)), Number(event.latlng.lng.toFixed(4)))
    })
    mapRef.current = map
    markerRef.current = marker
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)
    return () => {
      window.clearTimeout(resizeTimer)
      map.remove()
      mapRef.current = null
      tileLayerRef.current = null
      markerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    tileLayerRef.current?.removeFrom(map)
    const tileConfig = getMapTileConfig(settings.mapTileProvider, isDark, settings.mapApiKey)
    const tileLayer = L.tileLayer(tileConfig.url, {
      maxZoom: 19,
      attribution: tileConfig.attribution,
      className: tileConfig.className ?? '',
    }).addTo(map)
    tileLayer.bringToBack()
    tileLayerRef.current = tileLayer
  }, [isDark, settings.mapApiKey, settings.mapTileProvider])

  useEffect(() => {
    markerRef.current?.setLatLng([latitude, longitude])
  }, [latitude, longitude])

  return <div ref={mapElementRef} className={styles.earthquakeMap} />
}
