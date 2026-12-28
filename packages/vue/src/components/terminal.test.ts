import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import Terminal from './Terminal.vue'

interface MockTerminalInstance {
  write: ReturnType<typeof vi.fn>
  clear: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  loadAddon: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
  options: Record<string, unknown>
}

const terminalInstances: MockTerminalInstance[] = []

vi.mock('@xterm/xterm', () => ({
  Terminal: class MockTerminal {
    write = vi.fn()
    clear = vi.fn()
    dispose = vi.fn()
    loadAddon = vi.fn()
    open = vi.fn()
    options: Record<string, unknown>

    constructor(options: Record<string, unknown> = {}) {
      this.options = options
      terminalInstances.push(this)
    }
  },
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class MockFitAddon {
    fit = vi.fn()
  },
}))

vi.mock('@xterm/xterm/css/xterm.css', () => ({}))

describe('vue Terminal', () => {
  const originalResizeObserver = globalThis.ResizeObserver

  beforeEach(() => {
    terminalInstances.length = 0
    globalThis.ResizeObserver = class {
      observe = vi.fn()
      disconnect = vi.fn()
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver
  })

  it('flushes initial messages, handles 1,000-message rollover, clears on empty, updates theme in place, and disposes on unmount', async () => {
    const messages = ref([
      { type: 'stdout' as const, text: '\x1B[2A\x1B[2Kboot', timestamp: 1 },
    ])
    const theme = ref({ background: '#111111' })

    const container = document.createElement('div')
    const app = createApp({
      render: () => h(Terminal, { messages: messages.value, theme: theme.value }),
    })
    app.mount(container)
    for (let i = 0; i < 10 && terminalInstances.length === 0; i++) {
      await Promise.resolve()
      await nextTick()
    }

    expect(terminalInstances).toHaveLength(1)
    const term = terminalInstances[0]
    expect(term.write).toHaveBeenCalledTimes(1)
    expect(term.write).toHaveBeenCalledWith('boot')

    const batch = Array.from({ length: 1000 }, (_, i) => ({
      type: 'stdout' as const,
      text: `m-${i}`,
      timestamp: i + 10,
    }))
    messages.value = batch
    await nextTick()
    expect(term.write).toHaveBeenLastCalledWith('m-999')

    messages.value = [...batch, { type: 'stdout' as const, text: 'm-1000', timestamp: 2000 }].slice(-1000)
    await nextTick()
    expect(term.write).toHaveBeenLastCalledWith('m-1000')

    messages.value = []
    await nextTick()
    expect(term.clear).toHaveBeenCalled()

    messages.value = [{ type: 'stdout' as const, text: 'after-reset', timestamp: 3000 }]
    await nextTick()
    expect(term.write).toHaveBeenLastCalledWith('after-reset')

    theme.value = { background: '#222222' }
    await nextTick()
    expect(terminalInstances).toHaveLength(1)
    expect((term.options.theme as Record<string, string>).background).toBe('#222222')

    app.unmount()
    expect(term.dispose).toHaveBeenCalledTimes(1)
  })
})
