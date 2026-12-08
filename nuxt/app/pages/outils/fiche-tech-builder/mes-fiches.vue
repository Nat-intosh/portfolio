<script setup lang="ts">
import {
  ficheApiError,
  forgetFicheCreator,
  getFicheCreatorTokens,
} from '~/composables/useFicheSession'
import type { FicheSession } from '~/composables/useFicheSession'

useSeoMeta({
  title: 'Mes fiches techniques — Nell Vandaele',
  robots: 'noindex, nofollow',
})

interface FicheListItem {
  token: string
  session: FicheSession | null
  error: string
  title: string
  subtitle: string
  performanceCount: number
  updatedAt: string
  sortDate: string
}

const loading = ref(true)
const items = ref<FicheListItem[]>([])
const origin = ref('')
const toastMessage = ref('')
let toastTimer: ReturnType<typeof setTimeout> | null = null

function notify(message: string) {
  toastMessage.value = message
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
  }, 2600)
}

function fichePath(token: string, mode?: string) {
  const suffix = mode ? `?mode=${mode}` : ''
  return `/outils/fiche-tech-builder/s/${token}${suffix}`
}

function publicUrl(token: string) {
  return `${origin.value}${fichePath(token)}`
}

function pdfUrl(token: string) {
  return `/api/fiche/sessions/${token}/pdf`
}

function formatDate(value: string) {
  if (!value) return ''
  const [year, month, day] = value.split('-')
  return year && month && day ? `${day}/${month}/${year}` : value
}

function formatUpdated(value: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function titleOf(session: FicheSession) {
  return (
    session.sections.general.event ||
    session.sections.general.collective ||
    'Fiche sans titre'
  )
}

function subtitleOf(session: FicheSession) {
  const general = session.sections.general
  const title = titleOf(session)
  return [
    general.collective && general.collective !== title ? general.collective : '',
    general.venue,
    formatDate(general.date),
  ]
    .filter(Boolean)
    .join(' · ')
}

async function loadFiches() {
  loading.value = true
  origin.value = window.location.origin

  const tokens = getFicheCreatorTokens()
  const loaded = await Promise.all(
    tokens.map(async (token): Promise<FicheListItem> => {
      try {
        const session = await $fetch<FicheSession>(`/api/fiche/sessions/${token}`)
        return {
          token,
          session,
          error: '',
          title: titleOf(session),
          subtitle: subtitleOf(session),
          performanceCount: session.blocks.filter((block) => block.type === 'performance')
            .length,
          updatedAt: formatUpdated(session.updatedAt),
          sortDate: session.updatedAt || session.createdAt || '',
        }
      } catch (error) {
        return {
          token,
          session: null,
          error: ficheApiError(error),
          title: 'Fiche indisponible',
          subtitle: '',
          performanceCount: 0,
          updatedAt: '',
          sortDate: '',
        }
      }
    }),
  )

  items.value = loaded.sort((a, b) => b.sortDate.localeCompare(a.sortDate))
  loading.value = false
}

function forget(token: string) {
  forgetFicheCreator(token)
  items.value = items.value.filter((item) => item.token !== token)
  notify('Fiche retirée de cette liste.')
}

async function copyLink(token: string) {
  const url = publicUrl(token)
  try {
    await navigator.clipboard.writeText(url)
    notify('Lien public copié.')
    return
  } catch {
    // Clipboard API can be unavailable outside HTTPS or in restricted browsers.
  }

  const textarea = document.createElement('textarea')
  textarea.value = url
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    const copied = document.execCommand('copy')
    notify(copied ? 'Lien public copié.' : `Lien : ${url}`)
  } catch {
    notify(`Lien : ${url}`)
  } finally {
    document.body.removeChild(textarea)
  }
}

onMounted(loadFiches)

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <main class="min-h-screen bg-[#0E0E10] font-porpora text-white">
    <section class="mx-auto max-w-6xl px-5 pb-24 pt-28 md:px-8 md:pt-36">
      <div class="flex flex-wrap items-end justify-between gap-5">
        <div>
          <NuxtLink
            to="/outils/fiche-tech-builder"
            class="inline-flex items-center gap-1.5 text-sm text-white/50 transition hover:text-[#F59BD3]"
          >
            <Icon name="lucide:arrow-left" class="size-4" />
            Fiche tech builder
          </NuxtLink>
          <h1 class="mt-4 font-mattone font-bold text-4xl md:text-6xl">Mes fiches</h1>
          <p class="mt-4 max-w-2xl text-base leading-relaxed text-white/70">
            Les fiches créées depuis ce navigateur, avec leurs liens publics, technicien et PDF. <br> 
            Cette liste est stockée uniquement dans ce navigateur (localStorage). Si tu vides les données
        du site ou changes d’appareil, elle disparaît. Les fiches restent accessibles via leurs liens
        tant qu’elles existent côté serveur.
          </p>
        </div>

      </div>

      <div
        v-if="loading"
        class="mt-12 flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-5 py-6 text-sm text-white/55"
      >
        <Icon name="lucide:loader-circle" class="size-4 animate-spin" />
        Chargement des fiches…
      </div>

      <div
        v-else-if="!items.length"
        class="mt-12 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-14 text-center"
      >
        <Icon name="lucide:file-stack" class="mx-auto size-10 text-white/25" />
        <h2 class="mt-4 font-mattone text-2xl">Aucune fiche enregistrée dans ce navigateur</h2>
        <p class="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-white/55">
          Crée une fiche depuis le builder et elle apparaîtra automatiquement ici.
        </p>
        <NuxtLink
          to="/outils/fiche-tech-builder"
          class="mt-6 inline-flex items-center gap-2 rounded bg-white px-4 py-2 text-sm font-medium text-[#0E0E10] transition hover:bg-[#F59BD3]"
        >
          Créer une fiche
          <Icon name="lucide:arrow-right" class="size-4" />
        </NuxtLink>
      </div>

      <div v-else class="mt-12 grid gap-5 md:grid-cols-2">
        <article
          v-for="item in items"
          :key="item.token"
          class="flex min-h-64 flex-col rounded-xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-white/20"
        >
          <template v-if="item.session">
            <div class="min-w-0">
              <p class="text-[11px] text-white">
                {{ item.performanceCount }}
                performance{{ item.performanceCount > 1 ? 's' : '' }}
              </p>
              <h2 class="mt-2 truncate font-mattone text-2xl">{{ item.title }}</h2>
              <p v-if="item.subtitle" class="mt-1 text-sm text-white">
                {{ item.subtitle }}
              </p>
            </div>

            <p v-if="item.updatedAt" class="mt-4 text-xs text-white/35">
              Modifiée le {{ item.updatedAt }}
            </p>

            <div class="mt-5 flex flex-wrap gap-2">
              <NuxtLink
                :to="fichePath(item.token, 'modifier')"
                class="inline-flex items-center gap-1.5 rounded bg-white px-3 py-2 text-xs font-medium text-[#0E0E10] transition hover:bg-[#F59BD3]"
              >
                <Icon name="lucide:pencil" class="size-3.5" />
                Modifier
              </NuxtLink>
              <a
                :href="pdfUrl(item.token)"
                class="inline-flex items-center gap-1.5 rounded border border-white/15 px-3 py-2 text-xs text-white/75 transition hover:border-white/35 hover:text-white"
              >
                <Icon name="lucide:download" class="size-3.5" />
                PDF
              </a>
              <NuxtLink
                :to="fichePath(item.token)"
                class="inline-flex items-center gap-1.5 rounded border border-white/15 px-3 py-2 text-xs text-white/75 transition hover:border-white/35 hover:text-white"
              >
                <Icon name="lucide:eye" class="size-3.5" />
                Aperçu
              </NuxtLink>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded border border-white/15 px-3 py-2 text-xs text-white/75 transition hover:border-white/35 hover:text-white"
                @click="copyLink(item.token)"
              >
                <Icon name="lucide:copy" class="size-3.5" />
                Copier le lien
              </button>
            </div>
          </template>

          <template v-else>
            <p class="text-[11px] uppercase tracking-[0.14em] text-red-300/70">
              Session indisponible
            </p>
            <h2 class="mt-2 font-mattone text-2xl">{{ item.title }}</h2>
            <p class="mt-2 text-sm leading-relaxed text-white/55">{{ item.error }}</p>
            <code class="mt-3 break-all text-[11px] text-white/30">{{ item.token }}</code>
            <div class="mt-auto border-t border-white/10 pt-4">
              <button
                type="button"
                title="Retire seulement cette fiche de la liste locale"
                class="text-xs text-white/35 transition hover:text-red-200"
                @click="forget(item.token)"
              >
                Retirer de la liste
              </button>
            </div>
          </template>
        </article>
      </div>

      <p class="mt-10 max-w-2xl text-xs leading-relaxed text-white/35">
        Cette liste est stockée uniquement dans ce navigateur (localStorage). Si tu vides les données
        du site ou changes d’appareil, elle disparaît. Les fiches restent accessibles via leurs liens
        tant qu’elles existent côté serveur.
      </p>
    </section>

    <Transition
      enter-active-class="transition duration-200"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-150"
      leave-to-class="translate-y-2 opacity-0"
    >
      <div
        v-if="toastMessage"
        class="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded bg-white px-4 py-2 text-sm text-[#0E0E10] shadow-xl"
        role="status"
      >
        {{ toastMessage }}
      </div>
    </Transition>
  </main>
</template>
