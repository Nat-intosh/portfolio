import { getRouterParam, setResponseHeader } from 'h3'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import { getBlocks, requireSessionRow } from '../../../../utils/fiche-db'
import type { FicheBlock } from '../../../../utils/fiche-db'
import type { FicheExportSound } from '../../../../utils/fiche-export'
import {
  FICHE_SCHEDULE_FIELDS,
  ficheShareUrl,
  formatFicheDate,
  formatScheduleValue,
  parseFicheSounds,
  pdfSafeText,
} from '../../../../utils/fiche-export'

// ---------------------------------------------------------------------------
// Mise en page (A4 ≈ 595 × 842 pt, valeurs relevées sur la maquette)
// ---------------------------------------------------------------------------

const PAGE_MARGIN = 24
const HEADER_PAD = 32
const HEADER_HEIGHT = 133
const NEXT_PAGE_TOP = 36
const BOTTOM_OFFSET = 46

const QR_SIZE = 74
const QR_TOP = 18
const CAPTION_WIDTH = 124

const TEXT_SIZE = 9.5
const TEXT_LINE_GAP = 2
const LABEL_OFFSET = 15
const ITEM_GAP = 21
const LINE_STEP_GAP = 4

const SECTION_SIZE = 16
const SECTION_ADVANCE = 38
const SECTION_SPACE = 26
const FIRST_SECTION_SPACE = 29

const COLUMN_GAP = 12
const GRID_GAP = 25

const CARD_PAD_X = 13
const CARD_PAD_Y = 12
const CARD_RADIUS = 10
const CARD_GAP = 12
const TITLE_SIZE = 13
const TITLE_GAP = 11
const ROW_GAP = 13

const COLORS = {
  ink: '#111111',
  muted: '#55555C',
  card: '#EBEBEB',
  cardLine: '#BDBDBD',
}

// Clés des champs de contact dans `session.sections.details`.
// ⚠️ À adapter si tes champs portent un autre nom dans la base.
const CONTACT_KEYS = {
  technician: 'technicianContact',
  collective: 'collectiveContact',
} as const

const FILES_NOTE = 'À télécharger sur le QR code ou sur le lien de cette fiche.'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface FicheFonts {
  body: string
  display: string
  displayBold: string
  displayBlack: string
}

interface PdfContext {
  doc: PDFKit.PDFDocument
  fonts: FicheFonts
  contentWidth: number
}

interface HeaderData {
  title: string
  collective: string
  date: string
  venue: string
}

interface LabeledItem {
  label: string
  value: string
}

type ItemTone = 'labelStrong' | 'valueStrong'

interface CardColumn {
  label: string
  lines: string[]
}

interface CardRow {
  height: number
  draw: (x: number, y: number) => void
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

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

// La maquette affiche la date au format jj/mm/aaaa.
function formatNumericDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (match) return `${match[3]}/${match[2]}/${match[1]}`
  return formatFicheDate(value)
}

function readDetail(details: object, key: string) {
  const value = (details as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : ''
}

async function readFontAsset(name: string) {
  const storage = useStorage('assets:fiche-fonts')
  const value = await storage.getItemRaw<Buffer>(name)
  if (!value) return null
  return Buffer.isBuffer(value) ? value : Buffer.from(value as Uint8Array)
}

async function registerFonts(doc: PDFKit.PDFDocument): Promise<FicheFonts> {
  const [porpora, mattone, mattoneBold, mattoneBlack] = await Promise.all([
    readFontAsset('Porpora-Regular.ttf'),
    readFontAsset('Mattone-Regular.woff2'),
    readFontAsset('Mattone-Bold.woff2'),
    readFontAsset('Mattone-Black.woff2'),
  ])

  const fonts: FicheFonts = {
    body: 'Helvetica',
    display: 'Helvetica-Bold',
    displayBold: 'Helvetica-Bold',
    displayBlack: 'Helvetica-Bold',
  }

  if (porpora) {
    doc.registerFont('Porpora', porpora)
    fonts.body = 'Porpora'
  }
  if (mattone) {
    doc.registerFont('Mattone', mattone)
    fonts.display = 'Mattone'
  }
  if (mattoneBold) {
    doc.registerFont('Mattone-Bold', mattoneBold)
    fonts.displayBold = 'Mattone-Bold'
  }
  if (mattoneBlack) {
    doc.registerFont('Mattone-Black', mattoneBlack)
    fonts.displayBlack = 'Mattone-Black'
  }

  return fonts
}

function measure(
  ctx: PdfContext,
  text: string,
  font: string,
  size: number,
  width: number,
  lineGap = TEXT_LINE_GAP,
) {
  ctx.doc.font(font).fontSize(size)
  return ctx.doc.heightOfString(text, { width, lineGap })
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

function contentBottom(ctx: PdfContext) {
  return ctx.doc.page.height - BOTTOM_OFFSET
}

function newPage(ctx: PdfContext) {
  ctx.doc.addPage()
  ctx.doc.y = NEXT_PAGE_TOP
  ctx.doc.x = PAGE_MARGIN
}

function ensureSpace(ctx: PdfContext, height: number) {
  if (ctx.doc.y + height > contentBottom(ctx)) newPage(ctx)
}

// Démarre un bloc : saute de page s'il ne tient pas, sinon ajoute l'espacement.
function startBlock(ctx: PdfContext, spaceBefore: number, needed: number) {
  if (ctx.doc.y + spaceBefore + needed > contentBottom(ctx)) {
    newPage(ctx)
  } else {
    ctx.doc.y += spaceBefore
  }
}

// ---------------------------------------------------------------------------
// En-tête (page 1)
// ---------------------------------------------------------------------------

function fitTitleSize(ctx: PdfContext, title: string, width: number) {
  const { doc, fonts } = ctx
  for (const size of [26, 22, 18]) {
    doc.font(fonts.displayBlack).fontSize(size)
    if (doc.widthOfString(title) <= width) return size
  }
  return 15
}

function drawHeader(ctx: PdfContext, data: HeaderData, qrBuffer: Buffer, shareUrl: string) {
  const { doc, fonts } = ctx
  const pageWidth = doc.page.width
  const textWidth = pageWidth - HEADER_PAD * 2 - CAPTION_WIDTH - 20
  const title = pdfSafeText(data.title)

  doc
    .font(fonts.displayBold)
    .fontSize(16)
    .fillColor(COLORS.ink)
    .text('Fiche technique', HEADER_PAD, 28, { width: textWidth, lineBreak: false })

  const titleSize = fitTitleSize(ctx, title, textWidth)
  doc
    .font(fonts.displayBlack)
    .fontSize(titleSize)
    .fillColor(COLORS.ink)
    .text(title, HEADER_PAD, 53, { width: textWidth, lineGap: 2 })

  const meta = [data.collective, data.date, data.venue].filter(Boolean).map(pdfSafeText)
  if (meta.length) {
    const metaY = Math.min(doc.y + 6, HEADER_HEIGHT - 22)
    doc
      .font(fonts.body)
      .fontSize(9)
      .fillColor(COLORS.ink)
      .text(meta.join(' • '), HEADER_PAD, metaY, { width: textWidth, lineGap: 1 })
  }

  // QR code + légende, alignés à droite
  const captionX = pageWidth - HEADER_PAD - CAPTION_WIDTH
  const qrX = captionX + (CAPTION_WIDTH - QR_SIZE) / 2
  doc.image(qrBuffer, qrX, QR_TOP, { width: QR_SIZE })
  doc.link(qrX, QR_TOP, QR_SIZE, QR_SIZE, shareUrl)

  doc
    .font(fonts.displayBold)
    .fontSize(5.5)
    .fillColor(COLORS.ink)
    .text(pdfSafeText('télécharger / consulter / modifier'), captionX, 100, {
      width: CAPTION_WIDTH,
      align: 'center',
      lineBreak: false,
    })
  doc
    .font(fonts.body)
    .fontSize(6)
    .fillColor(COLORS.ink)
    .text(pdfSafeText('La version en ligne est toujours à jour'), captionX, 111, {
      width: CAPTION_WIDTH,
      align: 'center',
      lineBreak: false,
    })

  // Filet pleine largeur sous l'en-tête
  doc
    .moveTo(0, HEADER_HEIGHT)
    .lineTo(pageWidth, HEADER_HEIGHT)
    .lineWidth(1)
    .strokeColor(COLORS.ink)
    .stroke()

  doc.y = HEADER_HEIGHT
  doc.x = PAGE_MARGIN
}

// ---------------------------------------------------------------------------
// Titres de section
// ---------------------------------------------------------------------------

function sectionTitle(ctx: PdfContext, title: string, spaceBefore: number, minContent = 60) {
  const { doc, fonts, contentWidth } = ctx
  startBlock(ctx, spaceBefore, SECTION_ADVANCE + minContent)
  const y = doc.y

  doc
    .font(fonts.display)
    .fontSize(SECTION_SIZE)
    .fillColor(COLORS.ink)
    .text(pdfSafeText(title), PAGE_MARGIN, y, { width: contentWidth, lineBreak: false })

  doc.y = y + SECTION_ADVANCE
  doc.x = PAGE_MARGIN
}

// ---------------------------------------------------------------------------
// Couples libellé / valeur
// ---------------------------------------------------------------------------

function measureItem(ctx: PdfContext, item: LabeledItem, width: number) {
  const value = pdfSafeText(item.value || '—')
  return LABEL_OFFSET + measure(ctx, value, ctx.fonts.body, TEXT_SIZE, width)
}

function drawItem(
  ctx: PdfContext,
  item: LabeledItem,
  x: number,
  y: number,
  width: number,
  tone: ItemTone,
) {
  const { doc, fonts } = ctx
  const hasValue = Boolean(item.value)
  const labelColor = tone === 'labelStrong' ? COLORS.ink : COLORS.muted
  const valueColor = !hasValue || tone === 'labelStrong' ? COLORS.muted : COLORS.ink

  doc
    .font(fonts.body)
    .fontSize(TEXT_SIZE)
    .fillColor(labelColor)
    .text(pdfSafeText(item.label), x, y, { width, lineBreak: false })

  doc
    .font(fonts.body)
    .fontSize(TEXT_SIZE)
    .fillColor(valueColor)
    .text(pdfSafeText(item.value || '—'), x, y + LABEL_OFFSET, {
      width,
      lineGap: TEXT_LINE_GAP,
    })

  return measureItem(ctx, item, width)
}

function itemsRow(ctx: PdfContext, items: LabeledItem[], tone: ItemTone) {
  const { doc, contentWidth } = ctx
  const colWidth = (contentWidth - GRID_GAP * (items.length - 1)) / items.length
  const height = Math.max(...items.map((item) => measureItem(ctx, item, colWidth)))
  ensureSpace(ctx, height)

  const y = doc.y
  items.forEach((item, index) => {
    drawItem(ctx, item, PAGE_MARGIN + index * (colWidth + GRID_GAP), y, colWidth, tone)
  })

  doc.y = y + height
  doc.x = PAGE_MARGIN
}

function fullWidthItem(ctx: PdfContext, item: LabeledItem, tone: ItemTone) {
  const { doc, contentWidth } = ctx
  const height = measureItem(ctx, item, contentWidth)
  ensureSpace(ctx, height)
  const y = doc.y
  drawItem(ctx, item, PAGE_MARGIN, y, contentWidth, tone)
  doc.y = y + height
  doc.x = PAGE_MARGIN
}

// ---------------------------------------------------------------------------
// « Informations générales » : 4 colonnes + informations d'accès
// ---------------------------------------------------------------------------

function generalSection(
  ctx: PdfContext,
  general: { collective?: string; event?: string; venue?: string; access?: string },
  date: string,
) {
  sectionTitle(ctx, 'Informations générales', FIRST_SECTION_SPACE, 90)

  itemsRow(
    ctx,
    [
      { label: 'Collectif', value: general.collective || '' },
      { label: 'Soirée', value: general.event || '' },
      { label: 'Lieu', value: general.venue || '' },
      { label: 'Date', value: date },
    ],
    'labelStrong',
  )

  ctx.doc.y += ITEM_GAP
  fullWidthItem(ctx, { label: "Informations d'accès", value: general.access || '' }, 'valueStrong')
}

// ---------------------------------------------------------------------------
// « Horaires » | « Détails » : deux colonnes côte à côte
// ---------------------------------------------------------------------------

interface ColumnSection {
  title: string
  items: LabeledItem[]
}

function measureSection(ctx: PdfContext, section: ColumnSection, width: number) {
  const heights = section.items.map((item) => measureItem(ctx, item, width))
  return (
    SECTION_ADVANCE +
    heights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, heights.length - 1) * ITEM_GAP
  )
}

function drawSectionColumn(
  ctx: PdfContext,
  section: ColumnSection,
  x: number,
  y: number,
  width: number,
) {
  const { doc, fonts } = ctx
  doc
    .font(fonts.display)
    .fontSize(SECTION_SIZE)
    .fillColor(COLORS.ink)
    .text(pdfSafeText(section.title), x, y, { width, lineBreak: false })

  let cursor = y + SECTION_ADVANCE
  section.items.forEach((item, index) => {
    if (index) cursor += ITEM_GAP
    cursor += drawItem(ctx, item, x, cursor, width, 'valueStrong')
  })
}

// Repli si les deux colonnes sont trop hautes pour une page : on empile.
function flowSection(ctx: PdfContext, section: ColumnSection) {
  const { doc } = ctx
  sectionTitle(ctx, section.title, SECTION_SPACE, 40)
  section.items.forEach((item, index) => {
    if (index) doc.y += ITEM_GAP
    fullWidthItem(ctx, item, 'valueStrong')
  })
}

function twoColumnSections(ctx: PdfContext, left: ColumnSection, right: ColumnSection) {
  const { doc, contentWidth } = ctx
  const colWidth = (contentWidth - COLUMN_GAP) / 2
  const total = Math.max(measureSection(ctx, left, colWidth), measureSection(ctx, right, colWidth))
  const pageCapacity = doc.page.height - NEXT_PAGE_TOP - BOTTOM_OFFSET

  if (total > pageCapacity) {
    flowSection(ctx, left)
    flowSection(ctx, right)
    return
  }

  startBlock(ctx, SECTION_SPACE, total)
  const y = doc.y
  drawSectionColumn(ctx, left, PAGE_MARGIN, y, colWidth)
  drawSectionColumn(ctx, right, PAGE_MARGIN + colWidth + COLUMN_GAP, y, colWidth)

  doc.y = y + total
  doc.x = PAGE_MARGIN
}

// ---------------------------------------------------------------------------
// Cartes du line-up
// ---------------------------------------------------------------------------

function measureColumn(ctx: PdfContext, column: CardColumn, width: number) {
  const heights = column.lines.map((line) =>
    measure(ctx, pdfSafeText(line), ctx.fonts.body, TEXT_SIZE, width),
  )
  return (
    LABEL_OFFSET +
    heights.reduce((sum, height) => sum + height, 0) +
    Math.max(0, heights.length - 1) * LINE_STEP_GAP
  )
}

function drawColumn(ctx: PdfContext, column: CardColumn, x: number, y: number, width: number) {
  const { doc, fonts } = ctx
  doc
    .font(fonts.body)
    .fontSize(TEXT_SIZE)
    .fillColor(COLORS.ink)
    .text(pdfSafeText(column.label), x, y, { width, lineBreak: false })

  let cursor = y + LABEL_OFFSET
  for (const line of column.lines) {
    const text = pdfSafeText(line)
    const height = measure(ctx, text, fonts.body, TEXT_SIZE, width)
    doc
      .font(fonts.body)
      .fontSize(TEXT_SIZE)
      .fillColor(COLORS.muted)
      .text(text, x, cursor, { width, lineGap: TEXT_LINE_GAP })
    cursor += height + LINE_STEP_GAP
  }
}

function columnsRow(
  ctx: PdfContext,
  left: CardColumn | null,
  right: CardColumn | null,
  innerWidth: number,
  full = false,
): CardRow {
  const colWidth = full ? innerWidth : (innerWidth - COLUMN_GAP) / 2
  const height = Math.max(
    left ? measureColumn(ctx, left, colWidth) : 0,
    right ? measureColumn(ctx, right, colWidth) : 0,
  )

  return {
    height,
    draw: (x, y) => {
      if (left) drawColumn(ctx, left, x, y, colWidth)
      if (right) drawColumn(ctx, right, x + colWidth + COLUMN_GAP, y, colWidth)
    },
  }
}

// Ligne de carte = titre (« 1. Artiste ») + éventuel contenu qui le suit
function titleRow(ctx: PdfContext, title: string, innerWidth: number, body?: CardRow): CardRow {
  const text = pdfSafeText(title)
  const titleHeight = measure(ctx, text, ctx.fonts.body, TITLE_SIZE, innerWidth, 1)

  return {
    height: titleHeight + (body ? TITLE_GAP + body.height : 0),
    draw: (x, y) => {
      ctx.doc
        .font(ctx.fonts.body)
        .fontSize(TITLE_SIZE)
        .fillColor(COLORS.ink)
        .text(text, x, y, { width: innerWidth, lineGap: 1 })
      body?.draw(x, y + titleHeight + TITLE_GAP)
    },
  }
}

// Dessine une carte grise ; si elle dépasse la page, elle est coupée entre deux lignes.
function drawCard(ctx: PdfContext, rows: CardRow[], outlined = false) {
  const { doc, contentWidth } = ctx
  const remaining = [...rows]

  while (remaining.length) {
    const available = contentBottom(ctx) - doc.y - CARD_PAD_Y * 2
    let count = 0
    let used = 0

    for (const row of remaining) {
      const next = used + (count ? ROW_GAP : 0) + row.height
      if (next > available) break
      used = next
      count += 1
    }

    if (count === 0) {
      if (doc.y > NEXT_PAGE_TOP + 1) {
        newPage(ctx)
        continue
      }
      // Ligne plus haute qu'une page : on la dessine quand même.
      count = 1
      used = remaining[0]!.height
    }

    const chunk = remaining.splice(0, count)
    const height = used + CARD_PAD_Y * 2
    const y = doc.y

    doc.save()
    doc.roundedRect(PAGE_MARGIN, y, contentWidth, height, CARD_RADIUS)
    if (outlined) {
      doc.lineWidth(0.75).strokeColor(COLORS.cardLine).stroke()
    } else {
      doc.fillColor(COLORS.card).fill()
    }
    doc.restore()

    let cursor = y + CARD_PAD_Y
    chunk.forEach((row, index) => {
      if (index) cursor += ROW_GAP
      row.draw(PAGE_MARGIN + CARD_PAD_X, cursor)
      cursor += row.height
    })

    doc.y = y + height
  }

  doc.y += CARD_GAP
  doc.x = PAGE_MARGIN
}

function soundLines(sound: FicheExportSound) {
  const lines: string[] = []

  if (sound.kind === 'voice') {
    lines.push(sound.text ? `Voix : ${sound.text}` : 'Voix')
  } else if (sound.kind === 'instrument') {
    lines.push(`Instrument : ${sound.text || 'Non précisé'}`)
  } else {
    lines.push(`Fichier : ${sound.file?.name || sound.text || 'Fichier audio'}`)
  }

  if (sound.launch) lines.push(`Lancement : ${sound.launch}`)
  return lines
}

function lightLines(sounds: FicheExportSound[], lightCues: string) {
  const lines: string[] = []

  for (const sound of sounds) {
    for (const cue of sound.cues) {
      lines.push(`Cue lumière${cue.time ? ` ${cue.time}` : ''} : ${cue.label || '—'}`)
    }
  }
  if (lightCues) lines.push(lightCues)
  return lines
}

function lineupBlock(ctx: PdfContext, block: FicheBlock, performanceIndex: number) {
  const innerWidth = ctx.contentWidth - CARD_PAD_X * 2

  if (block.type === 'pause') {
    const minutes = block.payload.minutes || ''
    drawCard(ctx, [titleRow(ctx, minutes ? `Pause : ${minutes} minutes` : 'Pause', innerWidth)], true)
    return
  }

  if (block.type === 'hosting') {
    const notes = columnsRow(
      ctx,
      { label: 'Notes', lines: [block.payload.notes || 'Aucune note.'] },
      null,
      innerWidth,
      true,
    )
    drawCard(ctx, [titleRow(ctx, 'Hosting', innerWidth, notes)])
    return
  }

  const sounds = parseFicheSounds(block.payload)
  const sonLines = sounds.flatMap(soundLines)
  const lumiereLines = lightLines(sounds, block.payload.lightCues || '')

  const main = columnsRow(
    ctx,
    { label: 'Son', lines: sonLines.length ? sonLines : ['Aucun son renseigné.'] },
    lumiereLines.length ? { label: 'Lumière', lines: lumiereLines } : null,
    innerWidth,
  )

  const rows: CardRow[] = [
    titleRow(ctx, `${performanceIndex}. ${block.payload.artist || 'Performance'}`, innerWidth, main),
  ]

  const details = block.payload.details || ''
  const triggerWarning = block.payload.triggerWarning || ''
  if (details || triggerWarning) {
    rows.push(
      columnsRow(
        ctx,
        details ? { label: 'Détails', lines: [details] } : null,
        triggerWarning ? { label: 'TW', lines: [triggerWarning] } : null,
        innerWidth,
      ),
    )
  }

  drawCard(ctx, rows)
}

// ---------------------------------------------------------------------------
// Pied de page (sur toutes les pages)
// ---------------------------------------------------------------------------

function drawFooters(doc: PDFKit.PDFDocument, fonts: FicheFonts, title: string) {
  const range = doc.bufferedPageRange()
  const width = doc.page.width - PAGE_MARGIN * 2
  const safeTitle = pdfSafeText(title)

  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index)

    // Le pied de page est dans la marge basse : on la neutralise pour éviter un saut de page auto.
    const previousBottom = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    const baseY = doc.page.height - 30

    doc
      .font(fonts.displayBold)
      .fontSize(5.6)
      .fillColor(COLORS.ink)
      .text('Fiche tech Builder', PAGE_MARGIN, baseY, { lineBreak: false })
    doc
      .font(fonts.body)
      .fontSize(5)
      .fillColor(COLORS.muted)
      .text(pdfSafeText('Fièrement développé par Nell Vandaele'), PAGE_MARGIN, baseY + 8, {
        lineBreak: false,
      })

    doc
      .font(fonts.body)
      .fontSize(7)
      .fillColor(COLORS.ink)
      .text(safeTitle, (doc.page.width - 300) / 2, baseY + 4, {
        width: 300,
        height: 9,
        align: 'center',
        ellipsis: true,
      })

    doc
      .font(fonts.displayBold)
      .fontSize(7.5)
      .fillColor(COLORS.ink)
      .text(`${index + 1}/${range.count}`, PAGE_MARGIN, baseY + 3, {
        width,
        align: 'right',
        lineBreak: false,
      })

    doc.page.margins.bottom = previousBottom
  }
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') || ''
  const session = requireSessionRow(token)
  const blocks = getBlocks(token)
  const shareUrl = ficheShareUrl(event, token)
  const qrBuffer = await QRCode.toBuffer(shareUrl, {
    type: 'png',
    width: 320,
    margin: 0,
    color: { dark: COLORS.ink, light: '#FFFFFF' },
  })

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: PAGE_MARGIN, right: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN },
    bufferPages: true,
    info: {
      Title: 'Fiche technique',
      Author: 'Fiche technique - Nell Vandaele',
      Subject: session.sections.general.event || session.sections.general.collective || '',
    },
  })
  const bufferPromise = createPdfBuffer(doc)
  const fonts = await registerFonts(doc)
  const ctx: PdfContext = {
    doc,
    fonts,
    contentWidth: doc.page.width - PAGE_MARGIN * 2,
  }

  const general = session.sections.general
  const details = session.sections.details
  const title = general.event || general.collective || 'Fiche technique'
  const date = formatNumericDate(general.date || '')

  // En-tête
  drawHeader(
    ctx,
    { title, collective: general.collective || '', date, venue: general.venue || '' },
    qrBuffer,
    shareUrl,
  )

  // Informations générales
  generalSection(ctx, general, date)

  // Horaires | Détails
  const detailItems: LabeledItem[] = [
    {
      label: 'Contact technique',
      value: readDetail(details, CONTACT_KEYS.technician),
    },
    {
      label: 'Contact du collectif',
      value: readDetail(details, CONTACT_KEYS.collective),
    },
  ]
  if (details.notes) detailItems.push({ label: 'Autres détails', value: details.notes })
  detailItems.push({ label: 'Fichiers sons et documents technique', value: FILES_NOTE })

  twoColumnSections(
    ctx,
    {
      title: 'Horaires',
      items: FICHE_SCHEDULE_FIELDS.map((field) => ({
        label: field.label,
        value: formatScheduleValue(session.sections.schedule[field.key] || ''),
      })),
    },
    { title: 'Détails', items: detailItems },
  )

  // Line-up
  sectionTitle(ctx, 'Line-up', SECTION_SPACE, 90)
  if (!blocks.length) {
    ctx.doc
      .font(fonts.body)
      .fontSize(TEXT_SIZE)
      .fillColor(COLORS.muted)
      .text('Aucun élément dans le line-up.', PAGE_MARGIN, ctx.doc.y, { width: ctx.contentWidth })
  } else {
    let performanceIndex = 0
    for (const block of blocks) {
      if (block.type === 'performance') performanceIndex += 1
      lineupBlock(ctx, block, performanceIndex)
    }
  }

  drawFooters(doc, fonts, title)

  doc.end()
  const pdf = await bufferPromise
  const filename = `fiche-technique-${safeFilename(title) || token.slice(0, 8)}.pdf`

  setResponseHeader(event, 'content-type', 'application/pdf')
  setResponseHeader(event, 'content-disposition', `attachment; filename="${filename}"`)
  setResponseHeader(event, 'content-length', String(pdf.length))
  setResponseHeader(event, 'cache-control', 'no-store')
  return pdf
})