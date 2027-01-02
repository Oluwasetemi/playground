import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AssembleSection } from './assemble-section'
import { HeroPrototype } from './hero-prototype'

const mockState = vi.hoisted(() => ({
  triggerLive: null as null | (() => void),
  consoleMessages: [] as Array<{ type: string, text: string, timestamp: number }>,
  fakeFrame: null as HTMLIFrameElement | null,
  emitFileChange: null as null | ((path: string, content: string) => void),
}))

vi.mock('./live-workspace', () => ({
  preboot: vi.fn(async () => {}),
  LiveWorkspace: ({ onLive, onClose }: { onLive: () => void, onClose: () => void }) => {
    mockState.triggerLive = onLive
    return (
      <div className="workspace">
        <button type="button" data-close onClick={onClose}>Back to the page</button>
        <div className="slot" data-slot />
        <textarea aria-label="Mock editor" />
      </div>
    )
  },
}))

vi.mock('@setemiojo/playground-core', () => ({
  EventEmitter: class {
    on(event: string, handler: (path: string, content: string) => void) {
      if (event === 'file:change')
        mockState.emitFileChange = handler
      return () => {
        if (mockState.emitFileChange === handler)
          mockState.emitFileChange = null
      }
    }
  },
  CodeMirrorEditor: class {
    async initialize() {}
    async openFile() {}
  },
}))

vi.mock('@setemiojo/playground-react', async () => {
  const React = await import('react')
  const PlaygroundStableContext = React.createContext<unknown>(null)
  const PlaygroundVolatileContext = React.createContext<unknown>(null)
  return {
    PlaygroundStableContext,
    PlaygroundVolatileContext,
    PlaygroundFileTree: () => <div>FileTree</div>,
    PlaygroundEditor: () => <div>Editor</div>,
    PlaygroundPanel: () => {
      const volatile = React.useContext(PlaygroundVolatileContext) as {
        engine: { mountPreview: (el: HTMLIFrameElement) => void }
        consoleMessages: Array<{ type: string, text: string, timestamp: number }>
      } | null
      const ref = React.useRef<HTMLIFrameElement>(null)
      const engine = volatile?.engine
      React.useEffect(() => {
        if (ref.current && engine) {
          mockState.fakeFrame = ref.current
          engine.mountPreview(ref.current)
        }
      }, [engine])
      mockState.consoleMessages = volatile?.consoleMessages ?? []
      return (
        <div>
          <iframe ref={ref} title="Sample preview" />
          <ul>
            {(volatile?.consoleMessages ?? []).map((msg, i) => (
              <li key={i} data-type={msg.type}>{msg.text}</li>
            ))}
          </ul>
        </div>
      )
    },
  }
})

describe('heroPrototype and AssembleSection', () => {
  const originalMatchMedia = window.matchMedia
  const originalIntersectionObserver = globalThis.IntersectionObserver
  const originalScrollTo = window.scrollTo

  beforeEach(() => {
    mockState.triggerLive = null
    mockState.consoleMessages = []
    mockState.fakeFrame = null
    mockState.emitFileChange = null

    window.scrollTo = vi.fn()
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
    globalThis.IntersectionObserver = class {
      observe = vi.fn()
      disconnect = vi.fn()
      unobserve = vi.fn()
    } as unknown as typeof IntersectionObserver

    if (!document.querySelector('meta[name="color-scheme"]')) {
      const meta = document.createElement('meta')
      meta.name = 'color-scheme'
      meta.content = 'light'
      document.head.appendChild(meta)
    }
  })

  afterEach(() => {
    window.matchMedia = originalMatchMedia
    globalThis.IntersectionObserver = originalIntersectionObserver
    window.scrollTo = originalScrollTo
    vi.restoreAllMocks()
  })

  it('keeps focus inside the editor when live turns true while workspace is open', async () => {
    render(
      <HeroPrototype source={{ jsx: 'const headline = "Hi"', css: '' }}>
        <section>Below the fold</section>
      </HeroPrototype>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Edit this page' }))
    const editor = await screen.findByLabelText('Mock editor')
    editor.focus()
    expect(document.activeElement).toBe(editor)

    await act(async () => {
      mockState.triggerLive?.()
    })

    expect(document.activeElement).toBe(editor)
  })

  it('coerces malformed preview postMessage payloads without crashing AssembleSection', async () => {
    render(<AssembleSection />)

    fireEvent.click(screen.getByRole('button', { name: /PlaygroundPanel/ }))

    await waitFor(() => expect(mockState.fakeFrame).not.toBeNull())

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: mockState.fakeFrame!.contentWindow,
        data: { source: 'sample', type: 'bogus', text: { nested: 1 } },
      }))
    })

    expect(mockState.consoleMessages).toHaveLength(1)
    expect(mockState.consoleMessages[0].type).toBe('log')
    expect(mockState.consoleMessages[0].text).toBe('[object Object]')
    expect(screen.getByText('[object Object]')).toBeInTheDocument()
  })

  it('fills sandbox and srcdoc again when the output panel remounts', async () => {
    render(<AssembleSection />)

    const panel = screen.getByRole('button', { name: /PlaygroundPanel/ })
    fireEvent.click(panel)

    const first = await screen.findByTitle('Sample preview') as HTMLIFrameElement
    // Stay below the 150ms edit debounce so this asserts an immediate initial fill.
    await waitFor(() => {
      expect(first).toHaveAttribute('sandbox', 'allow-scripts')
      expect(first.srcdoc).toContain('Hello there')
    }, { timeout: 100, interval: 10 })
    const firstHtml = first.srcdoc
    const firstWindow = first.contentWindow

    fireEvent.click(screen.getByRole('button', { name: /PlaygroundFileTree/ }))
    fireEvent.click(screen.getByRole('button', { name: /PlaygroundEditor/ }))
    expect(screen.getByTitle('Sample preview')).toBe(first)
    expect(first.srcdoc).toBe(firstHtml)

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: firstWindow,
        data: { source: 'sample', type: 'log', text: 'still listening' },
      }))
    })
    expect(screen.getByText('still listening')).toBeInTheDocument()

    fireEvent.click(panel)
    expect(screen.queryByTitle('Sample preview')).not.toBeInTheDocument()

    // Ensure the detached iframe's message listener is removed on unmount.
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: firstWindow,
        data: { source: 'sample', type: 'log', text: 'after panel unmount' },
      }))
    })
    expect(mockState.consoleMessages.some(msg => msg.text === 'after panel unmount')).toBe(false)

    fireEvent.click(panel)
    const second = await screen.findByTitle('Sample preview') as HTMLIFrameElement
    expect(second).not.toBe(first)
    // Stay below the 150ms edit debounce so this asserts an immediate refill on remount.
    await waitFor(() => {
      expect(second).toHaveAttribute('sandbox', 'allow-scripts')
      expect(second.srcdoc).toBe(firstHtml)
    }, { timeout: 100, interval: 10 })

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: firstWindow,
        data: { source: 'sample', type: 'log', text: 'stale frame' },
      }))
      window.dispatchEvent(new MessageEvent('message', {
        source: second.contentWindow,
        data: { source: 'sample', type: 'log', text: 'live frame' },
      }))
    })
    expect(screen.queryByText('stale frame')).not.toBeInTheDocument()
    expect(screen.getByText('live frame')).toBeInTheDocument()

    expect(mockState.emitFileChange).toEqual(expect.any(Function))
    act(() => {
      mockState.emitFileChange!('/index.html', '<h1>Edited heading</h1>')
    })
    expect(second.srcdoc).toBe(firstHtml)

    await waitFor(() => {
      expect(second).toHaveAttribute('sandbox', 'allow-scripts')
      expect(second.srcdoc).toContain('Edited heading')
      expect(second.srcdoc).not.toBe(firstHtml)
    })
  })
})
