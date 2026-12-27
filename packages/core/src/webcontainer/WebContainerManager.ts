import type { FileSystemTree, WebContainerProcess } from '@webcontainer/api'
import type { EventEmitter } from '../engine/EventEmitter'
import type { PlaygroundEvents } from '../engine/types'
import { auth, WebContainer } from '@webcontainer/api'

export interface WebContainerAuthConfig {
  clientId?: string
  scope?: string
}

export class WebContainerManager {
  private static instance: WebContainer | null = null
  private static bootPromise: Promise<WebContainer> | null = null
  private static authInitiated = false
  private static processSeq = 0

  private events: EventEmitter<PlaygroundEvents>
  private processes: Map<string, WebContainerProcess> = new Map()

  constructor(events: EventEmitter<PlaygroundEvents>, authConfig?: WebContainerAuthConfig) {
    this.events = events

    // Only initialize auth if config is provided
    if (authConfig && !WebContainerManager.authInitiated) {
      try {
        auth.init({
          clientId: authConfig.clientId || '',
          scope: authConfig.scope || '',
        })
        WebContainerManager.authInitiated = true
      }
      catch (error) {
        console.warn('WebContainer auth initialization failed:', error)
      }
    }
  }

  private static async bootShared(): Promise<WebContainer> {
    if (WebContainerManager.instance) {
      return WebContainerManager.instance
    }

    if (WebContainerManager.bootPromise) {
      return WebContainerManager.bootPromise
    }

    const promise = WebContainer.boot()
    WebContainerManager.bootPromise = promise

    try {
      const instance = await promise
      // Only publish instance if this boot was not superseded/torn down
      if (WebContainerManager.bootPromise === promise) {
        WebContainerManager.instance = instance
      }
      return instance
    }
    catch (error) {
      if (WebContainerManager.bootPromise === promise) {
        WebContainerManager.bootPromise = null
      }
      throw new Error(
        `Failed to boot WebContainer: ${error instanceof Error ? error.message : 'Unknown error'}`,
      )
    }
  }

  static async preboot(): Promise<void> {
    await WebContainerManager.bootShared()
  }

  async boot(): Promise<WebContainer> {
    return WebContainerManager.bootShared()
  }

  getInstance(): WebContainer | null {
    return WebContainerManager.instance
  }

  async mount(files: FileSystemTree): Promise<void> {
    const instance = await this.boot()
    await instance.mount(files)
  }

  async spawn(
    command: string,
    args: string[] = [],
    options: { cwd?: string } = {},
  ): Promise<WebContainerProcess> {
    const instance = await this.boot()
    const process = await instance.spawn(command, args, options)

    const processId = `${command}-${Date.now()}-${++WebContainerManager.processSeq}`
    this.processes.set(processId, process)

    const emitOutput = (type: 'stdout' | 'stderr', data: string) => {
      this.events.emit('process:output', {
        processId,
        command,
        type,
        data,
        timestamp: Date.now(),
      })
    }

    process.output.pipeTo(
      new WritableStream({
        write: data => emitOutput('stdout', data),
      }),
    ).catch((error) => {
      if (this.processes.has(processId)) {
        emitOutput('stderr', `Output stream error for "${command}": ${error instanceof Error ? error.message : String(error)}`)
      }
    })

    process.exit.then((code: number) => {
      this.processes.delete(processId)
      if (code !== 0) {
        emitOutput('stderr', `Process "${command}" exited with code ${code}`)
      }
    })

    return process
  }

  async killAll(): Promise<void> {
    const processes = Array.from(this.processes.values())
    this.processes.clear()
    for (const process of processes) {
      process.kill()
    }
  }

  onServerReady(callback: (port: number, url: string) => void): () => void {
    const instance = WebContainerManager.instance
    if (instance) {
      const unsubscribe = instance.on('server-ready', callback)

      return unsubscribe
    }
    return () => { }
  }

  async teardown(): Promise<void> {
    await this.killAll()
    const pendingBoot = WebContainerManager.bootPromise
    if (pendingBoot && !WebContainerManager.instance) {
      try {
        await pendingBoot
      }
      catch {
        WebContainerManager.bootPromise = null
        return
      }
    }
    const instance = WebContainerManager.instance
    if (instance) {
      await instance.teardown()
      if (WebContainerManager.instance === instance) {
        WebContainerManager.instance = null
        WebContainerManager.bootPromise = null
      }
    }
  }
}
