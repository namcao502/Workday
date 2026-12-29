import type { WorkmateConfig } from '@workmate/core'
import { en } from './i18n/en.js'
import type { MessageKey, MessageParams, Messages } from './i18n/messages.js'
import { vi } from './i18n/vi.js'

export type Language = WorkmateConfig['language']

let currentLanguage: Language = 'en'

// Called while rendering the app root, so every component below already reads the new language.
export function setLanguage(language: Language): void {
  currentLanguage = language
}

export function getLanguage(): Language {
  return currentLanguage
}

const CATALOGS: Readonly<Record<Language, Messages>> = { en, vi }
const PLACEHOLDER = /\{(\w+)\}/g

// The text of "area.key" in the current language (i18n/en.ts, i18n/vi.ts), its {name} placeholders filled.
export function t(key: MessageKey, params?: MessageParams): string {
  const [area = '', name = ''] = key.split('.')
  const texts = CATALOGS[currentLanguage] as Readonly<
    Record<string, Readonly<Record<string, string>>>
  >
  const text = texts[area]?.[name] ?? key
  if (params === undefined) {
    return text
  }
  return text.replace(PLACEHOLDER, (match, param: string) =>
    Object.hasOwn(params, param) ? String(params[param]) : match,
  )
}

const formatters = new Map<string, Intl.DateTimeFormat>()

// Making a DateTimeFormat costs far more than using it, and a chat or a board draws dozens of times at once.
export function dateFormatter(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  const known = formatters.get(key)
  if (known !== undefined) {
    return known
  }
  const made = new Intl.DateTimeFormat(locale, options)
  formatters.set(key, made)
  return made
}

// "YYYY-MM-DD" as a short date with no time and no zone shift, e.g. "Nov 20".
export function formatDateOnly(date: string, language: Language): string {
  return dateFormatter(language === 'vi' ? 'vi-VN' : 'en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`))
}

// "9:05 AM" in the configured zone.
export function formatClock(date: Date, language: Language, timeZone: string): string {
  return dateFormatter(language === 'vi' ? 'vi-VN' : 'en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

// 12-hour clock with AM/PM in both languages, in the configured zone, not the browser's.
export function formatShortDate(date: Date, language: Language, timeZone: string): string {
  return dateFormatter(language === 'vi' ? 'vi-VN' : 'en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}
