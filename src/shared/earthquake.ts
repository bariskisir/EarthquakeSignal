export const EARTHQUAKE_GLOBAL_TOPIC = 'global'
export const ESTIMATED_S_WAVE_SPEED_KM_PER_SECOND = 3.5
export const STARTUP_ALERT_QUIET_PERIOD_MS = 60 * 1000
const EARTH_RADIUS_KM = 6_371
const EARTHQUAKE_NETWORK_ATTENUATION_SCALE = 162_103_724

export interface EarthquakeWaveState {
  radiusKm: number
  remainingSeconds: number
  arrived: boolean
}

export const createEarthquakeTileTopic = (latitude: number, longitude: number): string => {
  const longitudeTile = Math.floor((longitude + 180) / 10)
  const latitudeTile = Math.floor((latitude + 90) / 10)
  return `x${longitudeTile}y${latitudeTile}`
}

export const createEarthquakeTopics = (latitude: number, longitude: number): string[] => [
  EARTHQUAKE_GLOBAL_TOPIC,
  createEarthquakeTileTopic(latitude, longitude),
]

export const calculateDistanceKm = (
  firstLatitude: number,
  firstLongitude: number,
  secondLatitude: number,
  secondLongitude: number,
): number => {
  const radians = (degrees: number): number => (degrees * Math.PI) / 180
  const latitudeDelta = radians(secondLatitude - firstLatitude)
  const longitudeDelta = radians(secondLongitude - firstLongitude)
  const first = radians(firstLatitude)
  const second = radians(secondLatitude)
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(first) * Math.cos(second) * Math.sin(longitudeDelta / 2) ** 2
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
}

export const calculateDestinationCoordinates = (
  latitude: number,
  longitude: number,
  distanceKm: number,
  bearingDegrees: number,
): readonly [number, number] => {
  const radians = (degrees: number): number => (degrees * Math.PI) / 180
  const degrees = (value: number): number => (value * 180) / Math.PI
  const angularDistance = Math.max(0, distanceKm) / EARTH_RADIUS_KM
  const bearing = radians(bearingDegrees)
  const startLatitude = radians(latitude)
  const startLongitude = radians(longitude)
  const destinationLatitude = Math.asin(
    Math.sin(startLatitude) * Math.cos(angularDistance) +
      Math.cos(startLatitude) * Math.sin(angularDistance) * Math.cos(bearing),
  )
  const destinationLongitude =
    startLongitude +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(startLatitude),
      Math.cos(angularDistance) - Math.sin(startLatitude) * Math.sin(destinationLatitude),
    )
  const normalizedLongitude = ((degrees(destinationLongitude) + 540) % 360) - 180
  return [degrees(destinationLatitude), normalizedLongitude]
}

export const estimateEarthquakeNetworkIntensity = (
  magnitude: number,
  distanceKm: number,
): number => {
  const safeDistance = Math.max(0, distanceKm)
  const attenuationDistance = Math.sqrt(
    Math.sin(safeDistance / (EARTH_RADIUS_KM * 2)) ** 2 * EARTHQUAKE_NETWORK_ATTENUATION_SCALE +
      100,
  )
  const intensity = magnitude * 1.03 - Math.log10(attenuationDistance) * 2.15 + 2.31
  return Math.max(0, Math.min(12, intensity))
}

export const getIntensityLabel = (
  intensity: number,
): 'mild' | 'moderate' | 'strong' | 'very-strong' | 'severe' => {
  if (intensity < 3) return 'mild'
  if (intensity < 5) return 'moderate'
  if (intensity < 7) return 'strong'
  if (intensity < 9) return 'very-strong'
  return 'severe'
}

export const isWithinStartupAlertQuietPeriod = (
  startedAtMs: number,
  nowMs: number = Date.now(),
): boolean => nowMs - startedAtMs < STARTUP_ALERT_QUIET_PERIOD_MS

export const EARTHQUAKE_NETWORK_TIME_ZONE = 'Europe/Rome'

const wallClockPattern = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/

const getTimeZoneOffsetMs = (instant: Date, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
    .formatToParts(instant)
    .reduce<Record<string, string>>((accumulator, part) => {
      accumulator[part.type] = part.value
      return accumulator
    }, {})
  const asUtcMs = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  )
  return asUtcMs - instant.getTime()
}

export const parseWallClockInTimeZone = (value: string, timeZone: string): string | null => {
  const match = wallClockPattern.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6] ?? '0')
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second)
  let instantMs = wallAsUtcMs
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const next = wallAsUtcMs - getTimeZoneOffsetMs(new Date(instantMs), timeZone)
    if (next === instantMs) break
    instantMs = next
  }
  return new Date(instantMs).toISOString()
}

export const alignOccurredHourToReceived = (occurredAt: string, receivedAt: string): string => {
  const occurred = new Date(occurredAt)
  const received = new Date(receivedAt)
  if (Number.isNaN(occurred.getTime()) || Number.isNaN(received.getTime())) return occurredAt
  const diffMs = occurred.getTime() - received.getTime()
  if (Math.abs(diffMs) < 30 * 60_000) return occurredAt
  const hourShift = Math.round(diffMs / 3_600_000)
  if (hourShift === 0) return occurredAt
  return new Date(occurred.getTime() - hourShift * 3_600_000).toISOString()
}

export const getEarthquakeProducedAt = (
  occurredAt: string | undefined,
  alertDelaySeconds: number | undefined,
): string | undefined => {
  if (occurredAt === undefined || alertDelaySeconds === undefined) return undefined
  const occurredMs = Date.parse(occurredAt)
  if (!Number.isFinite(occurredMs)) return undefined
  return new Date(occurredMs + Math.max(0, alertDelaySeconds) * 1_000).toISOString()
}

export const getEarthquakeMarkerRadius = (magnitude: number | undefined): number => {
  if (magnitude === undefined || magnitude < 4) return 5
  if (magnitude < 5) return 8
  if (magnitude < 6) return 12
  if (magnitude < 7) return 17
  return 23
}

export const calculateEarthquakeWaveState = (
  distanceKm: number,
  elapsedSeconds: number,
  waveSpeedKmPerSecond = ESTIMATED_S_WAVE_SPEED_KM_PER_SECOND,
  alertDelaySeconds = 0,
): EarthquakeWaveState => {
  const safeDistance = Math.max(0, distanceKm)
  const safeElapsed = Math.max(0, elapsedSeconds)
  const safeSpeed =
    Number.isFinite(waveSpeedKmPerSecond) && waveSpeedKmPerSecond > 0
      ? waveSpeedKmPerSecond
      : ESTIMATED_S_WAVE_SPEED_KM_PER_SECOND
  const propagatedSeconds = safeElapsed + Math.max(0, alertDelaySeconds)
  const travelSeconds = safeDistance / safeSpeed
  const remainingSeconds = Math.max(0, Math.ceil(travelSeconds - propagatedSeconds))
  return {
    radiusKm: propagatedSeconds * safeSpeed,
    remainingSeconds,
    arrived: remainingSeconds === 0,
  }
}
