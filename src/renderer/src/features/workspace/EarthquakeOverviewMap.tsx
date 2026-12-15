import type { SessionSummary, TimeFormat } from '@shared/types'
import { calculateDistanceKm, getEarthquakeMarkerRadius } from '@shared/earthquake'
import { getMapTileConfig, resolveMapIsDark } from '@shared/mapTiles'
import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { useTheme } from '@renderer/hooks/useTheme'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { formatDate } from '@renderer/utils/formatters'
import styles from './EarthquakeEventMap.module.css'

interface EarthquakeOverviewMapProps {
  sessions: SessionSummary[]
  userLatitude: number
  userLongitude: number
  timeFormat: TimeFormat
  onSelectSession: (id: string) => Promise<void>
}

interface MarkerEntry {
  marker: L.CircleMarker
  session: SessionSummary
  signature: string
}

export const EarthquakeOverviewMap = ({
  sessions,
  userLatitude,
  userLongitude,
  timeFormat,
  onSelectSession,
}: EarthquakeOverviewMapProps): React.JSX.Element => {
  const { theme } = useTheme()
  const { mapTileProvider, mapTheme, mapApiKey } = useAppSelector((state) => state.settings)
  const fullscreenActive = useAppSelector((state) => state.fullscreenEarthquake !== null)
  const isDark = resolveMapIsDark(mapTheme, theme)
  const { t } = useTranslation()
  const mapElementRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const canvasRendererRef = useRef<L.Canvas | null>(null)
  const hoverLineRendererRef = useRef<L.Canvas | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const markersLayerRef = useRef<L.LayerGroup | null>(null)
  const hoverLayerRef = useRef<L.LayerGroup | null>(null)
  const userMarkerRef = useRef<L.CircleMarker | null>(null)
  const markerEntriesRef = useRef<Map<string, MarkerEntry>>(new Map())
  const boundsRef = useRef<L.LatLngBounds | null>(null)
  const latestPropsRef = useRef({
    userLatitude,
    userLongitude,
    timeFormat,
    isDark,
    onSelectSession,
    t,
  })
  latestPropsRef.current = {
    userLatitude,
    userLongitude,
    timeFormat,
    isDark,
    onSelectSession,
    t,
  }

  useEffect(() => {
    const element = mapElementRef.current
    if (!element) return

    const canvasRenderer = L.canvas({ padding: 0.5 })
    const map = L.map(element, {
      attributionControl: true,
      zoomControl: true,
      preferCanvas: true,
      renderer: canvasRenderer,
    })
    const markersLayer = L.layerGroup().addTo(map)
    const hoverLayer = L.layerGroup().addTo(map)
    const distanceLinePane = map.createPane('overview-distance-lines')
    distanceLinePane.style.zIndex = '390'
    distanceLinePane.style.pointerEvents = 'none'
    const hoverLineRenderer = L.canvas({ pane: 'overview-distance-lines', padding: 0.5 })

    mapRef.current = map
    canvasRendererRef.current = canvasRenderer
    hoverLineRendererRef.current = hoverLineRenderer
    markersLayerRef.current = markersLayer
    hoverLayerRef.current = hoverLayer

    const fitCurrentBounds = (): void => {
      if (boundsRef.current) {
        map.fitBounds(boundsRef.current, { padding: [55, 55], maxZoom: 10 })
      }
    }

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)
    let refitTimer = 0
    const resizeObserver = new ResizeObserver(() => {
      window.clearTimeout(refitTimer)
      refitTimer = window.setTimeout(() => {
        map.invalidateSize()
        fitCurrentBounds()
      }, 150)
    })
    resizeObserver.observe(element)

    return () => {
      window.clearTimeout(resizeTimer)
      window.clearTimeout(refitTimer)
      resizeObserver.disconnect()
      markerEntriesRef.current.clear()
      tileLayerRef.current = null
      userMarkerRef.current = null
      markersLayerRef.current = null
      hoverLayerRef.current = null
      canvasRendererRef.current = null
      hoverLineRendererRef.current = null
      boundsRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    tileLayerRef.current?.remove()
    const tileConfig = getMapTileConfig(mapTileProvider, isDark, mapApiKey)
    tileLayerRef.current = L.tileLayer(tileConfig.url, {
      maxZoom: 19,
      attribution: tileConfig.attribution,
      className: tileConfig.className ?? '',
    }).addTo(map)
  }, [isDark, mapApiKey, mapTileProvider])

  useEffect(() => {
    const map = mapRef.current
    const renderer = canvasRendererRef.current
    if (!map || !renderer) return
    const userLocation: L.LatLngTuple = [userLatitude, userLongitude]
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng(userLocation)
    } else {
      userMarkerRef.current = L.circleMarker(userLocation, {
        radius: 8,
        color: '#ffffff',
        weight: 3,
        fillColor: '#4f46e5',
        fillOpacity: 1,
        interactive: false,
        renderer,
      }).addTo(map)
    }
  }, [userLatitude, userLongitude])

  useEffect(() => {
    if (fullscreenActive) return
    const map = mapRef.current
    const markersLayer = markersLayerRef.current
    const hoverLayer = hoverLayerRef.current
    const renderer = canvasRendererRef.current
    const hoverLineRenderer = hoverLineRendererRef.current
    if (!map || !markersLayer || !hoverLayer || !renderer || !hoverLineRenderer) return

    const markerEntries = markerEntriesRef.current
    const nextIds = new Set<string>()
    const points: L.LatLngTuple[] = [[userLatitude, userLongitude]]

    for (const session of sessions) {
      if (session.latitude === undefined || session.longitude === undefined) continue
      nextIds.add(session.id)
      const location: L.LatLngTuple = [session.latitude, session.longitude]
      points.push(location)

      const signature = `${session.latitude}:${session.longitude}:${session.magnitude ?? ''}`
      const existing = markerEntries.get(session.id)
      if (existing) {
        existing.session = session
        if (existing.signature !== signature) {
          const radius = getEarthquakeMarkerRadius(session.magnitude)
          existing.marker.setLatLng(location)
          existing.marker.setRadius(radius)
          existing.marker.setStyle({ weight: radius < 8 ? 2 : radius >= 17 ? 4 : 3 })
          existing.signature = signature
        }
        continue
      }

      const radius = getEarthquakeMarkerRadius(session.magnitude)
      const entry: MarkerEntry = {
        session,
        signature,
        marker: L.circleMarker(location, {
          radius,
          color: '#ffffff',
          weight: radius < 8 ? 2 : radius >= 17 ? 4 : 3,
          fillColor: '#ff4d4f',
          fillOpacity: 1,
          renderer,
        }),
      }

      entry.marker
        .bindTooltip(
          () => {
            const current = entry.session
            const tooltip = document.createElement('span')
            tooltip.className = styles.overviewTooltipContent ?? ''
            const details = document.createElement('strong')
            const lat = current.latitude ?? location[0]
            const lon = current.longitude ?? location[1]
            const locationLabel = current.place ?? `${lat.toFixed(2)}, ${lon.toFixed(2)}`
            details.textContent = `${current.magnitude !== undefined ? `M${current.magnitude.toFixed(1)} · ` : ''}${locationLabel}`
            const timestamp = document.createElement('span')
            timestamp.textContent = formatDate(
              current.occurredAt ?? current.createdAt,
              latestPropsRef.current.timeFormat,
            )
            tooltip.append(details, timestamp)
            return tooltip
          },
          {
            direction: 'top',
            className: styles.overviewTooltip ?? '',
          },
        )
        .on('mouseover', () => {
          const current = entry.session
          if (current.latitude === undefined || current.longitude === undefined) return
          const {
            userLatitude: currentUserLat,
            userLongitude: currentUserLon,
            isDark: currentIsDark,
            t: translate,
          } = latestPropsRef.current
          const currentUserLocation: L.LatLngTuple = [currentUserLat, currentUserLon]
          const currentLocation: L.LatLngTuple = [current.latitude, current.longitude]
          hoverLayer.clearLayers()
          const distanceKm = calculateDistanceKm(
            currentUserLat,
            currentUserLon,
            currentLocation[0],
            currentLocation[1],
          )
          L.polyline([currentUserLocation, currentLocation], {
            color: currentIsDark ? '#f8fafc' : '#1f2937',
            weight: 2,
            opacity: 0.82,
            dashArray: '8 8',
            interactive: false,
            pane: 'overview-distance-lines',
            renderer: hoverLineRenderer,
          }).addTo(hoverLayer)
          const midpoint: L.LatLngTuple = [
            (currentUserLat + currentLocation[0]) / 2,
            (currentUserLon + currentLocation[1]) / 2,
          ]
          L.circleMarker(midpoint, { radius: 1, opacity: 0, fillOpacity: 0, interactive: false })
            .bindTooltip(`${distanceKm.toFixed(1)} ${translate('earthquake.kilometres')}`, {
              permanent: true,
              direction: 'center',
              className: styles.distanceTooltip ?? '',
            })
            .addTo(hoverLayer)
        })
        .on('mouseout', () => hoverLayer.clearLayers())
        .on('click', () => void latestPropsRef.current.onSelectSession(entry.session.id))
        .addTo(markersLayer)

      markerEntries.set(session.id, entry)
    }

    let removedAny = false
    for (const [id, entry] of markerEntries) {
      if (nextIds.has(id)) continue
      markersLayer.removeLayer(entry.marker)
      markerEntries.delete(id)
      removedAny = true
    }
    if (removedAny) hoverLayer.clearLayers()

    userMarkerRef.current?.bringToFront()
    const bounds = L.latLngBounds(points)
    boundsRef.current = bounds
    map.fitBounds(bounds, { padding: [55, 55], maxZoom: 10 })
  }, [fullscreenActive, sessions, userLatitude, userLongitude])

  return (
    <div className={styles.shell}>
      <div ref={mapElementRef} className={styles.map} />
      <div className={styles.legend}>
        <span>
          <i className={styles.earthquakeDot} /> {t('earthquake.earthquakeCenter')}
        </span>
      </div>
    </div>
  )
}
