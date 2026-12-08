import { getRouterParam } from 'h3'
import { getBlocks, requireSessionRow } from '../../../../utils/fiche-db'

export default defineEventHandler((event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)

  return {
    token: session.token,
    sections: session.sections,
    sectionsRevision: session.sectionsRevision,
    blocks: getBlocks(session.token),
    blocksRevision: session.blocksRevision,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  }
})
