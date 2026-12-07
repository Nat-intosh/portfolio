import { createError, getRouterParam, readBody } from 'h3'
import {
  bumpBlocksRevision,
  getBlockRow,
  getFicheDatabase,
  requireSessionRow,
} from '../../../../../utils/fiche-db'
import { assertRevision, pickBlockPayload } from '../../../../../utils/fiche-validation'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const id = getRouterParam(event, 'id') || ''
  const session = requireSessionRow(token)
  const body = await readBody<{ payload?: unknown; revision?: unknown }>(event)

  const block = getBlockRow(token, id)
  if (!block) {
    throw createError({ statusCode: 404, message: 'Bloc introuvable.' })
  }

  const payload = pickBlockPayload(block.type, body?.payload)
  assertRevision(body?.revision)

  if (body.revision !== block.revision) {
    throw createError({
      statusCode: 409,
      message: 'Ce bloc a été modifié par quelqu’un d’autre. Recharge-le.',
    })
  }

  const now = new Date().toISOString()
  const result = getFicheDatabase()
    .prepare(
      `UPDATE fiche_blocks
       SET payload = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND session_token = ? AND revision = ?`,
    )
    .run(JSON.stringify(payload), now, id, token, block.revision)

  if (result.changes === 0) {
    throw createError({
      statusCode: 409,
      message: 'Ce bloc a été modifié par quelqu’un d’autre. Recharge-le.',
    })
  }

  bumpBlocksRevision(token)

  return {
    block: {
      ...block,
      payload,
      revision: block.revision + 1,
    },
    blocksRevision: session.blocksRevision + 1,
  }
})
