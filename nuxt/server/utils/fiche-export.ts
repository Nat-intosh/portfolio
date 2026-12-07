import type { H3Event } from 'h3'
import { getHeader } from 'h3'
import type { FicheBlock, FicheSections } from './fiche-db'
import { getFicheFileStat } from './fiche-files'

export interface FicheExportSound {
  kind: 'instrument' | 'voice' | 'file'
  text: string
  launch: string
  file: { id: string; name: string } | null
  cues: Array<{ time: string; label: string }>
}

export function ficheShareUrl(event: H3Event, token: string) {
  return `${requestOrigin(event)}/outils/fiche-tech-builder/s/${token}`
}

export function ficheTechnicianUrl(event: H3Event, token: string) {
  return `${ficheShareUrl(event, token)}?mode=technicien`
}

export function requestOrigin(event: H3Event) {
  const forwardedProto = getHeader(event, 'x-forwarded-proto')?.split(',')[0]?.trim()
  const forwardedHost = getHeader(event, 'x-forwarded-host')?.split(',')[0]?.trim()
  const host = forwardedHost || getHeader(event, 'host') || 'localhost:3000'
  const proto = forwardedProto || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

export function pdfSafeText(value: string) {
  return value
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/\u00a0/g, ' ')
}

export function formatFicheDate(value: string) {
  if (!value) return ''
  const [year, month, day] = value.split('-')
  if (!year || !month || !day) return value
  return `${day}/${month}/${year}`
}

export function formatScheduleValue(value: string) {
  if (!value) return ''
  if (!value.includes('T')) return value
  const [date, time] = value.split('T')
  return [formatFicheDate(date), time].filter(Boolean).join(' · ')
}

export function parseFicheSounds(payload: Record<string, string>): FicheExportSound[] {
  if (payload.sounds) {
    try {
      const parsed = JSON.parse(payload.sounds) as unknown
      if (Array.isArray(parsed)) {
        return parsed
          .map((value): FicheExportSound | null => {
            if (!value || typeof value !== 'object') return null
            const item = value as {
              kind?: unknown
              text?: unknown
              launch?: unknown
              file?: { id?: unknown; name?: unknown } | null
              cues?: unknown
            }
            const kind =
              item.kind === 'voice' || item.kind === 'file' ? item.kind : 'instrument'
            const file =
              item.file && typeof item.file.id === 'string' && typeof item.file.name === 'string'
                ? { id: item.file.id, name: item.file.name }
                : null
            const cues = Array.isArray(item.cues)
              ? item.cues.flatMap((cue) => {
                  if (!cue || typeof cue !== 'object') return []
                  const value = cue as { time?: unknown; label?: unknown }
                  return [
                    {
                      time: typeof value.time === 'string' ? value.time : '',
                      label: typeof value.label === 'string' ? value.label : '',
                    },
                  ]
                })
              : []
            return {
              kind,
              text: typeof item.text === 'string' ? item.text : '',
              launch: typeof item.launch === 'string' ? item.launch : '',
              file,
              cues,
            }
          })
          .filter((item): item is FicheExportSound => Boolean(item))
      }
    } catch {
      // Fall through to legacy soundType below.
    }
  }

  if (!payload.soundType) return []
  return [
    {
      kind: payload.soundType === 'voix' ? 'voice' : payload.soundType === 'fichier' ? 'file' : 'instrument',
      text: payload.soundType === 'autre' ? 'Autre' : '',
      launch: '',
      file: null,
      cues: [],
    },
  ]
}

export function collectFicheAudioFiles(token: string, blocks: FicheBlock[]) {
  const files: Array<{
    path: string
    name: string
    performanceIndex: number
    artist: string
    cues: Array<{ time: string; label: string }>
  }> = []
  let performanceIndex = 0

  for (const block of blocks) {
    if (block.type !== 'performance') continue
    performanceIndex += 1
    const artist = block.payload.artist || `Performance ${performanceIndex}`

    for (const sound of parseFicheSounds(block.payload)) {
      if (!sound.file) continue
      const stat = getFicheFileStat(token, sound.file.id)
      if (!stat) continue
      files.push({
        path: stat.filePath,
        name: sound.file.name,
        performanceIndex,
        artist,
        cues: sound.cues,
      })
    }
  }

  return files
}

export const FICHE_SCHEDULE_FIELDS: Array<{
  key: keyof FicheSections['schedule']
  label: string
}> = [
  { key: 'install', label: 'Installation du matériel' },
  { key: 'soundcheck', label: 'Balances' },
  { key: 'doors', label: 'Ouverture des portes' },
  { key: 'start', label: 'Début de l’évènement' },
  { key: 'end', label: 'Fermeture du lieu' },
]
