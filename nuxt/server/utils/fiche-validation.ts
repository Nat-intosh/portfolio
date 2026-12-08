import { createError } from 'h3'
import { BLOCK_TYPES, SECTION_NAMES } from './fiche-db'
import type { FicheBlock } from './fiche-db'

const SECTION_FIELDS: Record<(typeof SECTION_NAMES)[number], string[]> = {
  general: ['collective', 'event', 'venue', 'access', 'date'],
  schedule: ['install', 'soundcheck', 'doors', 'start', 'end'],
  details: ['notes'],
}

const BLOCK_FIELDS: Record<(typeof BLOCK_TYPES)[number], string[]> = {
  performance: ['artist', 'sounds', 'details', 'triggerWarning', 'lightCues'],
  hosting: ['notes'],
  pause: ['minutes'],
}

const BLOCK_FIELD_LIMITS: Record<string, number> = {
  sounds: 50000,
}

function clean(value: unknown, max = 2000): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value).slice(0, max)
  }
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

export function pickSection(
  section: unknown,
  data: unknown,
): { name: (typeof SECTION_NAMES)[number]; values: Record<string, string> } {
  if (typeof section !== 'string' || !SECTION_NAMES.includes(section as never)) {
    throw createError({ statusCode: 400, message: 'Section inconnue.' })
  }
  const name = section as (typeof SECTION_NAMES)[number]
  const raw = data && typeof data === 'object' && !Array.isArray(data) ? data : {}

  const values: Record<string, string> = {}
  for (const field of SECTION_FIELDS[name]) {
    values[field] = clean((raw as Record<string, unknown>)[field])
  }
  return { name, values }
}

export function pickBlockPayload(type: unknown, data: unknown): Record<string, string> {
  if (typeof type !== 'string' || !BLOCK_TYPES.includes(type as never)) {
    throw createError({ statusCode: 400, message: 'Type de bloc inconnu.' })
  }
  const kind = type as (typeof BLOCK_TYPES)[number]
  const raw = data && typeof data === 'object' && !Array.isArray(data) ? data : {}

  const values: Record<string, string> = {}
  for (const field of BLOCK_FIELDS[kind]) {
    values[field] = clean((raw as Record<string, unknown>)[field], BLOCK_FIELD_LIMITS[field] ?? 4000)
  }
  return values
}

export function assertRevision(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw createError({ statusCode: 400, message: 'Révision invalide.' })
  }
}

export function isBlockType(value: unknown): value is FicheBlock['type'] {
  return typeof value === 'string' && BLOCK_TYPES.includes(value as never)
}
