import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Terminal } from './Terminal'

const terminalInstances: Array<{
  write: ReturnType<typeof vi.fn>
  clear: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  loadAddon: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
  options: Record<string, unknown>
}> = []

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

describe('terminal', () => {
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

  it('continues rendering past 1,000 capped messages and clears on empty array', async () => {
    let msgs = Array.from({ length: 1000 }, (_, i) => ({
      type: 'stdout' as const,
      text: `msg-${i}`,
      timestamp: i,
    }))

    const { rerender, unmount } = render(<Terminal messages={msgs} />)
    await waitFor(() => expect(terminalInstances).toHaveLength(1))
    const term = terminalInstances[0]
    expect(term.write).toHaveBeenCalledTimes(1000)

    msgs = [...msgs, { type: 'stdout' as const, text: 'msg-1000', timestamp: 1000 }].slice(-1000)
    rerender(<Terminal messages={msgs} />)
    expect(term.write).toHaveBeenCalledTimes(1001)
    expect(term.write).toHaveBeenLastCalledWith('msg-1000')

    msgs = [...msgs, { type: 'stdout' as const, text: 'msg-1001', timestamp: 1001 }].slice(-1000)
    rerender(<Terminal messages={msgs} />)
    expect(term.write).toHaveBeenCalledTimes(1002)
    expect(term.write).toHaveBeenLastCalledWith('msg-1001')

    rerender(<Terminal messages={[]} />)
    expect(term.clear).toHaveBeenCalledTimes(1)

    rerender(<Terminal messages={[{ type: 'stdout', text: 'after-clear', timestamp: 2000 }]} />)
    expect(term.write).toHaveBeenLastCalledWith('after-clear')

    unmount()
    expect(term.dispose).toHaveBeenCalledTimes(1)
  })

  it('updates theme in place without recreating the xterm instance and strips ANSI cursor controls', async () => {
    const messages = [{ type: 'stdout' as const, text: '\x1B[2A\x1B[2Kready', timestamp: 1 }]
    const { rerender } = render(<Terminal messages={messages} theme={{ background: '#111111' }} />)

    await waitFor(() => expect(terminalInstances).toHaveLength(1))
    const term = terminalInstances[0]
    expect(term.write).toHaveBeenCalledWith('ready')

    rerender(<Terminal messages={messages} theme={{ background: '#222222' }} />)
    expect(terminalInstances).toHaveLength(1)
    expect(term.dispose).not.toHaveBeenCalled()
    expect((term.options.theme as Record<string, string>).background).toBe('#222222')
  })
})
