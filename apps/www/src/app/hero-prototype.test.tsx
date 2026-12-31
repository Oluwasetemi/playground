import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AssembleSection } from './assemble-section'
import { HeroPrototype } from './hero-prototype'

const mockState = vi.hoisted(() => ({
  triggerLive: null as null | (() => void),
  consoleMessages: [] as Array<{ type: string, text: string, timestamp: number }>,
  fakeFrame: null as HTMLIFrameElement | null,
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
    on() {
      return () => {}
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
      React.useEffect(() => {
        if (ref.current && volatile) {
          mockState.fakeFrame = ref.current
          volatile.engine.mountPreview(ref.current)
        }
      }, [volatile])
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
})
