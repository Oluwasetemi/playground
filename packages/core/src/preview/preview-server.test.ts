import type { WebContainer } from '@webcontainer/api'
import type { PlaygroundEvents } from '../engine/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from '../engine/EventEmitter'
import { $playgroundStatus } from '../state/stores'
import { PreviewServer } from './PreviewServer'

function createMockWebContainer() {
  let serverReadyHandler: ((port: number, url: string) => void) | null = null
  const processes: Array<{
    kill: ReturnType<typeof vi.fn>
    resolveExit: (code: number) => void
  }> = []

  const webcontainer = {
    on: vi.fn((event: string, cb: (port: number, url: string) => void) => {
      if (event === 'server-ready') {
        serverReadyHandler = cb
      }
      return () => {
        if (serverReadyHandler === cb) {
          serverReadyHandler = null
        }
      }
    }),
    spawn: vi.fn(async () => {
      let resolveExit!: (code: number) => void
      const exit = new Promise<number>((resolve) => {
        resolveExit = resolve
      })
      const kill = vi.fn(() => resolveExit(0))
      processes.push({ kill, resolveExit })
      return {
        output: new ReadableStream<string>({
          start(controller) {
            controller.close()
          },
        }),
        exit,
        kill,
      }
    }),
  } as unknown as WebContainer

  return {
    webcontainer,
    processes,
    emitServerReady: (port: number, url: string) => serverReadyHandler?.(port, url),
  }
}

describe('previewServer', () => {
  let events: EventEmitter<PlaygroundEvents>
  let server: PreviewServer | null = null

  beforeEach(() => {
    events = new EventEmitter<PlaygroundEvents>()
    $playgroundStatus.set('initializing')
  })

  afterEach(async () => {
    await server?.stop()
    server?.destroy()
    server = null
  })

  it('fails closed on postMessage before server-ready and validates origin, source, type, and args', async () => {
    const { webcontainer, emitServerReady } = createMockWebContainer()
    const messages: unknown[] = []
    events.on('console:message', msg => messages.push(msg))

    server = new PreviewServer(webcontainer, events)

    // Before server-ready: must reject every origin
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://evil.example',
      data: { source: 'playground-console', type: 'log', args: ['spoofed'] },
    }))
    expect(messages).toHaveLength(0)

    const mockFrameWindow = {} as Window
    const iframe = { contentWindow: mockFrameWindow, src: '' } as unknown as HTMLIFrameElement
    server.mountIframe(iframe)
    await server.start('npm run dev')
    emitServerReady(5173, 'https://preview.local:5173')

    // Wrong origin
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://evil.example',
      source: mockFrameWindow,
      data: { source: 'playground-console', type: 'log', args: ['nope'] },
    }))
    // Right origin, wrong source
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://preview.local:5173',
      source: {} as Window,
      data: { source: 'playground-console', type: 'log', args: ['wrong-source'] },
    }))
    // Invalid type
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://preview.local:5173',
      source: mockFrameWindow,
      data: { source: 'playground-console', type: 'log" onclick="alert(1)', args: ['xss'] },
    }))
    // Non-array args
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://preview.local:5173',
      source: mockFrameWindow,
      data: { source: 'playground-console', type: 'log', args: 'not-an-array' },
    }))
    expect(messages).toHaveLength(0)

    // Valid message
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://preview.local:5173',
      source: mockFrameWindow,
      data: { source: 'playground-console', type: 'warn', args: ['hello'] },
    }))
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ type: 'warn', args: ['hello'] })

    // stop() clears allowedOrigins so previously valid origin is rejected again
    await server.stop()
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://preview.local:5173',
      source: mockFrameWindow,
      data: { source: 'playground-console', type: 'log', args: ['after-stop'] },
    }))
    expect(messages).toHaveLength(1)
  })

  it('parses quoted commands cleanly', async () => {
    const { webcontainer } = createMockWebContainer()
    server = new PreviewServer(webcontainer, events)

    await server.start('node --title "hello world" \'single arg\'')
    expect(webcontainer.spawn).toHaveBeenCalledWith('node', ['--title', 'hello world', 'single arg'])
  })

  it('reports unexpected nonzero exit as error and ignores intentional stop kills', async () => {
    const onServerError = vi.fn()
    const emittedErrors: Error[] = []
    events.on('error', err => emittedErrors.push(err))

    const { webcontainer, processes } = createMockWebContainer()
    server = new PreviewServer(webcontainer, events, onServerError)

    await server.start('npm run dev')
    processes[0].resolveExit(1)
    await Promise.resolve()

    expect(server.hasFailed()).toBe(true)
    expect($playgroundStatus.get()).toBe('error')
    expect(onServerError).toHaveBeenCalledTimes(1)
    expect(emittedErrors).toHaveLength(1)

    // Restart and intentionally stop — must NOT report error
    await server.start('npm run dev')
    expect(server.hasFailed()).toBe(false)
    await server.stop()
    await Promise.resolve()

    expect(onServerError).toHaveBeenCalledTimes(1)
    expect(emittedErrors).toHaveLength(1)
  })

  it('reloads cross-origin iframe by reassigning src instead of contentWindow.location.reload', () => {
    const { webcontainer } = createMockWebContainer()
    server = new PreviewServer(webcontainer, events)

    let srcValue = 'https://preview.local:5173/'
    let assignCount = 0
    const reloadSpy = vi.fn(() => {
      throw new Error('SecurityError')
    })
    const iframe = {
      get src() { return srcValue },
      set src(v: string) {
        srcValue = v
        assignCount++
      },
      contentWindow: { location: { reload: reloadSpy } },
    } as unknown as HTMLIFrameElement

    server.mountIframe(iframe)
    server.reload()

    expect(assignCount).toBe(1)
    expect(reloadSpy).not.toHaveBeenCalled()
  })
})
