import { createError, getRouterParam, readBody } from 'h3'
import { getFicheDatabase, requireSessionRow } from '../../../../utils/fiche-db'
import { assertRevision, pickSection } from '../../../../utils/fiche-validation'

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)
  const body = await readBody<{ section?: unknown; data?: unknown; revision?: unknown }>(event)

  const { name, values } = pickSection(body?.section, body?.data)
  assertRevision(body?.revision)

  if (body.revision !== session.sectionsRevision) {
    throw createError({
      statusCode: 409,
      message: 'Cette section a été modifiée ailleurs. Recharge la page.',
    })
  }

  const sections = {
    ...session.sections,
    [name]: values,
  }
  const now = new Date().toISOString()

  const result = getFicheDatabase()
    .prepare(
      `UPDATE fiche_sessions
       SET sections = ?, sections_revision = sections_revision + 1, updated_at = ?
       WHERE token = ? AND sections_revision = ?`,
    )
    .run(JSON.stringify(sections), now, token, session.sectionsRevision)

  if (result.changes === 0) {
    throw createError({
      statusCode: 409,
      message: 'Cette section a été modifiée ailleurs. Recharge la page.',
    })
  }

  return {
    sections,
    sectionsRevision: session.sectionsRevision + 1,
  }
})
