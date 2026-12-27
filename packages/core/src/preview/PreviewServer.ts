import type { WebContainer } from '@webcontainer/api'
import type { EventEmitter } from '../engine/EventEmitter'
import type { ConsoleMessage, PlaygroundEvents } from '../engine/types'
import { playgroundActions } from '../state/actions'

const ALLOWED_CONSOLE_TYPES = new Set<ConsoleMessage['type']>(['log', 'warn', 'error', 'info', 'clear'])

function parseCommand(command: string): [string, string[]] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | '\'' | null = null
  let escaped = false

  for (const ch of command.trim()) {
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === '\\' && quote !== '\'') {
      escaped = true
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      }
      else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === '\'') {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }

  if (current) {
    tokens.push(current)
  }

  if (tokens.length === 0) {
    throw new Error('Preview server command cannot be empty')
  }

  return [tokens[0], tokens.slice(1)]
}

export class PreviewServer {
  private webcontainer: WebContainer
  private events: EventEmitter<PlaygroundEvents>
  private onServerError?: (error: Error) => void
  private serverUrl: string | null = null
  private iframe: HTMLIFrameElement | null = null
  private serverReadyUnsubscribe: (() => void) | null = null
  private allowedOrigins: Set<string> = new Set()
  private serverProcess: import('@webcontainer/api').WebContainerProcess | null = null
  private messageHandler: ((event: MessageEvent) => void) | null = null
  private serverFailed = false

  constructor(
    webcontainer: WebContainer,
    events: EventEmitter<PlaygroundEvents>,
    onServerError?: (error: Error) => void,
  ) {
    this.webcontainer = webcontainer
    this.events = events
    this.onServerError = onServerError
    this.setupMessageListener()
  }

  async stop(): Promise<void> {
    const proc = this.serverProcess
    this.serverProcess = null
    if (proc) {
      try {
        proc.kill()
      }
      catch {
        // ignore — process may already be dead
      }
    }
    this.serverReadyUnsubscribe?.()
    this.serverReadyUnsubscribe = null
    this.serverUrl = null
    this.serverFailed = false
    this.allowedOrigins.clear()
    playgroundActions.setPreviewUrl(null)
  }

  destroy(): void {
    if (this.messageHandler && typeof window !== 'undefined') {
      window.removeEventListener('message', this.messageHandler)
      this.messageHandler = null
    }
  }

  hasFailed(): boolean {
    return this.serverFailed
  }

  async start(command: string): Promise<void> {
    // Kill any running server before starting a new one so Vite isn't still
    // watching files when we overwrite them during a template switch.
    await this.stop()

    this.serverReadyUnsubscribe = this.webcontainer.on('server-ready', (_port, url) => {
      this.serverUrl = url
      this.serverFailed = false
      try {
        this.allowedOrigins.add(new URL(url).origin)
      }
      catch {
        // ignore malformed URL
      }
      this.events.emit('preview:ready', url)
      playgroundActions.setPreviewUrl(url)

      // If iframe is already mounted, update its src
      if (this.iframe) {
        this.iframe.src = url
      }
    })

    const [cmd, args] = parseCommand(command)

    // Spawn the dev server process and keep it running in background
    const proc = await this.webcontainer.spawn(cmd, args)
    this.serverProcess = proc

    // Capture and emit server output
    // eslint-disable-next-line ts/no-this-alias
    const self = this
    proc.output.pipeTo(
      new WritableStream({
        write(data) {
          self.events.emit('process:output', {
            processId: 'dev-server',
            command,
            type: 'stdout',
            data,
            timestamp: Date.now(),
          })
        },
      }),
    ).catch((error) => {
      if (self.serverProcess === proc) {
        console.warn('[dev-server] output stream error:', error)
      }
    })

    // Monitor unexpected exits while this process is still the active server
    proc.exit.then((code: number) => {
      if (this.serverProcess !== proc)
        return
      if (code !== 0) {
        const error = new Error(`Dev server exited with code ${code}`)
        this.serverFailed = true
        console.error(error.message)
        this.onServerError?.(error)
        playgroundActions.setError(error)
        playgroundActions.setStatus('error')
        this.events.emit('error', error)
      }
    })
  }

  mountIframe(iframe: HTMLIFrameElement): void {
    this.iframe = iframe

    if (this.serverUrl) {
      iframe.src = this.serverUrl
    }
  }

  reload(): void {
    if (this.iframe && this.iframe.src) {
      // Reassigning src avoids cross-origin SecurityError on WebContainer URLs
      // eslint-disable-next-line no-self-assign
      this.iframe.src = this.iframe.src
    }
  }

  getUrl(): string | null {
    return this.serverUrl
  }

  private setupMessageListener(): void {
    if (typeof window !== 'undefined') {
      this.messageHandler = (event: MessageEvent) => {
        // Fail closed: require a known server origin and matching iframe source
        if (this.allowedOrigins.size === 0 || !this.allowedOrigins.has(event.origin)) {
          return
        }
        if (this.iframe && event.source !== this.iframe.contentWindow) {
          return
        }
        const data = event.data
        if (!data || typeof data !== 'object' || data.source !== 'playground-console') {
          return
        }
        if (!ALLOWED_CONSOLE_TYPES.has(data.type) || !Array.isArray(data.args)) {
          return
        }
        const message: ConsoleMessage = {
          type: data.type,
          args: data.args,
          timestamp: Date.now(),
        }
        this.events.emit('console:message', message)
      }
      window.addEventListener('message', this.messageHandler)
    }
  }
}
