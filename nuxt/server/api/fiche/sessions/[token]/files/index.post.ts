import { createError, getHeader, getRouterParam, readMultipartFormData } from 'h3'
import { requireSessionRow } from '../../../../../utils/fiche-db'
import { MAX_FICHE_FILE_SIZE, storeFicheFile } from '../../../../../utils/fiche-files'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  requireSessionRow(token)

  const contentLength = Number(getHeader(event, 'content-length') || 0)
  if (contentLength > MAX_FICHE_FILE_SIZE + 1024 * 1024) {
    throw createError({
      statusCode: 413,
      message: 'Le fichier dépasse la limite de 25 Mo.',
    })
  }

  const parts = await readMultipartFormData(event)
  const part = parts?.find((item) => item.name === 'file' && item.filename)

  if (!part?.filename || !part.data?.length) {
    throw createError({ statusCode: 400, message: 'Aucun fichier reçu.' })
  }

  const file = storeFicheFile(token, part.filename, part.type, part.data)

  return {
    file: {
      ...file,
      url: `/api/fiche/sessions/${encodeURIComponent(token)}/files/${file.id}`,
    },
  }
})
