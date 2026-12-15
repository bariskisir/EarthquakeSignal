import type { EarthquakeSignalApi } from '@shared/IpcChannel'

declare global {
  interface Window {
    app: EarthquakeSignalApi
  }
}
