<script setup lang="ts">
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal as XTerm } from '@xterm/xterm'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import '@xterm/xterm/css/xterm.css'

interface TerminalMessage {
  type: 'stdout' | 'stderr'
  text: string
  timestamp: number
}

const props = withDefaults(defineProps<{
  messages?: TerminalMessage[]
  className?: string
  theme?: {
    background?: string
    foreground?: string
    cursor?: string
    cursorAccent?: string
    selectionBackground?: string
  }
  fontFamily?: string
  fontSize?: number
  lineHeight?: number
}>(), {
  messages: () => [],
  className: '',
  fontFamily: 'Menlo, Monaco, "Courier New", monospace',
  fontSize: 13,
  lineHeight: 1.4,
})

const DEFAULT_THEME = {
  background: '#1e1e1e',
  foreground: '#d4d4d4',
  cursor: '#d4d4d4',
  cursorAccent: '#1e1e1e',
  selectionBackground: '#264f78',
  black: '#1e1e1e',
  red: '#f48771',
  green: '#50fa7b',
  yellow: '#f1fa8c',
  blue: '#6272a4',
  magenta: '#ff79c6',
  cyan: '#8be9fd',
  white: '#f8f8f2',
  brightBlack: '#6272a4',
  brightRed: '#ff5555',
  brightGreen: '#69ff94',
  brightYellow: '#ffffa5',
  brightBlue: '#d6acff',
  brightMagenta: '#ff92df',
  brightCyan: '#a4ffff',
  brightWhite: '#ffffff',
}

/* eslint-disable no-control-regex */
function stripCursorControls(data: string): string {
  return data
    .replace(/\x1B\[\d*[A-D]/g, '')
    .replace(/\x1B\[\d*(?:;\d*)?[Hf]/g, '')
    .replace(/\x1B\[\d*[JK]/g, '')
    .replace(/\x1B\[\d*[ST]/g, '')
    .replace(/\x1B\[\?\d+[hl]/g, '')
    .replace(/\x1B[78]/g, '')
    .replace(/\x1B\[[su]/g, '')
}
/* eslint-enable no-control-regex */

const containerRef = ref<HTMLDivElement | null>(null)
let terminal: XTerm | null = null
let fitAddon: FitAddon | null = null
let observer: ResizeObserver | null = null
let lastMessageRef: TerminalMessage | null = null
let rafId: number | null = null
let unmounted = false

function handleResize() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
  }
  rafId = requestAnimationFrame(() => {
    rafId = null
    try {
      fitAddon?.fit()
    }
    catch { /* disposed */ }
  })
}

function flushMessages(messages: TerminalMessage[]) {
  if (!terminal)
    return

  if (messages.length === 0) {
    terminal.clear()
    lastMessageRef = null
    return
  }

  let newMsgs = messages
  if (lastMessageRef !== null) {
    const lastIndex = messages.lastIndexOf(lastMessageRef)
    if (lastIndex !== -1) {
      newMsgs = messages.slice(lastIndex + 1)
    }
    else {
      terminal.clear()
    }
  }

  for (const msg of newMsgs) {
    terminal.write(stripCursorControls(msg.text))
  }

  lastMessageRef = messages[messages.length - 1]
  handleResize()
}

onMounted(async () => {
  if (!containerRef.value)
    return

  let loaded: [{ Terminal: typeof XTerm }, { FitAddon: typeof FitAddon }]
  try {
    loaded = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
    ])
  }
  catch (err) {
    if (!unmounted) {
      console.error('Failed to load terminal:', err)
    }
    return
  }

  if (unmounted || !containerRef.value)
    return

  const [{ Terminal: XTermCtor }, { FitAddon: FitAddonCtor }] = loaded

  terminal = new XTermCtor({
    theme: { ...DEFAULT_THEME, ...props.theme },
    fontFamily: props.fontFamily,
    fontSize: props.fontSize,
    lineHeight: props.lineHeight,
    cursorBlink: false,
    cursorStyle: 'block',
    disableStdin: true,
    convertEol: true,
    scrollback: 5000,
  })

  fitAddon = new FitAddonCtor()
  terminal.loadAddon(fitAddon)
  terminal.open(containerRef.value)

  lastMessageRef = null
  flushMessages(props.messages)

  window.addEventListener('resize', handleResize)

  observer = new ResizeObserver(handleResize)
  observer.observe(containerRef.value)
})

onUnmounted(() => {
  unmounted = true
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  window.removeEventListener('resize', handleResize)
  observer?.disconnect()
  observer = null
  terminal?.dispose()
  terminal = null
  fitAddon = null
  lastMessageRef = null
})

watch(
  () => props.messages,
  (messages) => {
    flushMessages(messages)
  },
)

watch(
  () => props.theme,
  (theme) => {
    if (terminal) {
      terminal.options.theme = { ...DEFAULT_THEME, ...theme }
    }
  },
)
</script>

<template>
  <div
    ref="containerRef"
    class="playground-terminal-container"
    :class="className"
    style="width:100%;height:100%;overflow:hidden"
  />
</template>
