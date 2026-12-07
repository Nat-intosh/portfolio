import { createError, getRouterParam } from 'h3'
import { requireSessionRow } from '../../../../../utils/fiche-db'
import { deleteFicheFile } from '../../../../../utils/fiche-files'

export default defineEventHandler((event) => {
  const token = getRouterParam(event, 'token') || ''
  const id = getRouterParam(event, 'id') || ''
  requireSessionRow(token)

  if (!deleteFicheFile(token, id)) {
    throw createError({ statusCode: 404, message: 'Fichier introuvable.' })
  }

  return { ok: true }
})
