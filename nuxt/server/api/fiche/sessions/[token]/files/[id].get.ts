import { createReadStream } from 'node:fs'
import {
  createError,
  getHeader,
  getRouterParam,
  sendStream,
  setResponseHeader,
  setResponseStatus,
} from 'h3'
import { requireSessionRow } from '../../../../../utils/fiche-db'
import { getFicheFileStat } from '../../../../../utils/fiche-files'

function contentDisposition(name: string) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const id = getRouterParam(event, 'id') || ''
  requireSessionRow(token)

  const result = getFicheFileStat(token, id)
  if (!result) {
    throw createError({ statusCode: 404, message: 'Fichier introuvable.' })
  }

  const { file, filePath, stats } = result
  const size = stats.size

  setResponseHeader(event, 'content-type', file.mime)
  setResponseHeader(event, 'content-disposition', contentDisposition(file.name))
  setResponseHeader(event, 'accept-ranges', 'bytes')
  setResponseHeader(event, 'cache-control', 'private, max-age=3600')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')

  const range = getHeader(event, 'range')
  if (!range) {
    setResponseHeader(event, 'content-length', size)
    return sendStream(event, createReadStream(filePath))
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match) {
    setResponseHeader(event, 'content-range', `bytes */${size}`)
    setResponseStatus(event, 416)
    return ''
  }

  const rawStart = match[1]
  const rawEnd = match[2]
  let start: number
  let end: number

  if (!rawStart) {
    const suffixLength = Number(rawEnd)
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      setResponseHeader(event, 'content-range', `bytes */${size}`)
      setResponseStatus(event, 416)
      return ''
    }
    start = Math.max(0, size - suffixLength)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd ? Number(rawEnd) : size - 1
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= size
  ) {
    setResponseHeader(event, 'content-range', `bytes */${size}`)
    setResponseStatus(event, 416)
    return ''
  }

  end = Math.min(end, size - 1)
  setResponseStatus(event, 206)
  setResponseHeader(event, 'content-range', `bytes ${start}-${end}/${size}`)
  setResponseHeader(event, 'content-length', end - start + 1)

  return sendStream(event, createReadStream(filePath, { start, end }))
})
