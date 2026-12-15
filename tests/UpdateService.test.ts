import { describe, expect, it, vi } from 'vitest'
import type { UpdateStateEvent } from '../src/shared/types'
import {
  type UpdateClient,
  type UpdateLogger,
  type UpdateRuntime,
  UpdateService,
} from '../src/main/updates/UpdateService'

const release = {
  version: '1.9.1',
  name: 'Earthquake Signal 1.9.1',
  pageUrl: 'https://github.com/bariskisir/EarthquakeSignal/releases/tag/v1.9.1',
  assets: [
    {
      name: 'earthquake-signal-1.9.1-windows-x64-setup.exe',
      downloadUrl:
        'https://github.com/bariskisir/EarthquakeSignal/releases/download/v1.9.1/earthquake-signal-1.9.1-windows-x64-setup.exe',
      size: 1,
    },
  ],
}

const createHarness = (autoUpdate: boolean, unattendedUpdates: boolean, isPackaged = true) => {
  const launchInstaller = vi.fn(async (): Promise<void> => undefined)
  const quit = vi.fn()
  const events: UpdateStateEvent[] = []
  const client: UpdateClient = {
    getLatestRelease: vi.fn(async () => release),
    downloadInstaller: vi.fn(async (_asset, _directory, onProgress) => {
      onProgress(50)
      return { filePath: 'C:\\Temp\\earthquake-signal-update.exe', sha256: 'abc123' }
    }),
  }
  const runtime: UpdateRuntime = {
    isPackaged,
    version: '1.9.0',
    architecture: 'x64',
    platform: 'win32',
    temporaryDirectory: 'C:\\Temp\\Earthquake Signal\\Updates',
    quit,
    launchInstaller,
  }
  const logger: UpdateLogger = {
    error: vi.fn(),
    info: vi.fn(),
  }
  const updater = new UpdateService(logger, client, runtime)
  updater.initialize((event) => events.push(event))
  updater.applySettings({ autoUpdate, unattendedUpdates })
  return { client, events, launchInstaller, quit, updater }
}

describe('UpdateService unattended updates', () => {
  it('silently launches a downloaded installer and exits when enabled', async () => {
    const harness = createHarness(true, true)

    await harness.updater.checkForUpdates()

    expect(harness.launchInstaller).toHaveBeenCalledWith('C:\\Temp\\earthquake-signal-update.exe')
    expect(harness.quit).toHaveBeenCalledOnce()
    expect(harness.events.at(-1)).toMatchObject({ state: 'downloaded', percent: 100 })
  })

  it.each([
    { autoUpdate: false, unattendedUpdates: true },
    { autoUpdate: true, unattendedUpdates: false },
  ])(
    'keeps the downloaded update attended with $autoUpdate/$unattendedUpdates',
    async ({ autoUpdate, unattendedUpdates }) => {
      const harness = createHarness(autoUpdate, unattendedUpdates)

      await harness.updater.checkForUpdates()

      expect(harness.launchInstaller).not.toHaveBeenCalled()
      expect(harness.quit).not.toHaveBeenCalled()
      expect(harness.events.at(-1)).toMatchObject({ state: 'downloaded', percent: 100 })
    },
  )

  it('offers the download page without downloading in development builds', async () => {
    const harness = createHarness(true, true, false)

    await harness.updater.checkForUpdates()

    expect(harness.client.downloadInstaller).not.toHaveBeenCalled()
    expect(harness.events.at(-1)).toMatchObject({ state: 'available', version: '1.9.1' })
  })
})
