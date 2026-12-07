import { createReadStream } from 'node:fs'
import { extname } from 'node:path'
import { ZipArchive } from 'archiver'
import { createError, getRouterParam, sendStream, setResponseHeader } from 'h3'
import { getBlocks, requireSessionRow } from '../../../../utils/fiche-db'
import { collectFicheAudioFiles, formatFicheDate } from '../../../../utils/fiche-export'

function safeArchiveName(value: string) {
  const extension = extname(value)
  const base = value
    .slice(0, extension ? -extension.length : undefined)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^-+|-+$/g, '')
    .trim()
    .slice(0, 120)
  return `${base || 'son'}${extension.toLowerCase()}`
}

export default defineEventHandler((event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)
  const files = collectFicheAudioFiles(token, getBlocks(token))

  if (!files.length) {
    throw createError({ statusCode: 404, message: 'Aucun fichier audio à télécharger.' })
  }

  const archive = new ZipArchive({ zlib: { level: 0 } })
  archive.on('warning', (error) => {
    if (error.code !== 'ENOENT') console.warn('[fiche sounds zip]', error)
  })
  archive.on('error', (error) => {
    console.error('[fiche sounds zip]', error)
  })

  const usedNames = new Map<string, number>()
  for (const file of files) {
    const base = safeArchiveName(file.name)
    const key = `${file.performanceIndex}/${base.toLowerCase()}`
    const count = (usedNames.get(key) || 0) + 1
    usedNames.set(key, count)
    const extension = extname(base)
    const stem = extension ? base.slice(0, -extension.length) : base
    const suffix = count > 1 ? ` (${count})` : ''
    const name = `${String(file.performanceIndex).padStart(2, '0')} - ${stem}${suffix}${extension}`

    archive.append(createReadStream(file.path), { name })
  }

  const date = formatFicheDate(session.sections.general.date || '').replace(/\//g, '-')
  const filename = `sons-fiche-technique${date ? `-${date}` : ''}.zip`

  setResponseHeader(event, 'content-type', 'application/zip')
  setResponseHeader(event, 'content-disposition', `attachment; filename="${filename}"`)
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')

  const response = sendStream(event, archive)
  void archive.finalize().catch((error) => {
    console.error('[fiche sounds zip]', error)
  })
  return response
})
