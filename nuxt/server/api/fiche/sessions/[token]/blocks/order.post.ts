import { createError, getRouterParam, readBody } from 'h3'
import {
  bumpBlocksRevision,
  getBlocks,
  getFicheDatabase,
  requireSessionRow,
} from '../../../../../utils/fiche-db'
import { assertRevision } from '../../../../../utils/fiche-validation'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)
  const body = await readBody<{ ids?: unknown; revision?: unknown }>(event)

  if (
    !Array.isArray(body?.ids) ||
    body.ids.some((id) => typeof id !== 'string') ||
    new Set(body.ids).size !== body.ids.length
  ) {
    throw createError({ statusCode: 400, message: 'Ordre de blocs invalide.' })
  }

  assertRevision(body?.revision)
  if (body.revision !== session.blocksRevision) {
    throw createError({
      statusCode: 409,
      message: 'L’ordre a été modifié ailleurs. Recharge la page.',
    })
  }

  const existing = getBlocks(token)
  const existingIds = new Set(existing.map((block) => block.id))
  const ids = body.ids as string[]

  if (ids.length !== existingIds.size || ids.some((id) => !existingIds.has(id))) {
    throw createError({ statusCode: 400, message: 'La liste des blocs ne correspond pas.' })
  }

  const update = getFicheDatabase().prepare(
    'UPDATE fiche_blocks SET position = ?, updated_at = ? WHERE id = ? AND session_token = ?',
  )
  const now = new Date().toISOString()

  ids.forEach((id, index) => update.run(index + 1, now, id, token))
  bumpBlocksRevision(token)

  return {
    blocks: getBlocks(token),
    blocksRevision: session.blocksRevision + 1,
  }
})
