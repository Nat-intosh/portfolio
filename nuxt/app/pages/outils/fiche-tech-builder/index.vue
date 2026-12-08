<script setup lang="ts">
import {
  isFicheCreator,
  rememberFicheCreator,
} from '~/composables/useFicheSession'

useSeoMeta({
  title: 'Fiche technique builder — Nell Vandaele',
  description:
    'Créez et partagez une fiche technique pour votre évènement : infos générales, horaires, performances, hosting et pauses.',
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
    <section class="mx-auto max-w-6xl px-5 pb-24 pt-28 md:px-8 md:pt-36">
      <h1 class="font-mattone font-bold text-4xl md:text-6xl">Fiche tech builder</h1>
      <p class="mt-4 inline-block whitespace-nowrap rounded-lg bg-[#EDF77C] px-2 py-1.5 text-sm leading-none text-[#0E0E10]">Alpha</p>
      <p class="mt-4 max-w-xl text-lg leading-relaxed text-white">
        Un outil simple de création de fiche technique à destinations des organisateur∙ice∙s d’évènements avec options de partages et de collaborations.
      </p>
      <p class="mt-4 max-w-xl text-sm leading-relaxed text-white">
        <Icon name="lucide:triangle-exclamation-point" class="inline size-4" />
        Phase de test, le contenu n'est pour l'instant pas enregistré de manière sécurisée, ne comptez pas sur une quelconque fiabilité de l'outil pour le moment.
      </p>
      <h2 class="mt-16 font-mattone text-2xl md:text-3xl">On commence par où ?</h2>
      <div class="mt-10 grid gap-5 md:grid-cols-2">
        <button
          type="button"
          class="group rounded-lg bg-gradient-to-b from-[#6A4CF6] to-[#3F2D85] px-6 py-16 md:py-8 text-left text-white transition disabled:cursor-wait disabled:opacity-60"
          :disabled="creating"
          @click="startFromScratch"
        >
          <span class="block font-mattone text-2xl">Commencer de zéro</span>
          <span class="mt-2 block text-sm">
            Crée une nouvelle fiche et génère un lien de session.
          </span>
        </button>

        <div class="rounded-lg border border-white/2 bg-white/[0.04] px-6 py-16">
          <h2 class="font-mattone text-2xl">Reprendre une session</h2>
          <p class="mt-2 text-sm text-white">
            Ouvre le lien de session dans ton navigateur.
          </p>
          <!-- <div class="mt-4 flex flex-col gap-2 sm:flex-row">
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
          </div> -->
        </div>
      </div>

      <NuxtLink
        to="/outils/fiche-tech-builder/mes-fiches"
        class="mt-5 inline-flex items-center gap-2 text-sm text-white transition hover:text-[#F59BD3]"
      >
        Retrouver les fiches enregistrées dans ce navigateur
      </NuxtLink>

      <p v-if="error" class="mt-5 rounded border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">
        {{ error }}
      </p>

      <p class="mt-8 text-sm text-white/80">
        En appuyant sur un des boutons ci-dessus tu acceptes le traitement des données et l’utilisation des cookies nécessaires au bon fonctionnement de l’outil. J’adore les cookies hésitez pas à en mettre au catering.
      </p>
    </section>
  </main>
</template>
