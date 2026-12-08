export type FicheSectionName = 'general' | 'schedule' | 'details'
export type FicheBlockType = 'performance' | 'hosting' | 'pause'

export interface FicheSections {
  general: Record<string, string>
  schedule: Record<string, string>
  details: Record<string, string>
}

export interface FicheBlock {
  id: string
  type: FicheBlockType
  position: number
  payload: Record<string, string>
  revision: number
}

export interface FicheFile {
  id: string
  name: string
  mime: string
  size: number
  url: string
}

export type FicheSoundKind = 'instrument' | 'voice' | 'file'

export interface FicheCue {
  id: string
  time: string
  label: string
}

export interface FicheSoundItem {
  id: string
  kind: FicheSoundKind
  text: string
  launch: string
  file: FicheFile | null
  cues: FicheCue[]
}

export interface FicheSession {
  token: string
  sections: FicheSections
  sectionsRevision: number
  blocks: FicheBlock[]
  blocksRevision: number
  createdAt: string
  updatedAt: string
}

export function ficheApiError(error: unknown) {
  const candidate = error as {
    data?: { statusMessage?: string; message?: string }
    statusMessage?: string
    message?: string
  }
  return (
    candidate?.data?.message ||
    candidate?.data?.statusMessage ||
    candidate?.statusMessage ||
    candidate?.message ||
    'Une erreur est survenue.'
  )
}

export function ficheApiStatus(error: unknown) {
  const candidate = error as {
    data?: { statusCode?: number }
    statusCode?: number
    status?: number
  }
  return candidate?.data?.statusCode ?? candidate?.statusCode ?? candidate?.status
}

export function isFicheConflict(error: unknown) {
  return ficheApiStatus(error) === 409
}

const CREATOR_TOKENS_KEY = 'fiche-tech-creator-tokens'
const ONBOARDED_TOKENS_KEY = 'fiche-tech-onboarded-tokens'

function readTokenList(key: string) {
  if (typeof window === 'undefined') return [] as string[]
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function writeTokenList(key: string, tokens: string[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(tokens.slice(-100)))
  } catch {
    // Storage can be unavailable in private browsing; the feature is best-effort.
  }
}

export function rememberFicheCreator(token: string) {
  const tokens = readTokenList(CREATOR_TOKENS_KEY)
  if (!tokens.includes(token)) writeTokenList(CREATOR_TOKENS_KEY, [...tokens, token])
}

export function isFicheCreator(token: string) {
  return readTokenList(CREATOR_TOKENS_KEY).includes(token)
}

export function getFicheCreatorTokens() {
  return readTokenList(CREATOR_TOKENS_KEY)
}

export function forgetFicheCreator(token: string) {
  const tokens = readTokenList(CREATOR_TOKENS_KEY)
  writeTokenList(
    CREATOR_TOKENS_KEY,
    tokens.filter((item) => item !== token),
  )
}

export function dismissFicheOnboarding(token: string) {
  const tokens = readTokenList(ONBOARDED_TOKENS_KEY)
  if (!tokens.includes(token)) writeTokenList(ONBOARDED_TOKENS_KEY, [...tokens, token])
}

export function hasDismissedFicheOnboarding(token: string) {
  return readTokenList(ONBOARDED_TOKENS_KEY).includes(token)
}

export function useFicheSession(token: string, options: { poll?: boolean } = {}) {
  const session = ref<FicheSession | null>(null)
  const loading = ref(true)
  const error = ref('')
  const lastError = ref('')
  const dirtySections = ref<Set<FicheSectionName>>(new Set())
  const editingBlockId = ref<string | null>(null)

  let pollTimer: ReturnType<typeof setInterval> | null = null

  const endpoint = computed(() => `/api/fiche/sessions/${encodeURIComponent(token)}`)

  function mergeRemote(remote: FicheSession) {
    if (!session.value) {
      session.value = remote
      return
    }

    const local = session.value

    if (remote.sectionsRevision > local.sectionsRevision) {
      for (const name of ['general', 'schedule', 'details'] as FicheSectionName[]) {
        if (!dirtySections.value.has(name)) {
          local.sections[name] = remote.sections[name]
        }
      }
      local.sectionsRevision = remote.sectionsRevision
    }

    if (remote.blocksRevision > local.blocksRevision) {
      const editingId = editingBlockId.value
      const localEditing = editingId
        ? local.blocks.find((block) => block.id === editingId)
        : null

      local.blocks = remote.blocks.map((block) =>
        editingId && block.id === editingId && localEditing ? localEditing : block,
      )
      local.blocksRevision = remote.blocksRevision
    }
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      session.value = await $fetch<FicheSession>(endpoint.value)
    } catch (err) {
      error.value = ficheApiError(err)
    } finally {
      loading.value = false
    }
  }

  async function refreshSilently() {
    if (!session.value) return
    try {
      const remote = await $fetch<FicheSession>(endpoint.value)
      mergeRemote(remote)
    } catch {
      // Polling is best-effort; explicit saves surface their own errors.
    }
  }

  async function saveSection(section: FicheSectionName, data: Record<string, string>) {
    if (!session.value) return
    try {
      const result = await $fetch<{
        sections: FicheSections
        sectionsRevision: number
      }>(`${endpoint.value}/sections`, {
        method: 'PATCH',
        body: {
          section,
          data,
          revision: session.value.sectionsRevision,
        },
      })
      session.value.sections = result.sections
      session.value.sectionsRevision = result.sectionsRevision
      lastError.value = ''
    } catch (err) {
      lastError.value = ficheApiError(err)
      throw err
    }
  }

  async function addBlock(type: FicheBlockType, payload: Record<string, string> = {}) {
    if (!session.value) throw new Error('Session non chargée')
    const result = await $fetch<{
      block: FicheBlock
      blocks: FicheBlock[]
      blocksRevision: number
    }>(`${endpoint.value}/blocks`, {
      method: 'POST',
      body: { type, payload },
    })
    session.value.blocks = result.blocks
    session.value.blocksRevision = result.blocksRevision
    lastError.value = ''
    return result.block
  }

  async function updateBlock(id: string, payload: Record<string, string>, revision: number) {
    if (!session.value) throw new Error('Session non chargée')
    const result = await $fetch<{ block: FicheBlock; blocksRevision: number }>(
      `${endpoint.value}/blocks/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: { payload, revision },
      },
    )
    const index = session.value.blocks.findIndex((block) => block.id === id)
    if (index !== -1) session.value.blocks[index] = result.block
    session.value.blocksRevision = result.blocksRevision
    lastError.value = ''
    return result.block
  }

  async function deleteBlock(id: string, revision: number) {
    if (!session.value) throw new Error('Session non chargée')
    const result = await $fetch<{
      blocks: FicheBlock[]
      blocksRevision: number
    }>(`${endpoint.value}/blocks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: { revision },
    })
    session.value.blocks = result.blocks
    session.value.blocksRevision = result.blocksRevision
    lastError.value = ''
  }

  async function reorderBlocks(ids: string[]) {
    if (!session.value) throw new Error('Session non chargée')
    const result = await $fetch<{
      blocks: FicheBlock[]
      blocksRevision: number
    }>(`${endpoint.value}/blocks/order`, {
      method: 'POST',
      body: { ids, revision: session.value.blocksRevision },
    })
    session.value.blocks = result.blocks
    session.value.blocksRevision = result.blocksRevision
    lastError.value = ''
  }

  async function uploadFile(file: File) {
    const body = new FormData()
    body.append('file', file)
    const result = await $fetch<{ file: FicheFile }>(`${endpoint.value}/files`, {
      method: 'POST',
      body,
    })
    return result.file
  }

  async function deleteFile(id: string) {
    await $fetch(`${endpoint.value}/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  }

  onMounted(() => {
    load()
    if (options.poll !== false) {
      pollTimer = setInterval(refreshSilently, 5000)
    }
  })

  onBeforeUnmount(() => {
    if (pollTimer) clearInterval(pollTimer)
  })

  return {
    session,
    loading,
    error,
    lastError,
    dirtySections,
    editingBlockId,
    load,
    refreshSilently,
    saveSection,
    addBlock,
    updateBlock,
    deleteBlock,
    reorderBlocks,
    uploadFile,
    deleteFile,
  }
}
