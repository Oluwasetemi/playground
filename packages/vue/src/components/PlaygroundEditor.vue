<script setup lang="ts">
import type { PlaygroundEngine } from '@setemiojo/playground-core'
import { useStore } from '@nanostores/vue'
import { $error } from '@setemiojo/playground-core'
import { computed, ref, watch } from 'vue'
import { usePlaygroundContext } from '../context/PlaygroundContext'

const { engine, status, template } = usePlaygroundContext()
const error = useStore($error)
const containerRef = ref<HTMLDivElement | null>(null)
const mountedEngine = ref<PlaygroundEngine | null>(null)
const hasBeenReady = ref(false)

watch(status, (next) => {
  if (next === 'ready')
    hasBeenReady.value = true
})

watch(
  [containerRef, engine, status],
  ([container, eng, s]) => {
    if (container && eng && s === 'ready' && mountedEngine.value !== eng) {
      mountedEngine.value = eng
      eng.mountEditor(container).catch((err: Error) => {
        console.error('Failed to mount editor:', err)
        mountedEngine.value = null
      })
    }
  },
  { flush: 'post' },
)

// In templates, refs are auto-unwrapped — no .value needed in <template> blocks
const isSwitching = computed(() => status.value === 'initializing' || status.value === 'installing')

const switchingLabel = computed(() =>
  status.value === 'installing'
    ? `Installing ${template.value?.name ?? ''} dependencies…`
    : hasBeenReady.value
      ? `Switching to ${template.value?.name ?? ''}…`
      : `Loading ${template.value?.name ?? 'playground'}…`,
)
</script>

<template>
  <div class="playground-editor">
    <div ref="containerRef" class="editor-container" />
    <div
      v-if="isSwitching"
      class="editor-switching-overlay"
      :aria-label="switchingLabel"
      aria-live="polite"
    >
      <div class="editor-switching-card">
        <span class="editor-switching-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 2H3v16h5v4l4-4h5l4-4V2zM11 11V7M15 11V7" />
          </svg>
        </span>
        <span class="editor-switching-label">{{ switchingLabel }}</span>
        <span class="editor-switching-dots"><span /><span /><span /></span>
      </div>
    </div>
    <div
      v-if="status === 'error'"
      class="editor-switching-overlay"
      role="alert"
    >
      <div class="editor-switching-card">
        <span class="editor-switching-label">{{ error?.message || 'Failed to load playground' }}</span>
      </div>
    </div>
  </div>
</template>
