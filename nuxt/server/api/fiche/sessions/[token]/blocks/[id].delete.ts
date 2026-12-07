import { createError, getRouterParam, readBody } from 'h3'
import {
  bumpBlocksRevision,
  getBlockRow,
  getBlocks,
  getFicheDatabase,
  requireSessionRow,
} from '../../../../../utils/fiche-db'
import { assertRevision } from '../../../../../utils/fiche-validation'
import { deleteFicheFile } from '../../../../../utils/fiche-files'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const id = getRouterParam(event, 'id') || ''
  const session = requireSessionRow(token)
  const body = await readBody<{ revision?: unknown }>(event)

  const block = getBlockRow(token, id)
  if (!block) {
    throw createError({ statusCode: 404, message: 'Bloc introuvable.' })
  }

  assertRevision(body?.revision)
  if (body.revision !== block.revision) {
    throw createError({
      statusCode: 409,
      message: 'Ce bloc a été modifié par quelqu’un d’autre. Recharge-le.',
    })
  }

  const result = getFicheDatabase()
    .prepare('DELETE FROM fiche_blocks WHERE id = ? AND session_token = ? AND revision = ?')
    .run(id, token, block.revision)

  if (result.changes === 0) {
    throw createError({
      statusCode: 409,
      message: 'Ce bloc a été modifié par quelqu’un d’autre. Recharge-le.',
    })
  }

  bumpBlocksRevision(token)

  if (block.type === 'performance' && block.payload.sounds) {
    try {
      const sounds = JSON.parse(block.payload.sounds) as unknown
      if (Array.isArray(sounds)) {
        for (const sound of sounds) {
          const fileId =
            sound && typeof sound === 'object' && 'file' in sound
              ? (sound as { file?: { id?: unknown } }).file?.id
              : undefined
          if (typeof fileId === 'string') {
            deleteFicheFile(token, fileId)
          }
        }
      }
    } catch {
      // A malformed payload should never prevent the block from being deleted.
    }
  }

  return {
    ok: true,
    blocks: getBlocks(token),
    blocksRevision: session.blocksRevision + 1,
  }
})
