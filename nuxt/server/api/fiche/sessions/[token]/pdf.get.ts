import { getRouterParam, setResponseHeader } from 'h3'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { getBlocks, requireSessionRow } from '../../../../utils/fiche-db'
import {
  FICHE_SCHEDULE_FIELDS,
  ficheShareUrl,
  ficheTechnicianUrl,
  formatFicheDate,
  formatScheduleValue,
  parseFicheSounds,
  pdfSafeText,
} from '../../../../utils/fiche-export'

const MARGIN = 44
const ACCENT = '#6A4CF6'
const INK = '#19191C'
const MUTED = '#65656D'

function addPageIfNeeded(doc: PDFKit.PDFDocument, height: number) {
  if (doc.y + height > doc.page.height - 58) {
    doc.addPage()
  }
}

function sectionTitle(doc: PDFKit.PDFDocument, title: string) {
  addPageIfNeeded(doc, 52)
  doc.moveDown(0.9)
  doc.font('Helvetica-Bold').fontSize(12).fillColor(ACCENT).text(title.toUpperCase(), {
    characterSpacing: 0.8,
  })
  doc.moveDown(0.35)
  doc.fillColor(INK).font('Helvetica').fontSize(10)
}

function line(doc: PDFKit.PDFDocument, label: string, value: string) {
  addPageIfNeeded(doc, 26)
  const y = doc.y
  const width = doc.page.width - MARGIN * 2
  doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text(pdfSafeText(label), MARGIN, y, {
    width: 150,
  })
  doc.font('Helvetica').fontSize(10).fillColor(INK).text(pdfSafeText(value || '—'), MARGIN + 160, y, {
    width: width - 160,
  })
  doc.y = Math.max(doc.y, y + 13)
  doc.moveDown(0.25)
}

function paragraph(doc: PDFKit.PDFDocument, value: string) {
  if (!value) return
  addPageIfNeeded(doc, 38)
  doc.font('Helvetica').fontSize(10).fillColor(INK).text(pdfSafeText(value), {
    width: doc.page.width - MARGIN * 2,
    lineGap: 2,
  })
  doc.moveDown(0.55)
}

function blockHeading(doc: PDFKit.PDFDocument, title: string, subtitle?: string) {
  addPageIfNeeded(doc, 42)
  doc.moveDown(0.4)
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(pdfSafeText(title))
  if (subtitle) {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(pdfSafeText(subtitle))
  }
  doc.moveDown(0.35)
}

function createPdfBuffer(doc: PDFKit.PDFDocument) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
}

function safeFilename(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)
  const blocks = getBlocks(token)
  const shareUrl = ficheShareUrl(event, token)
  const technicianUrl = ficheTechnicianUrl(event, token)
  const qrBuffer = await QRCode.toBuffer(shareUrl, {
    type: 'png',
    width: 320,
    margin: 1,
    color: { dark: '#19191C', light: '#FFFFFF' },
  })

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
    info: {
      Title: 'Fiche technique',
      Author: 'Fiche technique - Nell Vandaele',
      Subject: session.sections.general.event || session.sections.general.collective || '',
    },
  })
  const bufferPromise = createPdfBuffer(doc)
  const contentWidth = doc.page.width - MARGIN * 2
  const title =
    session.sections.general.event ||
    session.sections.general.collective ||
    'Fiche technique'

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(24).text('Fiche technique', {
    width: contentWidth - 118,
  })
  doc.moveDown(0.25).fontSize(15).fillColor(INK).text(pdfSafeText(title), {
    width: contentWidth - 118,
  })
  const date = session.sections.general.date
  if (date) {
    doc.moveDown(0.25).font('Helvetica').fontSize(10).fillColor(MUTED).text(formatFicheDate(date), {
      width: contentWidth - 118,
    })
  }

  const qrX = doc.page.width - MARGIN - 96
  doc.image(qrBuffer, qrX, MARGIN, { width: 96 })
  doc.font('Helvetica').fontSize(7).fillColor(MUTED).text('Partager la fiche', qrX, MARGIN + 100, {
    width: 96,
    align: 'center',
  })

  doc.y = Math.max(doc.y, MARGIN + 128)
  doc.x = MARGIN

  sectionTitle(doc, 'Informations générales')
  line(doc, 'Collectif', session.sections.general.collective || '')
  line(doc, 'Évènement', session.sections.general.event || '')
  line(doc, 'Lieu', session.sections.general.venue || '')
  line(doc, 'Date', formatFicheDate(session.sections.general.date || ''))
  line(doc, 'Accès', session.sections.general.access || '')

  sectionTitle(doc, 'Horaires')
  for (const field of FICHE_SCHEDULE_FIELDS) {
    line(doc, field.label, formatScheduleValue(session.sections.schedule[field.key] || ''))
  }

  sectionTitle(doc, 'Déroulé')
  let performanceIndex = 0
  for (const block of blocks) {
    if (block.type === 'pause') {
      blockHeading(doc, 'Pause', block.payload.minutes ? `${block.payload.minutes} minutes` : '')
      continue
    }

    if (block.type === 'hosting') {
      blockHeading(doc, 'Hosting')
      paragraph(doc, block.payload.notes || '')
      continue
    }

    performanceIndex += 1
    blockHeading(doc, `${performanceIndex}. ${block.payload.artist || 'Performance'}`)
    const sounds = parseFicheSounds(block.payload)
    if (!sounds.length) {
      paragraph(doc, 'Aucun son renseigné.')
    } else {
      for (const sound of sounds) {
        if (sound.kind === 'voice') {
          paragraph(doc, 'Voix')
        } else if (sound.kind === 'instrument') {
          paragraph(doc, `Instrument : ${sound.text || 'non précisé'}`)
        } else {
          paragraph(doc, `Fichier : ${sound.file?.name || sound.text || 'non précisé'}`)
          if (sound.launch) {
            paragraph(doc, `Lancement : ${sound.launch}`)
          }
          for (const cue of sound.cues) {
            paragraph(doc, `Cue lumière${cue.time ? ` ${cue.time}` : ''} : ${cue.label || '—'}`)
          }
        }
      }
    }
    if (block.payload.lightCues) {
      line(doc, 'Cues lumière', block.payload.lightCues)
    }
    if (block.payload.details) {
      line(doc, 'Détails', block.payload.details)
    }
    if (block.payload.triggerWarning) {
      line(doc, 'Trigger warning', block.payload.triggerWarning)
    }
  }

  if (session.sections.details.notes) {
    sectionTitle(doc, 'Détails')
    paragraph(doc, session.sections.details.notes)
  }

  addPageIfNeeded(doc, 68)
  doc.moveDown(0.8)
  doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text('Liens utiles')
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`Fiche : ${shareUrl}`)
  doc.text(`Espace technicien : ${technicianUrl}`)
  doc.moveDown(0.4)
  doc.fillColor('#8A8A92').fontSize(7).text(
    'Ce document est généré automatiquement. Les informations peuvent évoluer : le lien et le QR code restent la source à jour.',
  )

  doc.end()
  const pdf = await bufferPromise
  const filename = `fiche-technique-${safeFilename(title) || token.slice(0, 8)}.pdf`

  setResponseHeader(event, 'content-type', 'application/pdf')
  setResponseHeader(
    event,
    'content-disposition',
    `attachment; filename="${filename}"`,
  )
  setResponseHeader(event, 'content-length', String(pdf.length))
  setResponseHeader(event, 'cache-control', 'no-store')
  return pdf
})
