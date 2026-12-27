import type { EventEmitter } from '../engine/EventEmitter'
import type { ConsoleMessage, PlaygroundEvents, ProcessOutput } from '../engine/types'

const VALID_CONSOLE_TYPES = new Set<ConsoleMessage['type']>(['log', 'warn', 'error', 'info', 'clear'])

export class TerminalController {
  private events: EventEmitter<PlaygroundEvents>
  private container: HTMLElement | null = null
  private maxLines: number = 1000
  private initialized: boolean = false
  private destroyed: boolean = false
  private eventUnsubscribers: Array<() => void> = []

  constructor(events: EventEmitter<PlaygroundEvents>) {
    this.events = events
  }

  async mount(container: HTMLElement): Promise<void> {
    this.container = container
    this.destroyed = false

    if (!this.initialized && !this.destroyed) {
      this.setupEventListeners()
      this.initialized = true
    }
  }

  private setupEventListeners(): void {
    const unsubProcess = this.events.on('process:output', (output) => {
      this.addOutput(output)
    })

    const unsubConsole = this.events.on('console:message', (message) => {
      this.addConsoleMessage(message)
    })

    this.eventUnsubscribers.push(unsubProcess, unsubConsole)
  }

  private appendLine(className: string, text: string): void {
    if (!this.container || this.destroyed)
      return

    const line = document.createElement('div')
    line.className = className
    line.textContent = text
    this.container.appendChild(line)

    while (this.container.childElementCount > this.maxLines && this.container.firstElementChild) {
      this.container.removeChild(this.container.firstElementChild)
    }
    this.container.scrollTop = this.container.scrollHeight
  }

  private addOutput(output: ProcessOutput): void {
    const className = output.type === 'stderr' ? 'terminal-error' : 'terminal-output'
    this.appendLine(className, this.stripAnsi(output.data))
  }

  private addConsoleMessage(message: ConsoleMessage): void {
    if (!VALID_CONSOLE_TYPES.has(message.type))
      return
    if (message.type === 'clear') {
      this.clear()
      return
    }
    const className = `terminal-${message.type}`
    const args = Array.isArray(message.args) ? message.args : [message.args]
    const formatted = args.map(arg => this.formatArg(arg)).join(' ')
    this.appendLine(className, this.stripAnsi(formatted))
  }

  clear(): void {
    if (this.container) {
      this.container.replaceChildren()
    }
  }

  // eslint-disable-next-line no-control-regex
  private readonly ANSI_RE = /\x1B\[[0-9;]*[A-Z]/gi

  private stripAnsi(text: string): string {
    return text.replace(this.ANSI_RE, '')
  }

  private formatArg(arg: any): string {
    if (typeof arg === 'object' && arg !== null) {
      try {
        return JSON.stringify(arg, null, 2)
      }
      catch {
        return String(arg)
      }
    }
    return String(arg)
  }

  destroy(): void {
    this.destroyed = true
    this.eventUnsubscribers.forEach(unsub => unsub())
    this.eventUnsubscribers = []

    this.container = null
    this.initialized = false
  }
}
