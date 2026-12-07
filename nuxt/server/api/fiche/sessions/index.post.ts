import { randomBytes } from 'node:crypto'
import { createError, getRequestIP } from 'h3'
import { EMPTY_SECTIONS, getFicheDatabase } from '../../../utils/fiche-db'

const recentCreations = new Map<string, number[]>()
const LIMIT = 10
const WINDOW_MS = 60 * 60 * 1000

function canCreate(ip: string) {
  const now = Date.now()
  const hits = (recentCreations.get(ip) ?? []).filter((time) => now - time < WINDOW_MS)
  if (hits.length >= LIMIT) {
    recentCreations.set(ip, hits)
    return false
  }
  hits.push(now)
  recentCreations.set(ip, hits)
  return true
}

export default defineEventHandler((event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  if (!canCreate(ip)) {
    throw createError({
      statusCode: 429,
      message: 'Trop de sessions créées. Réessaie dans un moment.',
    })
  }

  const token = randomBytes(24).toString('base64url')
  const now = new Date().toISOString()

  getFicheDatabase()
    .prepare(
      `INSERT INTO fiche_sessions (token, sections, sections_revision, blocks_revision, created_at, updated_at)
       VALUES (?, ?, 1, 1, ?, ?)`,
    )
    .run(token, JSON.stringify(EMPTY_SECTIONS), now, now)

  return { token }
})
