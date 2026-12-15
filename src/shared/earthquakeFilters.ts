import type { EarthquakeFilter, SessionSummary } from './types'

export const filterSessionsByMagnitude = (
  sessions: SessionSummary[],
  filter: EarthquakeFilter,
): SessionSummary[] => {
  if (filter === 'all') return sessions
  const threshold = Number(filter)
  return sessions.filter(
    (session) => session.magnitude !== undefined && session.magnitude >= threshold,
  )
}
