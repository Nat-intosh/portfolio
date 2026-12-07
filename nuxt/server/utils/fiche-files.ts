import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { createError } from 'h3'
import { getFicheDatabase, getFicheDbPath } from './fiche-db'

export const MAX_FICHE_FILE_SIZE = 25 * 1024 * 1024

const AUDIO_EXTENSIONS = new Set([
  '.aac',
  '.aif',
  '.aiff',
  '.flac',
  '.m4a',
  '.mp3',
  '.oga',
  '.ogg',
  '.opus',
  '.wav',
  '.webm',
])

const MIME_BY_EXTENSION: Record<string, string> = {
  '.aac': 'audio/aac',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.oga': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
}

export const FILE_ID_PATTERN = /^[0-9a-f-]{36}$/

export interface FicheFileRecord {
  id: string
  sessionToken: string
  name: string
  mime: string
  size: number
  createdAt: string
}

export interface StoredFicheFile {
  id: string
  name: string
  mime: string
  size: number
}

export function getFicheUploadsDir() {
  return join(dirname(getFicheDbPath()), 'uploads')
}

export function getFicheFilePath(id: string) {
  return join(getFicheUploadsDir(), id)
}

function cleanFileName(value: string) {
  return basename(value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255)
}

export function storeFicheFile(
  token: string,
  filename: string,
  mimeType: string | undefined,
  data: Buffer,
): StoredFicheFile {
  const name = cleanFileName(filename)
  const extension = extname(name).toLowerCase()

  if (!name || !AUDIO_EXTENSIONS.has(extension)) {
    throw createError({
      statusCode: 400,
      message: 'Format de fichier non pris en charge. Utilise un fichier audio.',
    })
  }

  if (!data.length) {
    throw createError({ statusCode: 400, message: 'Le fichier est vide.' })
  }

  if (data.length > MAX_FICHE_FILE_SIZE) {
    throw createError({
      statusCode: 413,
      message: 'Le fichier dépasse la limite de 25 Mo.',
    })
  }

  const mime =
    mimeType?.startsWith('audio/') ? mimeType : MIME_BY_EXTENSION[extension] || 'application/octet-stream'
  const id = randomUUID()
  const now = new Date().toISOString()
  const directory = getFicheUploadsDir()
  const filePath = getFicheFilePath(id)

  mkdirSync(directory, { recursive: true })
  writeFileSync(filePath, data, { flag: 'wx' })

  try {
    getFicheDatabase()
      .prepare(
        `INSERT INTO fiche_files (id, session_token, original_name, mime_type, size, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, token, name, mime, data.length, now)
  } catch (error) {
    if (existsSync(filePath)) unlinkSync(filePath)
    throw error
  }

  return { id, name, mime, size: data.length }
}

export function getFicheFileRow(token: string, id: string): FicheFileRecord | null {
  if (!FILE_ID_PATTERN.test(id)) return null

  const row = getFicheDatabase()
    .prepare(
      `SELECT id, session_token, original_name, mime_type, size, created_at
       FROM fiche_files WHERE id = ? AND session_token = ?`,
    )
    .get(id, token) as
    | {
        id: string
        session_token: string
        original_name: string
        mime_type: string
        size: number
        created_at: string
      }
    | undefined

  if (!row) return null

  return {
    id: row.id,
    sessionToken: row.session_token,
    name: row.original_name,
    mime: row.mime_type,
    size: row.size,
    createdAt: row.created_at,
  }
}

export function getFicheFileStat(token: string, id: string) {
  const file = getFicheFileRow(token, id)
  if (!file) return null

  const filePath = getFicheFilePath(id)
  if (!existsSync(filePath)) return null

  return { file, filePath, stats: statSync(filePath) }
}

export function deleteFicheFile(token: string, id: string) {
  const file = getFicheFileRow(token, id)
  if (!file) return false

  getFicheDatabase()
    .prepare('DELETE FROM fiche_files WHERE id = ? AND session_token = ?')
    .run(id, token)

  const filePath = getFicheFilePath(id)
  if (existsSync(filePath)) unlinkSync(filePath)

  return true
}
