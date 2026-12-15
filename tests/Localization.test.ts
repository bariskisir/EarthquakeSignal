import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveInitialLocale, translate } from '../src/renderer/src/i18n'
import { APP_LOCALES } from '../src/shared/constants'
import type { AppLocale } from '../src/shared/types'

import de from '../src/renderer/src/i18n/locales/de'
import en from '../src/renderer/src/i18n/locales/en'
import es from '../src/renderer/src/i18n/locales/es'
import fr from '../src/renderer/src/i18n/locales/fr'
import ja from '../src/renderer/src/i18n/locales/ja'
import ko from '../src/renderer/src/i18n/locales/ko'
import pt from '../src/renderer/src/i18n/locales/pt'
import ru from '../src/renderer/src/i18n/locales/ru'
import tr from '../src/renderer/src/i18n/locales/tr'
import zh from '../src/renderer/src/i18n/locales/zh'

type Resource = Record<string, unknown>

const locales: Record<AppLocale, Resource> = {
  en: en as unknown as Resource,
  tr: tr as unknown as Resource,
  de: de as unknown as Resource,
  fr: fr as unknown as Resource,
  pt: pt as unknown as Resource,
  zh: zh as unknown as Resource,
  es: es as unknown as Resource,
  ru: ru as unknown as Resource,
  ja: ja as unknown as Resource,
  ko: ko as unknown as Resource,
}

const collectKeys = (value: unknown, prefix = ''): string[] => {
  if (typeof value !== 'object' || value === null) return [prefix]
  return Object.entries(value as Resource).flatMap(([key, child]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key
    return typeof child === 'object' && child !== null && !Array.isArray(child)
      ? collectKeys(child, fullKey)
      : [fullKey]
  })
}

const readLeaf = (resource: Resource, key: string): unknown =>
  key.split('.').reduce<unknown>((value, part) => {
    if (typeof value !== 'object' || value === null) return undefined
    return (value as Resource)[part]
  }, resource)

const collectSourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return collectSourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })

const interpolationVariables = (value: string): string[] =>
  [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1] ?? '').sort()

describe('resolveInitialLocale', () => {
  it.each(APP_LOCALES)('resolves %s from a regional language tag', (locale) => {
    expect(resolveInitialLocale(`${locale}-${locale.toUpperCase()}`)).toBe(locale)
  })

  it('falls back to English for unsupported or empty languages', () => {
    expect(resolveInitialLocale('jp-JP')).toBe('en')
    expect(resolveInitialLocale('')).toBe('en')
  })
})

describe('translate', () => {
  it('resolves typed keys and interpolates parameters', () => {
    expect(translate('en', 'settings.updateAvailable', { version: '1.9.0' })).toBe(
      'Version 1.9.0 is available.',
    )
  })

  it('falls back to English when a localized leaf is missing', () => {
    expect(translate('tr', 'common.loading')).toBe('Yükleniyor...')
    expect(translate('tr', 'missing.key' as never)).toBe('missing.key')
  })
})

describe('locale key consistency', () => {
  const englishKeys = collectKeys(locales.en).sort()

  it('defines all ten locales', () => {
    expect(Object.keys(locales)).toHaveLength(10)
  })

  it.each(APP_LOCALES)('%s has the same keys as English', (locale) => {
    expect(collectKeys(locales[locale]).sort()).toEqual(englishKeys)
  })

  it('keeps every locale value non-empty and interpolated consistently', () => {
    for (const locale of APP_LOCALES) {
      for (const key of englishKeys) {
        const value = readLeaf(locales[locale], key)
        expect(typeof value, `${locale}:${key}`).toBe('string')
        expect((value as string).length, `${locale}:${key}`).toBeGreaterThan(0)
        expect(interpolationVariables(value as string), `${locale}:${key} interpolation`).toEqual(
          interpolationVariables(readLeaf(locales.en, key) as string),
        )
      }
    }
  })

  it('defines every literal translation key used by renderer source files', () => {
    const translationCall = /\bt\(\s*['"]([^'"]+)['"]/g

    for (const file of collectSourceFiles(join(process.cwd(), 'src', 'renderer', 'src'))) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(translationCall)) {
        const key = match[1] ?? ''
        expect(
          readLeaf(locales.en, key),
          `Missing translation key "${key}" in ${file}`,
        ).toBeDefined()
      }
    }
  })
})
