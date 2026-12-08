<script setup lang="ts">
import {
  dismissFicheOnboarding,
  hasDismissedFicheOnboarding,
  isFicheConflict,
  isFicheCreator,
} from '~/composables/useFicheSession'
import type {
  FicheBlock,
  FicheBlockType,
  FicheCue,
  FicheFile,
  FicheSectionName,
  FicheSections,
  FicheSoundItem,
  FicheSoundKind,
} from '~/composables/useFicheSession'

definePageMeta({ navbar: false, footer: false })

useSeoMeta({
  title: 'Fiche technique — Nell Vandaele',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const router = useRouter()
const token = String(route.params.token || '')

const {
  session,
  loading,
  error,
  lastError,
  dirtySections,
  editingBlockId,
  load,
  saveSection,
  addBlock,
  updateBlock,
  deleteBlock,
  reorderBlocks,
  uploadFile,
  deleteFile,
} = useFicheSession(token)

type FicheView = 'overview' | 'modifier' | 'technicien'

const viewMode = computed<FicheView>(() => {
  const mode = String(route.query.mode || '')
  return mode === 'modifier' || mode === 'technicien' ? mode : 'overview'
})

const step = ref(1)
const shareLink = ref('')
const isCreator = ref(false)
const onboardingDismissed = ref(true)
const toastMessage = ref('')
let toastTimer: ReturnType<typeof setTimeout> | null = null

const pdfUrl = computed(() => `/api/fiche/sessions/${encodeURIComponent(token)}/pdf`)
const soundsZipUrl = computed(() => `/api/fiche/sessions/${encodeURIComponent(token)}/sounds`)

function setViewMode(mode: FicheView) {
  const query = mode === 'overview' ? {} : { mode }
  void router.push({ query })
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

function dismissOnboarding() {
  dismissFicheOnboarding(token)
  onboardingDismissed.value = true
  goToStep(1)
}

const forms = reactive<FicheSections>({
  general: {},
  schedule: {},
  details: {},
})

const steps = [
  { number: 1, label: 'infos' },
  { number: 2, label: 'horaires' },
  { number: 3, label: 'perfs' },
  { number: 4, label: 'détails' },
] as const

const inputBase =
  'w-full rounded-md border border-white/20 bg-[#0E0E10] px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/40 focus:border-[#C47CF7] [color-scheme:dark]'
const inputClass = `mt-1 ${inputBase}`
const labelClass = 'block text-sm font-medium text-white'
const secondaryButton =
  'w-full rounded border border-white/20 px-4 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed font-mattone disabled:opacity-35'
const primaryButton =
  'w-full rounded bg-[#C47CF7] font-mattone px-4 py-2 text-sm font-medium text-[#0E0E10] transition hover:bg-[#F59BD3] disabled:cursor-wait disabled:opacity-60'
const subtleButton =
  'inline-flex items-center gap-1.5 rounded border border-white/15 px-3 py-1.5 text-xs text-white/70 transition hover:border-[#C47CF7]/60 hover:text-white'

interface SectionSaveState {
  timer: ReturnType<typeof setTimeout> | null
  inFlight: boolean
  pending: boolean
}

const saveStates = new Map<FicheSectionName, SectionSaveState>()
const formsInitialized = ref(false)
const scheduleUsesDates = ref(false)

const scheduleFieldDefs = [
  { key: 'install', label: 'Installation du matériel à partir de' },
  { key: 'soundcheck', label: 'Balances à partir de' },
  { key: 'doors', label: 'Ouverture des portes' },
  { key: 'start', label: 'Début de l’évènement' },
  { key: 'end', label: 'Fermeture du lieu' },
] as const
const scheduleFields = scheduleFieldDefs.map((field) => field.key)

function hasScheduleValue(schedule: Record<string, string>) {
  return scheduleFields.some((field) => Boolean(schedule[field]))
}

function scheduleHasDates(schedule: Record<string, string>) {
  return scheduleFields.some((field) => schedule[field]?.includes('T'))
}

function localDateInputValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function timePart(value: string) {
  if (!value) return ''
  return value.includes('T') ? value.split('T')[1] || '' : value
}

function formatDateLabel(value: string) {
  if (!value) return ''
  const [year, month, day] = value.split('-')
  if (!year || !month || !day) return value
  return `${day}/${month}/${year}`
}

function datePart(value: string) {
  if (!value) return ''
  return value.includes('T') ? value.split('T')[0] || '' : ''
}

function formatScheduleValue(value: string) {
  if (!value) return ''
  if (!value.includes('T')) return value
  const [date, time] = value.split('T')
  return [formatDateLabel(date || ''), time].filter(Boolean).join(' · ')
}

function timeTypingValue(raw: string) {
  const cleaned = raw.replace(/[^\d:]/g, '').slice(0, 5)
  if (cleaned.includes(':')) return cleaned
  const digits = cleaned.slice(0, 4)
  return digits.length === 4 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits
}

function normalizeTimeValue(raw: string) {
  const value = raw.trim()
  if (!value) return ''

  const colonMatch = value.match(/^(\d{1,2}):(\d{1,2})$/)
  let hours: number
  let minutes: number
  if (colonMatch) {
    hours = Number(colonMatch[1])
    minutes = Number(colonMatch[2])
  } else {
    const digits = value.replace(/\D/g, '').slice(0, 4)
    if (!digits) return ''
    if (digits.length <= 2) {
      hours = Number(digits)
      minutes = 0
    } else {
      hours = Number(digits.slice(0, digits.length - 2))
      minutes = Number(digits.slice(-2))
    }
  }

  if (hours > 23 || minutes > 59) return ''
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function scheduleTimeInput(field: (typeof scheduleFields)[number], value: string) {
  const current = forms.schedule[field] || ''
  forms.schedule[field] = scheduleUsesDates.value
    ? `${datePart(current) || forms.general.date || localDateInputValue()}T${value}`
    : value
  queueSectionSave('schedule')
}

function onScheduleTimeInput(field: (typeof scheduleFields)[number], event: Event) {
  scheduleTimeInput(field, timeTypingValue((event.target as HTMLInputElement).value))
}

function onScheduleTimeBlur(field: (typeof scheduleFields)[number]) {
  const normalized = normalizeTimeValue(timePart(forms.schedule[field] || ''))
  scheduleTimeInput(field, normalized)
  flushSection('schedule')
}

function onScheduleDateInput(field: (typeof scheduleFields)[number], event: Event) {
  const date = (event.target as HTMLInputElement).value
  const time = timePart(forms.schedule[field] || '')
  forms.schedule[field] = `${date}T${time}`
  queueSectionSave('schedule')
}

function onScheduleDateBlur(field: (typeof scheduleFields)[number]) {
  if (!datePart(forms.schedule[field] || '')) {
    scheduleTimeInput(field, timePart(forms.schedule[field] || ''))
  }
  flushSection('schedule')
}

function scheduleDateValue(field: (typeof scheduleFields)[number], nextUsesDates: boolean) {
  const value = forms.schedule[field] || ''
  if (!nextUsesDates) return timePart(value)
  if (!value) return ''

  const time = timePart(value)
  if (!time) return ''
  const eventDate = forms.general.date || localDateInputValue()
  return `${eventDate}T${time}`
}

function toggleScheduleDates() {
  const nextUsesDates = !scheduleUsesDates.value
  scheduleUsesDates.value = nextUsesDates

  for (const field of scheduleFields) {
    forms.schedule[field] = scheduleDateValue(field, nextUsesDates)
  }

  queueSectionSave('schedule')
}

const blocks = computed(() => session.value?.blocks ?? [])

const audioFileCount = computed(() =>
  blocks.value.reduce((count, block) => {
    if (block.type !== 'performance') return count
    return count + parseSoundItems(block.payload).filter((item) => item.file).length
  }, 0),
)
const hasAudioFiles = computed(() => audioFileCount.value > 0)
const scheduleRows = computed(() =>
  scheduleFieldDefs.map((field) => ({
    ...field,
    value: formatScheduleValue(forms.schedule[field.key] || ''),
  })),
)

function saveStateFor(name: FicheSectionName) {
  let state = saveStates.get(name)
  if (!state) {
    state = { timer: null, inFlight: false, pending: false }
    saveStates.set(name, state)
  }
  return state
}

function syncFormsFromSession(force = false) {
  const sections = session.value?.sections
  if (!sections) return

  for (const name of ['general', 'schedule', 'details'] as FicheSectionName[]) {
    const state = saveStateFor(name)
    if (force || (!dirtySections.value.has(name) && !state.inFlight)) {
      forms[name] = { ...sections[name] }
      if (name === 'schedule' && hasScheduleValue(sections.schedule)) {
        scheduleUsesDates.value = scheduleHasDates(sections.schedule)
      }
    }
  }
}

watch(
  () => session.value?.sections,
  (sections) => {
    if (!sections) return
    if (!formsInitialized.value) {
      syncFormsFromSession(true)
      formsInitialized.value = true
      return
    }
    syncFormsFromSession()
  },
  { deep: true, immediate: true },
)

onMounted(() => {
  shareLink.value = `${window.location.origin}/outils/fiche-tech-builder/s/${token}`
  isCreator.value = isFicheCreator(token)
  onboardingDismissed.value = hasDismissedFicheOnboarding(token)
  if (viewMode.value === 'modifier') {
    step.value = isCreator.value && !onboardingDismissed.value ? 0 : 1
  }
})

watch(viewMode, (mode) => {
  if (mode === 'modifier' && step.value === 0 && (!isCreator.value || onboardingDismissed.value)) {
    step.value = 1
  }
})

onBeforeUnmount(() => {
  for (const state of saveStates.values()) {
    if (state.timer) clearTimeout(state.timer)
  }
  if (toastTimer) clearTimeout(toastTimer)
  cleanupBlockDrag()
  if (!savingPanel.value) cleanupFiles(panelUploadedFileIds)
})

function toast(message: string) {
  toastMessage.value = message
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
  }, 4000)
}

async function saveSectionNow(name: FicheSectionName) {
  const state = saveStateFor(name)

  if (state.inFlight) {
    state.pending = true
    return
  }

  state.pending = false
  state.inFlight = true
  dirtySections.value.add(name)

  try {
    await saveSection(name, { ...forms[name] })
  } catch (err) {
    toast(
      isFicheConflict(err)
        ? 'Cette section a été modifiée ailleurs. La fiche a été rechargée avec la version à jour.'
        : ficheApiError(err),
    )
    await load()
    syncFormsFromSession(true)
    dirtySections.value.delete(name)
  } finally {
    // Let Vue flush the watcher triggered by the save response while the
    // section is still marked as in flight, so it cannot overwrite newer
    // local keystrokes.
    await nextTick()
    state.inFlight = false

    if (state.pending) {
      state.pending = false
      void saveSectionNow(name)
    } else {
      dirtySections.value.delete(name)
    }
  }
}

function queueSectionSave(name: FicheSectionName) {
  dirtySections.value.add(name)
  const state = saveStateFor(name)
  state.pending = true

  if (state.timer) clearTimeout(state.timer)
  state.timer = setTimeout(() => {
    state.timer = null
    void saveSectionNow(name)
  }, 700)
}

function flushSection(name: FicheSectionName) {
  const state = saveStateFor(name)
  if (state.timer) {
    clearTimeout(state.timer)
    state.timer = null
  }
  if (dirtySections.value.has(name)) {
    void saveSectionNow(name)
  }
}

function goToStep(number: number) {
  step.value = number
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

function previousStep() {
  if (step.value <= 1) {
    setViewMode('overview')
    return
  }
  goToStep(step.value - 1)
}

function nextStep() {
  goToStep(Math.min(4, step.value + 1))
}

async function copyLink() {
  const link =
    shareLink.value ||
    `${window.location.origin}/outils/fiche-tech-builder/s/${token}`
  try {
    await navigator.clipboard.writeText(link)
    toast('Lien copié.')
  } catch {
    const input = document.createElement('textarea')
    input.value = link
    input.style.position = 'fixed'
    input.style.opacity = '0'
    document.body.appendChild(input)
    input.select()
    document.execCommand('copy')
    input.remove()
    toast('Lien copié.')
  }
}

// ─── Blocks ────────────────────────────────────────────────────────────────

interface BlockPanel {
  mode: 'create' | 'edit'
  type: FicheBlockType
  id?: string
  revision?: number
  payload: Record<string, string>
}

const panel = ref<BlockPanel | null>(null)
const panelSounds = ref<FicheSoundItem[]>([])
const audioPositions = reactive<Record<string, number>>({})
const uploadingSoundId = ref<string | null>(null)
const addChoiceOpen = ref(false)
const savingPanel = ref(false)

const blockDefaults: Record<FicheBlockType, Record<string, string>> = {
  performance: {
    artist: '',
    sounds: '',
    details: '',
    triggerWarning: '',
    lightCues: '',
  },
  hosting: { notes: '' },
  pause: { minutes: '' },
}

const draggedBlockId = ref<string | null>(null)
const dragOverBlockId = ref<string | null>(null)
let dragPointerId: number | null = null

function localId(prefix: string) {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function soundKindLabel(kind: FicheSoundKind) {
  if (kind === 'instrument') return 'Instrument'
  if (kind === 'voice') return 'Voix'
  return 'Fichier'
}

function normalizeSoundFile(value: unknown): FicheFile | null {
  if (!value || typeof value !== 'object') return null
  const file = value as Partial<FicheFile>
  if (
    typeof file.id !== 'string' ||
    typeof file.name !== 'string' ||
    typeof file.url !== 'string'
  ) {
    return null
  }
  return {
    id: file.id,
    name: file.name,
    mime: typeof file.mime === 'string' ? file.mime : '',
    size: typeof file.size === 'number' ? file.size : 0,
    url: file.url,
  }
}

function normalizeCue(value: unknown): FicheCue | null {
  if (!value || typeof value !== 'object') return null
  const cue = value as Partial<FicheCue>
  return {
    id: typeof cue.id === 'string' ? cue.id : localId('cue'),
    time: typeof cue.time === 'string' ? cue.time : '',
    label: typeof cue.label === 'string' ? cue.label : '',
  }
}

function normalizeSoundItem(value: unknown): FicheSoundItem | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<FicheSoundItem>
  const kind: FicheSoundKind =
    item.kind === 'voice' || item.kind === 'file' ? item.kind : 'instrument'
  const cues = Array.isArray(item.cues)
    ? item.cues.map(normalizeCue).filter((cue): cue is FicheCue => Boolean(cue))
    : []

  return {
    id: typeof item.id === 'string' ? item.id : localId('sound'),
    kind,
    text: typeof item.text === 'string' ? item.text : '',
    launch: typeof item.launch === 'string' ? item.launch : '',
    file: normalizeSoundFile(item.file),
    cues,
  }
}

function parseSoundItems(payload: Record<string, string>) {
  if (payload.sounds) {
    try {
      const parsed = JSON.parse(payload.sounds) as unknown
      if (Array.isArray(parsed)) {
        return parsed
          .map(normalizeSoundItem)
          .filter((item): item is FicheSoundItem => Boolean(item))
      }
    } catch {
      // Fall through to the legacy soundType field.
    }
  }

  if (!payload.soundType) return []
  const legacyKind: FicheSoundKind =
    payload.soundType === 'voix'
      ? 'voice'
      : payload.soundType === 'fichier'
        ? 'file'
        : 'instrument'
  return [
    {
      id: localId('sound'),
      kind: legacyKind,
      text: payload.soundType === 'autre' ? 'Autre' : '',
      launch: '',
      file: null,
      cues: [],
    },
  ]
}

function soundLabel(item: FicheSoundItem) {
  const label =
    item.kind === 'voice'
      ? 'Voix'
      : item.kind === 'file'
        ? item.file?.name || item.text || 'Fichier'
        : item.text || 'Instrument'
  return item.launch ? `${label} — ${item.launch}` : label
}

function fileSizeLabel(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} Ko`
  return `${(size / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`
}

let panelOriginalFileIds = new Set<string>()
let panelUploadedFileIds = new Set<string>()

function panelFileIds(items: FicheSoundItem[]) {
  return new Set(items.flatMap((item) => (item.file ? [item.file.id] : [])))
}

function referencedFileIds(blocks: FicheBlock[]) {
  return new Set(
    blocks.flatMap((block) => [...panelFileIds(parseSoundItems(block.payload))]),
  )
}

function cleanupFiles(ids: Iterable<string>) {
  const unique = [...new Set(ids)]
  if (!unique.length) return
  void Promise.all(unique.map((id) => deleteFile(id).catch(() => {})))
}

function resetAudioPositions() {
  for (const key of Object.keys(audioPositions)) delete audioPositions[key]
}

function resetPanelState() {
  panel.value = null
  panelSounds.value = []
  resetAudioPositions()
  uploadingSoundId.value = null
  editingBlockId.value = null
  panelOriginalFileIds = new Set()
  panelUploadedFileIds = new Set()
}

function cancelPanel() {
  const uploaded = [...panelUploadedFileIds]
  resetPanelState()
  cleanupFiles(uploaded)
}

function finishPanel(savedFileIds: Set<string>) {
  const candidates = new Set([...panelOriginalFileIds, ...panelUploadedFileIds])
  const referenced = referencedFileIds(session.value?.blocks ?? [])
  const toDelete = [...candidates].filter(
    (id) => !savedFileIds.has(id) && !referenced.has(id),
  )
  resetPanelState()
  cleanupFiles(toDelete)
}

function openCreate(type: FicheBlockType) {
  addChoiceOpen.value = false
  editingBlockId.value = null
  panelSounds.value = []
  resetAudioPositions()
  panelOriginalFileIds = new Set()
  panelUploadedFileIds = new Set()
  panel.value = {
    mode: 'create',
    type,
    payload: { ...blockDefaults[type] },
  }
}

function openEdit(block: FicheBlock) {
  const sounds = block.type === 'performance' ? parseSoundItems(block.payload) : []
  editingBlockId.value = block.id
  panelSounds.value = sounds
  resetAudioPositions()
  panelOriginalFileIds = panelFileIds(sounds)
  panelUploadedFileIds = new Set()
  panel.value = {
    mode: 'edit',
    type: block.type,
    id: block.id,
    revision: block.revision,
    payload: { ...block.payload },
  }
}

function normalizedPanelPayload() {
  const payload = panel.value?.payload ?? {}
  const values = Object.fromEntries(
    Object.entries(payload).map(([key, value]) => [key, String(value ?? '')]),
  )
  if (panel.value?.type === 'performance') {
    values.sounds = JSON.stringify(panelSounds.value)
    delete values.soundType
  }
  return values
}

async function savePanel() {
  if (!panel.value) return
  savingPanel.value = true
  const payload = normalizedPanelPayload()
  try {
    if (panel.value.mode === 'create') {
      await addBlock(panel.value.type, payload)
    } else if (panel.value.id && panel.value.revision !== undefined) {
      await updateBlock(panel.value.id, payload, panel.value.revision)
    }
    finishPanel(panelFileIds(panelSounds.value))
    toast('Bloc enregistré.')
  } catch (err) {
    if (isFicheConflict(err)) {
      cancelPanel()
      await load()
      toast(
        'Ce bloc a été modifié entre-temps. La fiche a été rechargée et tes changements n’ont pas été enregistrés.',
      )
    } else {
      toast(ficheApiError(err))
    }
  } finally {
    savingPanel.value = false
  }
}

async function removeBlock(block: FicheBlock) {
  const label = blockTitle(block)
  if (!window.confirm(`Supprimer « ${label} » ?`)) return
  try {
    await deleteBlock(block.id, block.revision)
    if (panel.value?.id === block.id) cancelPanel()
    toast('Bloc supprimé.')
  } catch (err) {
    toast(
      isFicheConflict(err)
        ? 'Ce bloc a déjà été modifié ailleurs. La fiche a été rechargée.'
        : ficheApiError(err),
    )
    await load()
  }
}

function cleanupBlockDrag() {
  draggedBlockId.value = null
  dragOverBlockId.value = null
  dragPointerId = null
  if (typeof window === 'undefined') return
  window.removeEventListener('pointermove', onBlockDragMove)
  window.removeEventListener('pointerup', onBlockDragEnd)
  window.removeEventListener('pointercancel', onBlockDragEnd)
}

function startBlockDrag(event: PointerEvent, block: FicheBlock) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()

  cleanupBlockDrag()
  draggedBlockId.value = block.id
  dragOverBlockId.value = block.id
  dragPointerId = event.pointerId

  window.addEventListener('pointermove', onBlockDragMove, { passive: false })
  window.addEventListener('pointerup', onBlockDragEnd)
  window.addEventListener('pointercancel', onBlockDragEnd)
}

function onBlockDragMove(event: PointerEvent) {
  if (!draggedBlockId.value || event.pointerId !== dragPointerId) return
  event.preventDefault()

  const target = document
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLElement>('[data-block-id]')
  if (target?.dataset.blockId) {
    dragOverBlockId.value = target.dataset.blockId
  }
}

function onBlockDragEnd(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  const dragged = draggedBlockId.value
  const target = dragOverBlockId.value
  cleanupBlockDrag()

  if (dragged && target && dragged !== target) {
    void reorderBlock(dragged, target)
  }
}

async function reorderBlock(draggedId: string, targetId: string) {
  const current = blocks.value
  const from = current.findIndex((block) => block.id === draggedId)
  const to = current.findIndex((block) => block.id === targetId)
  if (from < 0 || to < 0 || from === to) return

  const ids = current.map((block) => block.id)
  const [moved] = ids.splice(from, 1)
  if (!moved) return
  ids.splice(to, 0, moved)

  if (session.value) {
    const byId = new Map(current.map((block) => [block.id, block]))
    session.value.blocks = ids.map((id, index) => ({
      ...(byId.get(id) as FicheBlock),
      position: index + 1,
    }))
  }

  try {
    await reorderBlocks(ids)
  } catch (err) {
    toast(
      isFicheConflict(err)
        ? 'L’ordre a été modifié ailleurs. La fiche a été rechargée.'
        : ficheApiError(err),
    )
    await load()
  }
}

function typeLabel(type: FicheBlockType) {
  if (type === 'performance') return 'Performance'
  if (type === 'hosting') return 'Hosting'
  return 'Pause'
}

function blockTitle(block: FicheBlock) {
  if (block.type === 'performance') {
    return block.payload.artist || 'Performance sans nom'
  }
  if (block.type === 'hosting') return 'Hosting'
  return `Pause ${block.payload.minutes ? `${block.payload.minutes} min` : ''}`.trim()
}

function blockSubtitle(block: FicheBlock) {
  if (block.type === 'performance') {
    const sounds = parseSoundItems(block.payload).map(soundLabel)
    const parts = [
      ...sounds,
      block.payload.details ? `Détails : ${block.payload.details}` : '',
      block.payload.triggerWarning ? 'Trigger warning' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return parts
  }
  if (block.type === 'hosting') return block.payload.notes || ''
  return ''
}

function addSound(kind: FicheSoundKind) {
  panelSounds.value.push({
    id: localId('sound'),
    kind,
    text: '',
    launch: '',
    file: null,
    cues: [],
  })
}

function removeSound(item: FicheSoundItem) {
  const index = panelSounds.value.indexOf(item)
  if (index < 0) return
  delete audioPositions[item.id]
  panelSounds.value.splice(index, 1)
}

function onSoundTextInput(item: FicheSoundItem, event: Event) {
  if (item.file) return
  item.text = (event.target as HTMLInputElement).value
}

async function onSoundFileSelected(item: FicheSoundItem, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  uploadingSoundId.value = item.id
  try {
    const uploaded = await uploadFile(file)
    if (!panelSounds.value.includes(item)) {
      cleanupFiles([uploaded.id])
      return
    }
    item.file = uploaded
    panelUploadedFileIds.add(uploaded.id)
    toast('Fichier envoyé.')
  } catch (err) {
    toast(ficheApiError(err))
  } finally {
    if (uploadingSoundId.value === item.id) uploadingSoundId.value = null
  }
}

function removeSoundFile(item: FicheSoundItem) {
  item.file = null
  delete audioPositions[item.id]
}

function onAudioTimeUpdate(item: FicheSoundItem, event: Event) {
  const audio = event.target as HTMLAudioElement
  audioPositions[item.id] = Number.isFinite(audio.currentTime) ? audio.currentTime : 0
}

function formatCueTime(seconds: number) {
  const totalTenths = Math.round(Math.max(0, seconds) * 10)
  const minutes = Math.floor(totalTenths / 600)
  const secondsTenths = totalTenths % 600
  const wholeSeconds = Math.floor(secondsTenths / 10)
  return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${secondsTenths % 10}`
}

function addCue(item: FicheSoundItem) {
  const time =
    item.kind === 'file' && item.file ? formatCueTime(audioPositions[item.id] ?? 0) : ''
  item.cues.push({ id: localId('cue'), time, label: '' })
}

function removeCue(item: FicheSoundItem, index: number) {
  item.cues.splice(index, 1)
}
</script>

<template>
  <div class="min-h-screen bg-[#0E0E10] font-porpora text-white">
    <header class="sticky top-0 z-30 bg-[#0E0E10]/95 backdrop-blur pt-4">
      <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 md:px-6">
        <NuxtLink
          to="/outils/fiche-tech-builder"
          class="font-mattone font-bold text-sm md:text-lg text-white transition hover:text-[#F59BD3]"
        >
          Fiche tech builder
        </NuxtLink>

        <div class="flex items-center gap-2">
          <span class="hidden text-sm text-white/45 sm:inline">
            {{ dirtySections.size ? 'Enregistrement…' : 'À jour' }}
          </span>
          <!-- <button
            v-if="viewMode === 'overview'"
            type="button"
            class="inline-flex items-center gap-2 rounded border border-white/15 px-2.5 py-1.5 text-sm text-white/75 transition hover:border-white/35 hover:text-white sm:px-3"
            @click="setViewMode('technicien')"
          >
            <Icon name="lucide:sliders-horizontal" class="size-4" />
            <span class="hidden sm:inline">Espace technicien∙ne</span>
            <span class="sm:hidden">Technicien</span>
          </button> -->
          <!-- <button
            v-else
            type="button"
            class="inline-flex items-center gap-2 rounded border border-white/15 px-2.5 py-1.5 text-sm text-white/75 transition hover:border-white/35 hover:text-white sm:px-3"
            @click="setViewMode('overview')"
          >
            <Icon name="lucide:eye" class="size-4" />
            Aperçu
          </button> -->
          <button
            type="button"
            class="inline-flex items-center gap-2 mx-4 rounded text-sm text-white transition hover:text-[#C47CF7]"
            @click="copyLink"
          >
            <Icon name="lucide:copy" class="size-4" />
            <span class="hidden sm:inline">Copier le lien</span>
            <span class="sm:hidden">Lien</span>
          </button>
          <!-- <NuxtLink
            to="/outils/fiche-tech-builder"
            class="rounded p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
            aria-label="Quitter la fiche technique"
          >
            <Icon name="lucide:x" class="size-5" />
          </NuxtLink> -->
        </div>
      </div>

      <nav
        v-if="viewMode === 'modifier' && step >= 1"
        class="mx-auto grid max-w-6xl grid-cols-4 gap-2 md:gap-4 px-4 pb-3 pt-2 md:px-6"
        aria-label="Étapes de la fiche technique"
      >
        <button
          v-for="item in steps"
          :key="item.number"
          type="button"
          class="rounded-md px-2 py-1 text-sm transition"
          :class="
            step === item.number
              ? 'bg-[#EEF77A] text-[#0E0E10]'
              : 'bg-white/[0.1] text-white hover:bg-white/20'
          "
          @click="goToStep(item.number)"
        >
          {{ item.label }}
        </button>
      </nav>
    </header>

    <main class="mx-auto max-w-6xl px-4 py-8 md:px-6 md:py-12">
      <div v-if="loading" class="flex items-center gap-3 text-white/60">
        <Icon name="lucide:loader-circle" class="size-5 animate-spin" />
        Chargement de la fiche…
      </div>

      <div
        v-else-if="error"
        class="mx-auto max-w-xl rounded-lg border border-red-400/30 bg-red-400/10 p-6"
      >
        <h1 class="font-mattone text-2xl">Session introuvable</h1>
        <p class="mt-2 text-sm text-red-100/80">{{ error }}</p>
        <NuxtLink
          to="/outils/fiche-tech-builder"
          class="mt-5 inline-block rounded bg-white px-4 py-2 text-sm text-[#0E0E10] transition hover:bg-[#F59BD3]"
        >
          Retour à l’outil
        </NuxtLink>
      </div>

      <template v-else-if="session">
        <!-- Shared link landing page -->
        <div v-if="viewMode === 'overview'" class="mx-auto max-w-6xl">
          <h1 class="mt-3 font-mattone text-3xl md:text-5xl">
            {{ forms.general.event || forms.general.collective || 'Fiche technique' }}
          </h1>
          <p class="mt-4 max-w-2xl text-base leading-relaxed text-white">
            {{
              [forms.general.collective, forms.general.venue, formatDateLabel(forms.general.date)]
                .filter(Boolean)
                .join(' · ') || 'Toutes les informations essentielles de l’évènement.'
            }}
          </p>


          <section class="mt-8">
            <h2 class="text-sm text-white">Résumé des informations</h2>
            <div class="mt-4 divide-y divide-white/10 rounded-lg border border-white/10 bg-white/[0.04]">
              <div class="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2">
                <span class="text-sm text-white/55">Date</span>
                <span class="text-sm font-medium text-white/90">{{ formatDateLabel(forms.general.date)}}</span>
              </div>
              <div class="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2">
                <span class="text-sm text-white/55">Lieu</span>
                <span class="text-sm font-medium text-white/90">{{forms.general.venue}}</span>
              </div>
              <div class="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2">
                <span class="text-sm text-white/55">Information d'accès</span>
                <span class="text-sm font-medium text-white/90">{{forms.general.access}}</span>
              </div>
              <div
                v-for="field in scheduleRows"
                :key="field.key"
                class="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2"
              >
                <span class="text-sm text-white/55">{{ field.label }}</span>
                <span class="text-sm font-medium text-white/90">{{ field.value || '-' }}</span>
              </div>
            </div>
          </section>

          <!-- <section v-if="forms.details.notes" class="mt-8">
            <h2 class="font-mattone text-2xl">Détails</h2>
            <p class="mt-3 whitespace-pre-line text-sm leading-relaxed text-white/70">
              {{ forms.details.notes }}
            </p>
          </section> -->

          <div class="mt-8 flex flex-wrap gap-3">
            <button type="button" :class="primaryButton" @click="setViewMode('modifier')">
              <Icon name="lucide:pencil" class="mr-2 inline size-4" />
              Modifier la fiche technique
            </button>
            <button type="button" :class="secondaryButton" @click="setViewMode('technicien')">
              <Icon name="lucide:sliders-horizontal" class="mr-2 inline size-4" />
              Espace technicien∙ne
            </button>
            <a :href="pdfUrl" download :class="[secondaryButton, 'inline-flex items-center justify-center']">
              <Icon name="lucide:file-down" class="mr-2 inline size-4" />
              Télécharger le PDF
            </a>
          </div>

          <p class="mt-6 text-sm text-white">
            Le PDF contient un QR code vers ce lien de partage.
          </p>
        </div>
        
        <!-- Technician one-page space -->
        <div v-else-if="viewMode === 'technicien'" class="mx-auto max-w-6xl">
          <div class="gap-4">
            <div>
              <h1 class="mt-4 font-mattone text-3xl md:text-4xl">
                Espace technicien∙ne.
              </h1>
              <p class="mt-4 text-sm text-white">
                {{ forms.general.event || forms.general.collective || 'Fiche technique' }}
              </p>

              <a :href="pdfUrl" download :class="[primaryButton, 'mt-8 inline-flex gap-2 items-center justify-center']">
                <Icon name="lucide:file-down" class="size-4" />
                Télécharger le PDF
              </a>
              <a v-if="hasAudioFiles" :href="soundsZipUrl" download :class="[secondaryButton, 'mt-2 inline-flex gap-2 items-center justify-center']">
                <Icon name="lucide:archive" class="size-4" />
                Télécharger les sons ({{ audioFileCount }})
              </a>
              <span v-else class="inline-flex items-center gap-2 rounded border border-white/10 px-3 py-2 text-sm text-white/30">
                <Icon name="lucide:archive" class="size-4" />
                Sons
              </span>
            </div>
            
            
          </div>

          <section class="mt-16">
            <h2 class="font-mattone text-2xl">Informations générales</h2>
            <div class="mt-4 grid gap-5 md:grid-cols-2">
              <label :class="labelClass">
                Nom du collectif
                <input
                  v-model="forms.general.collective"
                  type="text"
                  :class="inputClass"
                  placeholder="Ex. Collectif Machin"
                  @input="queueSectionSave('general')"
                  @blur="flushSection('general')"
                />
              </label>
              <label :class="labelClass">
                Nom de l’évènement
                <input
                  v-model="forms.general.event"
                  type="text"
                  :class="inputClass"
                  placeholder="Ex. Nuit des scènes"
                  @input="queueSectionSave('general')"
                  @blur="flushSection('general')"
                />
              </label>
              <label :class="labelClass">
                Lieu
                <input
                  v-model="forms.general.venue"
                  type="text"
                  :class="inputClass"
                  placeholder="Nom et adresse du lieu"
                  @input="queueSectionSave('general')"
                  @blur="flushSection('general')"
                />
              </label>
              <label :class="labelClass">
                Date
                <input
                  v-model="forms.general.date"
                  type="date"
                  :class="inputClass"
                  @input="queueSectionSave('general')"
                  @blur="flushSection('general')"
                />
              </label>
              <label class="md:col-span-2" :class="labelClass">
                Informations d’accès
                <textarea
                  v-model="forms.general.access"
                  rows="3"
                  :class="inputClass"
                  placeholder="Accès scène, parking, badges, codes, contacts sur place…"
                  @input="queueSectionSave('general')"
                  @blur="flushSection('general')"
                />
              </label>
            </div>
          </section>

          <section class="mt-16">
            <div class="flex flex-col gap-3">
              <h2 class="font-mattone text-2xl">Horaires</h2>
              <div
            class="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p class="text-sm font-medium text-white/80">
                {{ scheduleUsesDates ? 'Horaires avec dates' : 'Horaires uniquement' }}
              </p>
              <p class="mt-0.5 text-xs text-white/80">
                {{
                  scheduleUsesDates
                    ? forms.general.date
                      ? `Dates préremplies sur le ${formatDateLabel(forms.general.date)}.`
                      : 'Les dates sont préremplies sur la date de l’évènement.'
                    : 'Les horaires sont calés sur la date de l’évènement.'
                }}
              </p>
            </div>
            <button
              type="button"
              :class="subtleButton"
              class="shrink-0 self-start sm:self-auto"
              @click="toggleScheduleDates"
            >
              <Icon
                :name="scheduleUsesDates ? 'lucide:calendar-off' : 'lucide:calendar-plus'"
                class="mr-2 inline size-4 align-[-2px]"
              />
              {{ scheduleUsesDates ? 'Retirer les dates' : 'Ajouter les dates' }}
            </button>
          </div>
            </div>
            <div
              :key="scheduleUsesDates ? 'tech-dates' : 'tech-times'"
              class="mt-4 grid gap-5 md:grid-cols-2"
            >
              <label v-for="field in scheduleFieldDefs" :key="field.key" :class="labelClass">
                {{ field.label }}
                <div v-if="scheduleUsesDates" class="mt-1 flex gap-2">
                  <input
                    :value="datePart(forms.schedule[field.key] || '')"
                    type="date"
                    :class="inputBase"
                    @input="onScheduleDateInput(field.key, $event)"
                    @blur="onScheduleDateBlur(field.key)"
                  />
                  <input
                    :value="timePart(forms.schedule[field.key] || '')"
                    type="text"
                    inputmode="numeric"
                    maxlength="5"
                    placeholder="HH:MM"
                    :class="[inputBase]"
                    @input="onScheduleTimeInput(field.key, $event)"
                    @blur="onScheduleTimeBlur(field.key)"
                  />
                </div>
                <input
                  v-else
                  :value="timePart(forms.schedule[field.key] || '')"
                  type="text"
                  inputmode="numeric"
                  maxlength="5"
                  placeholder="HH:MM"
                  :class="inputClass"
                  @input="onScheduleTimeInput(field.key, $event)"
                  @blur="onScheduleTimeBlur(field.key)"
                />
              </label>
            </div>
          </section>

          <section class="mt-16">
            <div class="flex items-center justify-between gap-3">
              <h2 class="font-mattone text-2xl">Déroulé</h2>
              <span class="text-xs text-white/35">Clique sur un bloc pour le modifier</span>
            </div>

            <div class="mt-4 space-y-3">
              <article
                v-for="block in blocks"
                :key="block.id"
                :data-block-id="block.id"
                role="button"
                tabindex="0"
                class="group cursor-pointer rounded-lg border p-4 transition"
                :class="[
                  draggedBlockId === block.id
                    ? 'border-white/10 bg-white/[0.04] opacity-50'
                    : dragOverBlockId === block.id
                      ? 'border-[#C47CF7] bg-[#C47CF7]/10'
                      : 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.06]',
                ]"
                @click="openEdit(block)"
                @keydown.enter.self.prevent="openEdit(block)"
                @keydown.space.self.prevent="openEdit(block)"
              >
                <div class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <p class="text-xs uppercase tracking-wide text-[#C47CF7]">
                      {{ typeLabel(block.type) }}
                    </p>
                    <h3 class="mt-1 break-words font-mattone text-xl">
                      {{ blockTitle(block) }}
                    </h3>
                    <p
                      v-if="blockSubtitle(block)"
                      class="mt-1 whitespace-pre-line text-sm text-white/60"
                    >
                      {{ blockSubtitle(block) }}
                    </p>
                  </div>
                  <div class="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      class="cursor-grab touch-none rounded p-1.5 text-white/40 transition hover:bg-white/10 hover:text-white active:cursor-grabbing"
                      title="Glisser pour déplacer"
                      aria-label="Déplacer le bloc"
                      @click.stop
                      @pointerdown="startBlockDrag($event, block)"
                    >
                      <Icon name="lucide:grip-vertical" class="size-4" />
                    </button>
                    <button
                      type="button"
                      class="rounded p-1.5 text-white/50 transition hover:bg-red-400/20 hover:text-red-200"
                      aria-label="Supprimer le bloc"
                      @click.stop="removeBlock(block)"
                    >
                      <Icon name="lucide:trash-2" class="size-4" />
                    </button>
                  </div>
                </div>
              </article>

              <p v-if="!blocks.length" class="rounded border border-dashed border-white/15 px-4 py-8 text-center text-white/45">
                Aucun bloc pour l’instant.
              </p>
            </div>

            <div v-if="!addChoiceOpen" class="mt-4">
              <button
                type="button"
                class="flex w-full items-center justify-center gap-3 rounded-lg border border-dashed border-[#C47CF7]/50 py-4 text-[#C47CF7] transition hover:bg-[#C47CF7]/10"
                @click="addChoiceOpen = true"
              >
                <Icon name="lucide:plus" class="size-5" />
                <span class="font-mattone">Ajouter un bloc</span>
              </button>
            </div>
            <div v-else class="mt-4 rounded-lg border border-white/15 bg-white/[0.04] p-4">
              <p class="text-sm text-white/60">Quel type de bloc veux-tu ajouter ?</p>
              <div class="mt-3 grid gap-2 sm:grid-cols-3">
                <button type="button" class="rounded border border-white/15 px-4 py-3 text-left transition hover:border-[#C47CF7] hover:bg-[#C47CF7]/10" @click="openCreate('performance')">
                  <Icon name="lucide:music" class="size-5 text-[#C47CF7]" />
                  <span class="mt-1 block font-mattone">Performance</span>
                </button>
                <button type="button" class="rounded border border-white/15 px-4 py-3 text-left transition hover:border-[#C47CF7] hover:bg-[#C47CF7]/10" @click="openCreate('hosting')">
                  <Icon name="lucide:mic-vocal" class="size-5 text-[#C47CF7]" />
                  <span class="mt-1 block font-mattone">Hosting</span>
                </button>
                <button type="button" class="rounded border border-white/15 px-4 py-3 text-left transition hover:border-[#C47CF7] hover:bg-[#C47CF7]/10" @click="openCreate('pause')">
                  <Icon name="lucide:coffee" class="size-5 text-[#C47CF7]" />
                  <span class="mt-1 block font-mattone">Pause</span>
                </button>
              </div>
              <button type="button" class="mt-3 text-sm text-white/45 underline underline-offset-2 hover:text-white" @click="addChoiceOpen = false">
                Annuler
              </button>
            </div>
          </section>

          <section class="mt-8">
            <h2 class="font-mattone text-2xl">Détails</h2>
            <textarea
              v-model="forms.details.notes"
              rows="6"
              :class="inputClass"
              placeholder="Contraintes techniques, contacts, matériel spécifique, remarques…"
              @input="queueSectionSave('details')"
              @blur="flushSection('details')"
            />
          </section>

          <section class="mt-8 rounded-lg border border-[#C47CF7]/25 bg-[#C47CF7]/[0.06] p-5">
            <h2 class="font-mattone text-xl">Partager et exporter</h2>
            <p class="mt-2 text-sm leading-relaxed text-white/65">
              Le lien public ouvre l’aperçu de la fiche. L’espace technicien∙ne est accessible depuis ce même lien.
              Le ZIP contient les fichiers audio préfixés par l’ordre des performances.
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <a :href="pdfUrl" download class="inline-flex items-center gap-2 rounded bg-white px-3 py-2 text-sm text-[#0E0E10] transition hover:bg-[#F59BD3]">
                <Icon name="lucide:file-down" class="size-4" />
                Télécharger le PDF
              </a>
              <a v-if="hasAudioFiles" :href="soundsZipUrl" download class="inline-flex items-center gap-2 rounded border border-white/20 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white">
                <Icon name="lucide:archive" class="size-4" />
                Télécharger les sons
              </a>
              <button type="button" :class="secondaryButton" @click="copyLink">
                <Icon name="lucide:copy" class="mr-2 inline size-4" />
                Copier le lien
              </button>
            </div>
            <NuxtLink
              to="/outils/fiche-tech-builder/mes-fiches"
              class="mt-4 inline-flex items-center gap-2 text-xs text-white/55 transition hover:text-[#F59BD3]"
            >
              <Icon name="lucide:file-stack" class="size-3.5" />
              Retrouver toutes mes fiches
              <Icon name="lucide:arrow-right" class="size-3.5" />
            </NuxtLink>
          </section>

          <p v-if="lastError" class="mt-6 rounded border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            {{ lastError }}
          </p>
        </div>

        <!-- Guided editor -->
        <template v-else>
        <!-- Step 0: save the session link -->
        <section v-if="step === 0" class="mx-auto max-w-6xl">
          <h1 class="mt-3 font-mattone text-2xl md:text-5xl">Enregistrer ce lien</h1>
          <p class="mt-5 text-base max-w-xl leading-relaxed text-white">
            Ce lien de session te permettra de retrouver ta fiche technique plus tard ou de la
            partager aux artistes. Note-le dans une note, sur un groupe WhatsApp ou ailleurs,
            tant que tu peux le retrouver.
          </p>

            <div class="mt-8">
              <button
                type="button"
                class="flex w-full flex-col items-center gap-1 rounded-xl bg-[#EEF77A] px-6 py-8 text-black transition hover:brightness-95 active:scale-[0.99]"
                aria-label="Copier le lien de la session"
                @click="copyLink"
              >
                <span class="flex w-full items-center justify-center gap-3">
                  <span
                    id="session-link"
                    class="min-w-0 truncate text-xl md:text-3xl font-mattone tracking-tight"
                  >
                    {{ shareLink }}
                  </span>
                  <Icon name="lucide:copy" class="size-24 md:size-8" />
                </span>
              </button>
            </div>

          <p class="mt-8 text-sm text-white">
            Toute personne qui possède ce lien peut voir et modifier la fiche.
          </p>

          <div class="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center font-mattone">
            <button type="button" :class="primaryButton" @click="dismissOnboarding">
              C’est noté
            </button>
            
          </div>

          <NuxtLink
            to="/outils/fiche-tech-builder/mes-fiches"
            class="mt-6 inline-flex items-center gap-2 text-sm text-white/55 transition hover:text-[#F59BD3]"
          >
            <Icon name="lucide:file-stack" class="size-4" />
            Retrouver mes fiches enregistrées dans ce navigateur
            <Icon name="lucide:arrow-right" class="size-4" />
          </NuxtLink>
        </section>

        <!-- Step 1: general info -->
        <section v-else-if="step === 1" class="mx-auto max-w-6xl">
          <h1 class="mt-3 font-mattone text-3xl md:text-4xl">Infos générales</h1>
          <p class="mt-3 text-white">Commençons par le commencement.</p>

          <div class="mt-8 grid gap-5 md:grid-cols-2">
            <label :class="labelClass">
              Nom du collectif
              <input
                v-model="forms.general.collective"
                type="text"
                :class="inputClass"
                placeholder="Ex. Collectif Machin"
                @input="queueSectionSave('general')"
                @blur="flushSection('general')"
              />
            </label>

            <label :class="labelClass">
              Nom de l’évènement
              <input
                v-model="forms.general.event"
                type="text"
                :class="inputClass"
                placeholder="Ex. Nuit des scènes"
                @input="queueSectionSave('general')"
                @blur="flushSection('general')"
              />
            </label>

            <label :class="labelClass">
              Lieu
              <input
                v-model="forms.general.venue"
                type="text"
                :class="inputClass"
                placeholder="Nom et adresse du lieu"
                @input="queueSectionSave('general')"
                @blur="flushSection('general')"
              />
            </label>

            <label :class="labelClass">
              Date
              <input
                v-model="forms.general.date"
                type="date"
                :class="inputClass"
                @input="queueSectionSave('general')"
                @blur="flushSection('general')"
              />
            </label>

            <label class="md:col-span-2" :class="labelClass">
              Informations d’accès
              <textarea
                v-model="forms.general.access"
                rows="4"
                :class="inputClass"
                placeholder="Accès scène, parking, badges, codes, contacts sur place…"
                @input="queueSectionSave('general')"
                @blur="flushSection('general')"
              />
            </label>
          </div>

          <div class="mt-8 flex items-center justify-between gap-3  pt-5">
            <button type="button" :class="secondaryButton" @click="previousStep">
              Précédent
            </button>
            <button type="button" :class="primaryButton" @click="nextStep">Suivant</button>
          </div>
        </section>

        <!-- Step 2: schedule -->
        <section v-else-if="step === 2" class="mx-auto max-w-6xl">
          <h1 class="mt-3 font-mattone text-3xl md:text-4xl">Horaires de l’évènement</h1>
          <p class="mt-3 text-white">Pour que personne ne soit en retard.</p>

          <div
            class="mt-6 flex flex-col gap-3 rounded-lg border border-white/10 bg-white/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p class="text-sm font-medium text-white/80">
                {{ scheduleUsesDates ? 'Horaires avec dates' : 'Horaires uniquement' }}
              </p>
              <p class="mt-0.5 text-xs text-white/80">
                {{
                  scheduleUsesDates
                    ? forms.general.date
                      ? `Dates préremplies sur le ${formatDateLabel(forms.general.date)}.`
                      : 'Les dates sont préremplies sur la date de l’évènement.'
                    : 'Les horaires sont calés sur la date de l’évènement.'
                }}
              </p>
            </div>
            <button
              type="button"
              :class="subtleButton"
              class="shrink-0 self-start sm:self-auto"
              @click="toggleScheduleDates"
            >
              <Icon
                :name="scheduleUsesDates ? 'lucide:calendar-off' : 'lucide:calendar-plus'"
                class="mr-2 inline size-4 align-[-2px]"
              />
              {{ scheduleUsesDates ? 'Retirer les dates' : 'Ajouter les dates' }}
            </button>
          </div>

          <div
            :key="scheduleUsesDates ? 'schedule-dates' : 'schedule-times'"
            class="mt-8 grid gap-5 md:grid-cols-2"
          >
            <label v-for="field in scheduleFieldDefs" :key="field.key" :class="labelClass">
              {{ field.label }}
              <div v-if="scheduleUsesDates" class="mt-1 flex gap-2">
                <input
                  :value="datePart(forms.schedule[field.key] || '')"
                  type="date"
                  :class="[inputBase, '']"
                  @input="onScheduleDateInput(field.key, $event)"
                  @blur="onScheduleDateBlur(field.key)"
                />
                <input
                  :value="timePart(forms.schedule[field.key] || '')"
                  type="text"
                  inputmode="numeric"
                  maxlength="5"
                  placeholder="HH:MM"
                  :class="[inputBase, 'w-24']"
                  @input="onScheduleTimeInput(field.key, $event)"
                  @blur="onScheduleTimeBlur(field.key)"
                />
              </div>
              <input
                v-else
                :value="timePart(forms.schedule[field.key] || '')"
                type="text"
                inputmode="numeric"
                maxlength="5"
                placeholder="HH:MM"
                :class="inputClass"
                @input="onScheduleTimeInput(field.key, $event)"
                @blur="onScheduleTimeBlur(field.key)"
              />
            </label>
          </div>

          <div class="mt-8 flex items-center justify-between gap-3 pt-5">
            <button type="button" :class="secondaryButton" @click="previousStep">
              Précédent
            </button>
            <button type="button" :class="primaryButton" @click="nextStep">Suivant</button>
          </div>
        </section>

        <!-- Step 3: performances -->
        <section v-else-if="step === 3" class="mx-auto max-w-6xl">
          <h1 class="mt-3 font-mattone text-3xl md:text-4xl">Performances</h1>
          <p class="mt-3 text-white">
            Si vous partagez le lien de la session aux artistes, iels pourront remplir leur performances.
          </p>

          <div class="mt-8 space-y-3">
            <article
              v-for="block in blocks"
              :key="block.id"
              :data-block-id="block.id"
              role="button"
              tabindex="0"
              class="group cursor-pointer rounded-lg border p-4 transition"
              :class="[
                draggedBlockId === block.id
                  ? 'border-white/10 bg-white/[0.04] opacity-50'
                  : dragOverBlockId === block.id
                    ? 'border-[#C47CF7] bg-[#C47CF7]/10'
                    : 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.06]',
              ]"
              @click="openEdit(block)"
              @keydown.enter.self.prevent="openEdit(block)"
              @keydown.space.self.prevent="openEdit(block)"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <!-- <p class="text-xs uppercase tracking-wide text-[#C47CF7]">
                    {{ typeLabel(block.type) }}
                  </p> -->
                  <h2 class="mt-1 break-words font-mattone text-xl">
                    {{ blockTitle(block) }}
                  </h2>
                  <p
                    v-if="blockSubtitle(block)"
                    class="mt-1 whitespace-pre-line text-sm text-white/60"
                  >
                    {{ blockSubtitle(block) }}
                  </p>
                </div>

                <div class="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    class="cursor-grab touch-none rounded p-1.5 text-white/40 transition hover:bg-white/10 hover:text-white active:cursor-grabbing"
                    title="Glisser pour déplacer"
                    aria-label="Déplacer le bloc"
                    @click.stop
                    @pointerdown="startBlockDrag($event, block)"
                  >
                    <Icon name="lucide:grip-vertical" class="size-4" />
                  </button>
                  <button
                    type="button"
                    class="rounded p-1.5 text-white/50 transition hover:bg-red-400/20 hover:text-red-200"
                    aria-label="Supprimer le bloc"
                    @click.stop="removeBlock(block)"
                  >
                    <Icon name="lucide:trash-2" class="size-4" />
                  </button>
                </div>
              </div>
            </article>

            <p v-if="!blocks.length" class="rounded px-4 py-8 text-center text-white/45">
              Aucun bloc ajouté pour le moment.
            </p>
          </div>

          <div v-if="!addChoiceOpen" class="mt-6">
            <button
              type="button"
              class="flex w-full items-center justify-center gap-3 rounded-lg border border-[#C47CF7]/50 py-6 text-[#C47CF7] transition hover:bg-[#C47CF7]/10"
              @click="addChoiceOpen = true"
            >
            <Icon name="lucide:plus" class="size-6" />
              <span class="font-mattone text-lg">Ajouter un bloc</span>
            </button>
          </div>

          <div v-else class="mt-6 rounded-lg bg-white/[0.04] p-4">
            <p class="text-sm text-white/60">Quel bloc ajouter ?</p>
            <div class="mt-3 grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                class="rounded border border-white/10 px-4 py-3 text-left transition hover:border-[#C47CF7] hover:bg-[#C47CF7]/10"
                @click="openCreate('performance')"
              >
                <span class="mt-1 block font-mattone">Performance</span>
              </button>
              <button
                type="button"
                class="rounded border border-white/10 px-4 py-3 text-left transition hover:border-[#C47CF7] hover:bg-[#C47CF7]/10"
                @click="openCreate('hosting')"
              >
                <span class="mt-1 block font-mattone">Hosting</span>
              </button>
              <button
                type="button"
                class="rounded border border-white/10 px-4 py-3 text-left transition hover:border-[#C47CF7] hover:bg-[#C47CF7]/10"
                @click="openCreate('pause')"
              >
                <span class="mt-1 block font-mattone">Pause</span>
              </button>
            </div>
            <button
              type="button"
              class="mt-3 text-sm text-white/45 underline underline-offset-2 hover:text-white"
              @click="addChoiceOpen = false"
            >
              Annuler
            </button>
          </div>

          <div class="mt-8 flex items-center justify-between gap-3 pt-5">
            <button type="button" :class="secondaryButton" @click="previousStep">
              Précédent
            </button>
            <button type="button" :class="primaryButton" @click="nextStep">Suivant</button>
          </div>
        </section>

        <!-- Step 4: details -->
        <section v-else-if="step === 4" class="mx-auto max-w-6xl">
          <h1 class="mt-3 font-mattone text-3xl md:text-4xl">Détails</h1>
          <p class="mt-3 text-white/60">
            Un espace libre pour les informations complémentaires.
          </p>

          <label class="mt-8 block" :class="labelClass">
            Notes et détails
            <textarea
              v-model="forms.details.notes"
              rows="8"
              :class="inputClass"
              placeholder="Contraintes techniques, contacts, matériel spécifique, remarques…"
              @input="queueSectionSave('details')"
              @blur="flushSection('details')"
            />
          </label>

          <section class="mt-8 rounded-lg border border-[#C47CF7]/25 bg-[#C47CF7]/[0.06] p-5">
            <h2 class="font-mattone text-xl">Espace technicien∙ne et exports</h2>
            <p class="mt-2 text-sm leading-relaxed text-white/65">
              Le lien de partage ouvre l’aperçu de la fiche. L’espace technicien∙ne regroupe toutes les
              informations sur une seule page et permet de les modifier. Le PDF contient un QR code
              vers le lien de partage ; le ZIP contient les fichiers audio préfixés par leur ordre de
              performance.
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <a
                :href="pdfUrl"
                download
                class="inline-flex items-center gap-2 rounded bg-white px-3 py-2 text-sm text-[#0E0E10] transition hover:bg-[#F59BD3]"
              >
                <Icon name="lucide:file-down" class="size-4" />
                Télécharger le PDF
              </a>
              <a
                v-if="hasAudioFiles"
                :href="soundsZipUrl"
                download
                class="inline-flex items-center gap-2 rounded border border-white/20 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
              >
                <Icon name="lucide:archive" class="size-4" />
                Télécharger les sons ({{ audioFileCount }})
              </a>
              <span
                v-else
                class="inline-flex items-center gap-2 rounded border border-white/10 px-3 py-2 text-sm text-white/30"
              >
                <Icon name="lucide:archive" class="size-4" />
                Aucun son à télécharger
              </span>
              <button type="button" :class="['inline-flex items-center gap-2 rounded border border-white/20 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white']" @click="setViewMode('technicien')">
                <Icon name="lucide:sliders-horizontal" class="mr-2 inline size-4" />
                Espace technicien∙ne
              </button>
            </div>
          </section>

          <div class="mt-8 flex items-center justify-between gap-3 pt-5">
            <button type="button" :class="secondaryButton" @click="previousStep">
              Précédent
            </button>
            <button type="button" :class="primaryButton" @click="setViewMode('overview')">
              Ouvrir le lien de partage
            </button>
          </div>
        </section>

        <p v-if="lastError" class="mx-auto mt-6 max-w-3xl rounded border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          {{ lastError }}
        </p>
        </template>
      </template>
    </main>

    <!-- Block editor panel -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0"
      leave-active-class="transition duration-150 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-if="panel"
        class="fixed inset-0 z-50 bg-black/60"
        @click.self="cancelPanel"
      >
        <Transition
          appear
          enter-active-class="transition duration-300 ease-out"
          enter-from-class="translate-y-full md:translate-y-0 md:translate-x-full"
          leave-active-class="transition duration-200 ease-in"
          leave-to-class="translate-y-full md:translate-y-0 md:translate-x-full"
        >
        <aside
          v-if="panel"
          class="absolute inset-x-0 bottom-0 max-h-dvh overflow-y-auto overscroll-contain rounded-t-2xl bg-[#151517] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-1/2 md:rounded-none md:p-8"
          role="dialog"
          aria-modal="true"
        >
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-sm text-white/80">
                {{ panel.mode === 'create' ? 'Nouveau bloc' : 'Modifier le bloc' }}
              </p>
              <h2 class="mt-1 font-mattone text-2xl">{{ typeLabel(panel.type) }}</h2>
            </div>
            <button
              type="button"
              class="rounded p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white"
              aria-label="Fermer"
              @click="cancelPanel"
            >
              <Icon name="lucide:x" class="size-5" />
            </button>
          </div>

          <div v-if="panel.type === 'performance'" class="mt-6 space-y-4">
            <label :class="labelClass">
              Artiste / Groupe
              <input
                v-model="panel.payload.artist"
                type="text"
                :class="inputClass"
                placeholder="Ex: Mami Wata"
              />
            </label>

            <div>
              <div class="flex items-baseline justify-between gap-3">
                <span :class="labelClass">Son</span>
                <span v-if="panelSounds.length" class="text-xs text-white/40">
                  {{ panelSounds.length }} élément{{ panelSounds.length > 1 ? 's' : '' }}
                </span>
              </div>

              <div v-if="panelSounds.length" class="mt-2 space-y-3">
                <div
                  v-for="item in panelSounds"
                  :key="item.id"
                  class="rounded-lg border border-white/10 bg-[#0E0E10]/80 p-3"
                >
                  <div class="flex items-center justify-between gap-3">
                    <p class="text-sm font-medium text-white/80">
                      {{ soundKindLabel(item.kind) }}
                    </p>
                    <button
                      type="button"
                      class="rounded p-1 text-white/40 transition hover:bg-red-400/20 hover:text-red-200"
                      aria-label="Retirer ce son"
                      @click="removeSound(item)"
                    >
                      <Icon name="lucide:x" class="size-4" />
                    </button>
                  </div>

                  <label
                    v-if="item.kind === 'instrument'"
                    class="mt-3 block text-xs text-white/55"
                  >
                    Instrument, branchement et besoins
                    <input
                      v-model="item.text"
                      type="text"
                      :class="inputClass"
                      placeholder="Ex. Guitare via DI, carte son, synthé stéréo, besoin d'un pied de micro…"
                    />
                  </label>

                  <p v-else-if="item.kind === 'voice'" class="mt-2 text-xs text-white/45">
                    Aucun détail supplémentaire à préciser.
                  </p>

                  <template v-else>
                    <div class="mt-3 text-xs text-white/55">
                      <label :for="`sound-description-${item.id}`">
                        Écris le nom de la musique ou joins un fichier
                      </label>
                      <div class="relative mt-1">
                        <input
                          :id="`sound-description-${item.id}`"
                          :value="item.file ? item.file.name : item.text"
                          type="text"
                          :readonly="Boolean(item.file)"
                          :class="[
                            inputBase,
                            'pr-28',
                            item.file ? 'cursor-not-allowed text-white/60' : '',
                          ]"
                          placeholder="Ex. Intro, bande-son, sample…"
                          @input="onSoundTextInput(item, $event)"
                        />
                        <label
                          class="absolute inset-y-0 right-1.5 my-auto inline-flex h-7 cursor-pointer items-center gap-1.5 rounded border border-white/15 bg-[#0E0E10]/90 px-2 text-xs text-white/70 transition hover:border-[#C47CF7]/60 hover:text-white"
                        >
                          <Icon
                            :name="
                              uploadingSoundId === item.id
                                ? 'lucide:loader-circle'
                                : item.file
                                  ? 'lucide:refresh-cw'
                                  : 'lucide:paperclip'
                            "
                            class="size-3.5"
                            :class="{ 'animate-spin': uploadingSoundId === item.id }"
                          />
                          {{ item.file ? 'Remplacer' : 'Joindre' }}
                          <input
                            type="file"
                            accept="audio/*,.mp3,.wav,.ogg,.oga,.flac,.m4a,.aac,.aiff,.aif,.opus,.webm"
                            class="sr-only"
                            :disabled="uploadingSoundId === item.id"
                            @change="onSoundFileSelected(item, $event)"
                          />
                        </label>
                      </div>
                      <p class="mt-1 text-[11px] text-white/35">
                        25 Mo max. Minimum MP3 320kbps recommandé.
                      </p>
                    </div>

                    <div
                      v-if="item.file"
                      class="mt-3 rounded border border-white/10 bg-white/[0.04] p-3"
                    >
                      <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                          <p class="truncate text-sm text-white/80">{{ item.file.name }}</p>
                          <p class="text-xs text-white/40">
                            {{ fileSizeLabel(item.file.size) }}
                          </p>
                        </div>
                        <button
                          type="button"
                          class="rounded p-1 text-white/40 transition hover:bg-red-400/20 hover:text-red-200"
                          aria-label="Retirer le fichier"
                          @click="removeSoundFile(item)"
                        >
                          <Icon name="lucide:trash-2" class="size-4" />
                        </button>
                      </div>

                      <audio
                        :src="item.file.url"
                        controls
                        preload="metadata"
                        class="mt-3 w-full"
                        @timeupdate="onAudioTimeUpdate(item, $event)"
                        @loadedmetadata="onAudioTimeUpdate(item, $event)"
                      />

                      <div class="mt-4 border-t border-white/10 pt-3">
                        <div class="flex items-center justify-between gap-3">
                          <p class="text-xs font-medium uppercase tracking-wide text-white/50">
                            Cues lumière sur le fichier
                          </p>
                          <button
                            type="button"
                            class="text-xs text-[#C47CF7] transition hover:text-[#F59BD3]"
                            @click="addCue(item)"
                          >
                            + Ajouter un cue
                          </button>
                        </div>

                        <p class="mt-2 text-[11px] text-white/35">
                          Le temps est rempli avec la position actuelle de lecture.
                        </p>

                        <div v-if="item.cues.length" class="mt-2 space-y-2">
                          <div
                            v-for="(cue, cueIndex) in item.cues"
                            :key="cue.id"
                            class="flex items-start gap-2"
                          >
                            <input
                              v-model="cue.time"
                              type="text"
                              class="w-24 rounded border border-white/20 bg-[#0E0E10] px-2 py-1.5 text-xs text-white outline-none transition placeholder:text-white/30 focus:border-[#C47CF7]"
                              placeholder="00:32.5"
                              aria-label="Temps du cue lumière"
                            />
                            <input
                              v-model="cue.label"
                              type="text"
                              class="min-w-0 flex-1 rounded border border-white/20 bg-[#0E0E10] px-2 py-1.5 text-xs text-white outline-none transition placeholder:text-white/30 focus:border-[#C47CF7]"
                              placeholder="Description du cue lumière"
                              aria-label="Description du cue lumière"
                            />
                            <button
                              type="button"
                              class="rounded p-1 text-white/35 transition hover:bg-red-400/20 hover:text-red-200"
                              aria-label="Supprimer le cue lumière"
                              @click="removeCue(item, cueIndex)"
                            >
                              <Icon name="lucide:x" class="size-3.5" />
                            </button>
                          </div>
                        </div>
                        <p v-else class="mt-2 text-xs text-white/35">
                          Aucun cue lumière. Ajoute un repère pendant l’écoute.
                        </p>
                      </div>
                    </div>

                    <label class="mt-3 block text-xs text-white/55">
                      Quand lancer le son
                      <textarea
                        v-model="item.launch"
                        rows="2"
                        :class="inputClass"
                        placeholder="Ex. Lancer au début de la performance, après l’intro parlée, à l'arrivée sur scène…"
                      />
                    </label>
                  </template>
                </div>
              </div>

              <p v-else class="mt-2 text-sm text-white/40">
                Aucun son ajouté pour l’instant.
              </p>

              <div class="mt-3 flex flex-wrap gap-2">
                <button type="button" :class="subtleButton" @click="addSound('instrument')">
                  <Icon name="lucide:guitar" class="size-3.5" />
                  Instrument
                </button>
                <button type="button" :class="subtleButton" @click="addSound('voice')">
                  <Icon name="lucide:mic-vocal" class="size-3.5" />
                  Voix
                </button>
                <button type="button" :class="subtleButton" @click="addSound('file')">
                  <Icon name="lucide:file-audio" class="size-3.5" />
                  Fichier
                </button>
              </div>
            </div>
            <label :class="labelClass">
              Lumière
              <textarea
                v-model="panel.payload.lightCues"
                rows="3"
                :class="inputClass"
                placeholder="Ambiances, couleurs, changements…"
              />
            </label>

            <label :class="labelClass">
              Détails
              <textarea
                v-model="panel.payload.details"
                rows="3"
                :class="inputClass"
                placeholder="Informations complémentaires, demandes particulières, contexte…"
              />
            </label>

            <label :class="labelClass">
              Trigger warning
              <textarea
                v-model="panel.payload.triggerWarning"
                rows="3"
                :class="inputClass"
                placeholder="Sujets sensibles, accessibilité..."
              />
            </label>

          </div>

          <div v-else-if="panel.type === 'hosting'" class="mt-6 space-y-4">
            <label :class="labelClass">
              Notes
              <textarea
                v-model="panel.payload.notes"
                rows="8"
                :class="inputClass"
                placeholder="Texte de présentation, consignes, remerciements…"
              />
            </label>
          </div>

          <div v-else class="mt-6 space-y-4">
            <label :class="labelClass">
              Temps de la pause (en minutes)
              <input
                v-model="panel.payload.minutes"
                type="number"
                min="1"
                :class="inputClass"
                placeholder="Ex. 15"
              />
            </label>
          </div>

          <div class="mt-8 flex items-center justify-end gap-2 border-t border-white/10 pt-5">
            <button type="button" :class="secondaryButton" @click="cancelPanel">
              Annuler
            </button>
            <button
              type="button"
              :class="primaryButton"
              :disabled="savingPanel"
              @click="savePanel"
            >
              {{ savingPanel ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
          </div>
        </aside>
        </Transition>
      </div>
    </Transition>

    <Transition
      enter-active-class="transition duration-200"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-150"
      leave-to-class="translate-y-2 opacity-0"
    >
      <div
        v-if="toastMessage"
        class="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded bg-white px-4 py-2 text-sm text-[#0E0E10] shadow-xl"
      >
        {{ toastMessage }}
      </div>
    </Transition>
  </div>
</template>
