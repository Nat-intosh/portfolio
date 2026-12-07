import { randomUUID } from 'node:crypto'
import { getRouterParam, readBody } from 'h3'
import {
  bumpBlocksRevision,
  getBlocks,
  getFicheDatabase,
  requireSessionRow,
} from '../../../../../utils/fiche-db'
import { isBlockType, pickBlockPayload } from '../../../../../utils/fiche-validation'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)
  const body = await readBody<{ type?: unknown; payload?: unknown }>(event)

  if (!isBlockType(body?.type)) {
    throw createError({ statusCode: 400, message: 'Type de bloc inconnu.' })
  }

  const payload = pickBlockPayload(body.type, body?.payload)
  const nextPosition =
    getFicheDatabase()
      .prepare('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM fiche_blocks WHERE session_token = ?')
      .get(token)?.position ?? 1

  const id = randomUUID()
  const now = new Date().toISOString()

  getFicheDatabase()
    .prepare(
      `INSERT INTO fiche_blocks (id, session_token, type, payload, position, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(id, token, body.type, JSON.stringify(payload), nextPosition, now, now)

  bumpBlocksRevision(token)

  return {
    block: {
      id,
      type: body.type,
      position: nextPosition,
      payload,
      revision: 1,
    },
    blocks: getBlocks(token),
    blocksRevision: session.blocksRevision + 1,
  }
})
