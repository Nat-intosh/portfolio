import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createError } from 'h3'
import { useRuntimeConfig } from '#imports'

export interface FicheSections {
  general: Record<string, string>
  schedule: Record<string, string>
  details: Record<string, string>
}

export interface FicheBlock {
  id: string
  type: 'performance' | 'hosting' | 'pause'
  position: number
  payload: Record<string, string>
  revision: number
}

export interface FicheSessionRecord {
  token: string
  sections: FicheSections
  sectionsRevision: number
  blocksRevision: number
  createdAt: string
  updatedAt: string
}

export const SECTION_NAMES = ['general', 'schedule', 'details'] as const
export const BLOCK_TYPES = ['performance', 'hosting', 'pause'] as const

export const EMPTY_SECTIONS: FicheSections = {
  general: {},
  schedule: {},
  details: {},
}

let database: DatabaseSync | null = null

export function getFicheDbPath() {
  const config = useRuntimeConfig() as { ficheDbPath?: string }
  return resolve(config.ficheDbPath || './data/fiche-tech.db')
}

export function getFicheDatabase() {
  if (database) return database

  const filePath = getFicheDbPath()
  mkdirSync(dirname(filePath), { recursive: true })

  database = new DatabaseSync(filePath)
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS fiche_sessions (
      token TEXT PRIMARY KEY,
      sections TEXT NOT NULL,
      sections_revision INTEGER NOT NULL DEFAULT 1,
      blocks_revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fiche_blocks (
      id TEXT PRIMARY KEY,
      session_token TEXT NOT NULL REFERENCES fiche_sessions(token) ON DELETE CASCADE,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      position INTEGER NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS fiche_blocks_session_position
      ON fiche_blocks(session_token, position);

    CREATE TABLE IF NOT EXISTS fiche_files (
      id TEXT PRIMARY KEY,
      session_token TEXT NOT NULL REFERENCES fiche_sessions(token) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS fiche_files_session
      ON fiche_files(session_token);
  `)

  return database
}

export function assertToken(token: string) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) {
    throw createError({ statusCode: 400, message: 'Lien de session invalide.' })
  }
}

function parseSections(value: string): FicheSections {
  try {
    const parsed = JSON.parse(value) as Partial<FicheSections>
    return {
      general: parsed.general ?? {},
      schedule: parsed.schedule ?? {},
      details: parsed.details ?? {},
    }
  } catch {
    return { ...EMPTY_SECTIONS }
  }
}

function parsePayload(value: string): Record<string, string> {
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function getSessionRow(token: string): FicheSessionRecord | null {
  const row = getFicheDatabase()
    .prepare(
      `SELECT token, sections, sections_revision, blocks_revision, created_at, updated_at
       FROM fiche_sessions WHERE token = ?`,
    )
    .get(token) as
    | {
        token: string
        sections: string
        sections_revision: number
        blocks_revision: number
        created_at: string
        updated_at: string
      }
    | undefined

  if (!row) return null

  return {
    token: row.token,
    sections: parseSections(row.sections),
    sectionsRevision: row.sections_revision,
    blocksRevision: row.blocks_revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function requireSessionRow(token: string): FicheSessionRecord {
  assertToken(token)
  const session = getSessionRow(token)
  if (!session) {
    throw createError({ statusCode: 404, message: 'Session introuvable.' })
  }
  return session
}

export function getBlocks(token: string): FicheBlock[] {
  const rows = getFicheDatabase()
    .prepare(
      `SELECT id, type, payload, position, revision
       FROM fiche_blocks WHERE session_token = ? ORDER BY position ASC`,
    )
    .all(token) as Array<{
    id: string
    type: string
    payload: string
    position: number
    revision: number
  }>

  return rows.map((row) => ({
    id: row.id,
    type: row.type as FicheBlock['type'],
    position: row.position,
    payload: parsePayload(row.payload),
    revision: row.revision,
  }))
}

export function getBlockRow(token: string, id: string) {
  const row = getFicheDatabase()
    .prepare(
      `SELECT id, type, payload, position, revision
       FROM fiche_blocks WHERE session_token = ? AND id = ?`,
    )
    .get(token, id) as
    | { id: string; type: string; payload: string; position: number; revision: number }
    | undefined

  if (!row) return null
  return {
    id: row.id,
    type: row.type as FicheBlock['type'],
    position: row.position,
    payload: parsePayload(row.payload),
    revision: row.revision,
  }
}

export function bumpBlocksRevision(token: string) {
  getFicheDatabase()
    .prepare(
      `UPDATE fiche_sessions
       SET blocks_revision = blocks_revision + 1, updated_at = ?
       WHERE token = ?`,
    )
    .run(new Date().toISOString(), token)
}
