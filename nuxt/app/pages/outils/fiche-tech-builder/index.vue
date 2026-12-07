<script setup lang="ts">
import {
  isFicheCreator,
  rememberFicheCreator,
} from '~/composables/useFicheSession'

useSeoMeta({
  title: 'Fiche technique — Nell Vandaele',
  description:
    'Créez et partagez une fiche technique de spectacle : infos générales, horaires, performances, hosting et pauses.',
})

const router = useRouter()
const creating = ref(false)
const resumeLink = ref('')
const error = ref('')

async function startFromScratch() {
  creating.value = true
  error.value = ''
  try {
    const { token } = await $fetch<{ token: string }>('/api/fiche/sessions', {
      method: 'POST',
    })
    rememberFicheCreator(token)
    await router.push(`/outils/fiche-tech-builder/s/${token}?mode=modifier`)
  } catch (err) {
    error.value = ficheApiError(err)
  } finally {
    creating.value = false
  }
}

async function resumeSession() {
  const match = resumeLink.value.match(/[A-Za-z0-9_-]{32}/)
  if (!match) {
    error.value = 'Colle un lien de session valide pour reprendre une fiche.'
    return
  }
  error.value = ''
  const token = match[0]
  const suffix = isFicheCreator(token) ? '?mode=modifier' : ''
  await router.push(`/outils/fiche-tech-builder/s/${token}${suffix}`)
}
</script>

<template>
  <main class="bg-[#0E0E10] font-porpora text-white">
    <section class="mx-auto max-w-5xl px-5 pb-24 pt-28 md:px-8 md:pt-36">
      <p class="text-sm uppercase tracking-[0.2em] text-[#C47CF7]">Outil</p>
      <h1 class="mt-4 font-mattone text-4xl md:text-6xl">Fiche technique</h1>
      <p class="mt-5 max-w-2xl text-lg leading-relaxed text-white/75">
        Préparez la fiche technique de votre événement, ajoutez les performances,
        hostings et pauses, puis partagez un lien unique avec les artistes.
      </p>

      <div class="mt-10 grid gap-5 md:grid-cols-2">
        <button
          type="button"
          class="group rounded-lg border border-[#C47CF7]/40 bg-[#C47CF7] px-6 py-8 text-left text-[#0E0E10] transition hover:bg-[#F59BD3] disabled:cursor-wait disabled:opacity-60"
          :disabled="creating"
          @click="startFromScratch"
        >
          <Icon name="lucide:sparkles" class="size-7" />
          <span class="mt-4 block font-mattone text-2xl">Commencer de zéro</span>
          <span class="mt-2 block text-sm opacity-80">
            Crée une nouvelle fiche et génère un lien de session.
          </span>
        </button>

        <div class="rounded-lg border border-white/15 bg-white/[0.04] px-6 py-8">
          <Icon name="lucide:link" class="size-7 text-[#C47CF7]" />
          <h2 class="mt-4 font-mattone text-2xl">Reprendre une session</h2>
          <p class="mt-2 text-sm text-white/65">
            Colle le lien que tu as enregistré.
          </p>
          <div class="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              v-model="resumeLink"
              type="text"
              placeholder="https://nellvand.fr/outils/fiche-tech-builder/s/..."
              class="min-w-0 flex-1 rounded border border-white/20 bg-[#151517] px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/30 focus:border-[#C47CF7]"
              @keydown.enter="resumeSession"
            />
            <button
              type="button"
              class="rounded bg-white px-4 py-2 text-sm font-medium text-[#0E0E10] transition hover:bg-[#F59BD3]"
              @click="resumeSession"
            >
              Ouvrir
            </button>
          </div>
        </div>
      </div>

      <p v-if="error" class="mt-5 rounded border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">
        {{ error }}
      </p>

      <p class="mt-8 text-sm text-white/45">
        Le lien de session permet à toute personne qui le possède de modifier la fiche.
        Garde-le dans un endroit sûr.
      </p>
    </section>
  </main>
</template>
