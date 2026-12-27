import type { AppSettings, AppSettingsPatch } from '@shared/types'

type PersistSettings = (patch: AppSettingsPatch) => Promise<AppSettings>

export const applySettingsPatch = (current: AppSettings, patch: AppSettingsPatch): AppSettings => {
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) next[key] = value
  }
  return next as unknown as AppSettings
}

export class SettingsPersistenceQueue {
  private tail: Promise<void> = Promise.resolve()

  public enqueue(patch: AppSettingsPatch, persist: PersistSettings): Promise<AppSettings> {
    const operation = this.tail.then(() => persist(patch))
    this.tail = operation.then(
      () => undefined,
      () => undefined,
    )
    return operation
  }
}
