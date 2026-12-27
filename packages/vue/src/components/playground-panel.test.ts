import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref, shallowRef } from 'vue'
import { providePlaygroundStable, providePlaygroundVolatile } from '../context/PlaygroundContext'
import PlaygroundPanel from './PlaygroundPanel.vue'

vi.mock('./Terminal.vue', () => ({
  default: {
    name: 'Terminal',
    render: () => h('div', { class: 'mock-terminal' }),
  },
}))

function mountPanel(options?: {
  defaultTab?: 'result' | 'console' | 'terminal'
  status?: 'initializing' | 'installing' | 'ready' | 'error'
  previewUrl?: string | null
}) {
  const mountPreview = vi.fn()
  const engine = shallowRef({ mountPreview } as never)
  const status = ref(options?.status ?? 'ready')
  const files = ref([])
  const previewUrl = ref<string | null>(options?.previewUrl ?? null)
  const showLineNumbers = ref(true)
  const consoleMessages = ref([])
  const terminalMessages = ref([])
  const template = ref(null)

  const container = document.createElement('div')
  document.body.appendChild(container)
  const app = createApp({
    setup() {
      providePlaygroundStable({
        updateFile: async () => {},
        openFile: async () => {},
        saveSnapshot: async () => {},
        toggleLineNumbers: () => {},
        formatCode: async () => {},
        resetCode: async () => {},
        openInStackBlitz: async () => {},
        clearConsole: () => {},
        clearTerminal: () => {},
        hiddenFiles: computed(() => []),
      })
      providePlaygroundVolatile({
        engine,
        status,
        files,
        previewUrl,
        showLineNumbers,
        consoleMessages,
        terminalMessages,
        template,
      })
      return () => h(PlaygroundPanel, { defaultTab: options?.defaultTab })
    },
  })

  app.mount(container)
  return {
    container,
    mountPreview,
    unmount: () => {
      app.unmount()
      container.remove()
    },
  }
}

describe('vue PlaygroundPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('honors defaultTab and exposes ARIA tab semantics', async () => {
    const { container, unmount } = mountPanel({ defaultTab: 'console' })
    await nextTick()

    const tabs = Array.from(container.querySelectorAll('[role="tab"]'))
    expect(tabs).toHaveLength(3)
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(tabs[0].getAttribute('aria-selected')).toBe('false')
    unmount()
  })

  it('mounts preexisting previewUrl immediately and blocks unsafe URLs', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { container, mountPreview, unmount } = mountPanel({
      status: 'ready',
      previewUrl: 'https://preview.local:5173/',
    })
    await nextTick()

    expect(mountPreview).toHaveBeenCalledTimes(1)

    const input = container.querySelector('.panel-url-input') as HTMLInputElement
    const form = container.querySelector('.panel-url-form') as HTMLFormElement
    const iframe = container.querySelector('.playground-panel-iframe') as HTMLIFrameElement
    const initialSrc = iframe.src

    input.value = 'javascript:alert(1)'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    form.dispatchEvent(new Event('submit'))
    await nextTick()
    expect(iframe.src).toBe(initialSrc)

    const openBtn = container.querySelector('[aria-label="Open in new tab"]') as HTMLButtonElement
    openBtn.click()
    expect(openSpy).not.toHaveBeenCalled()

    input.value = 'https://safe.example/page'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    openBtn.click()
    expect(openSpy).toHaveBeenCalledWith('https://safe.example/page', '_blank', 'noopener,noreferrer')
    unmount()
  })

  it('shows waiting state when ready without a previewUrl yet', async () => {
    const { container, unmount } = mountPanel({ status: 'ready', previewUrl: null })
    await nextTick()

    expect(container.textContent).toContain('Waiting for dev server…')
    unmount()
  })
})
