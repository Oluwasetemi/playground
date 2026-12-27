import type { MockInstance } from 'vitest'
import type { PlaygroundEvents } from '../engine/types'
import { WebContainer } from '@webcontainer/api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from '../engine/EventEmitter'
import { WebContainerManager } from './WebContainerManager'

describe('webContainerManager', () => {
  let events: EventEmitter<PlaygroundEvents>
  let manager: WebContainerManager
  let bootSpy: MockInstance

  beforeEach(() => {
    vi.clearAllMocks()
    bootSpy = vi.spyOn(WebContainer, 'boot')
    events = new EventEmitter<PlaygroundEvents>()
    manager = new WebContainerManager(events)
  })

  afterEach(async () => {
    await manager.teardown().catch(() => {})
    vi.restoreAllMocks()
  })

  it('clears bootPromise after a failed preboot so a subsequent boot can succeed', async () => {
    const mockInstance = {
      mount: vi.fn(),
      spawn: vi.fn(),
      on: vi.fn(() => () => {}),
      teardown: vi.fn(async () => {}),
    }
    bootSpy
      .mockRejectedValueOnce(new Error('boot failed'))
      .mockResolvedValueOnce(mockInstance as unknown as WebContainer)

    await expect(WebContainerManager.preboot()).rejects.toThrow('boot failed')
    const instance = await manager.boot()
    expect(instance).toBe(mockInstance)
    expect(bootSpy).toHaveBeenCalledTimes(2)
  })

  it('generates distinct process IDs within the same millisecond and handles pipeTo errors', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)

    const emitted: Array<{ processId: string, type: string, data: string }> = []
    events.on('process:output', o => emitted.push(o))

    const spawnMock = vi.fn(async () => ({
      output: new ReadableStream<string>({
        start(controller) {
          controller.error(new Error('stream broke'))
        },
      }),
      exit: new Promise<number>(() => {}),
      kill: vi.fn(),
    }))
    bootSpy.mockResolvedValueOnce({
      spawn: spawnMock,
      on: vi.fn(() => () => {}),
      teardown: vi.fn(async () => {}),
    } as unknown as WebContainer)

    await manager.spawn('node', ['-v'])
    await manager.spawn('node', ['-v'])
    await new Promise(resolve => setTimeout(resolve, 0))

    const ids = new Set(emitted.map(e => e.processId))
    expect(ids.size).toBe(2)
    expect(emitted.every(e => e.type === 'stderr' && e.data.includes('stream broke'))).toBe(true)
  })

  it('waits for an in-flight boot during teardown and cleans up the resulting instance', async () => {
    let resolveBoot!: (wc: WebContainer) => void
    const teardownSpy = vi.fn(async () => {})
    const mockInstance = {
      spawn: vi.fn(),
      on: vi.fn(() => () => {}),
      teardown: teardownSpy,
    } as unknown as WebContainer

    bootSpy.mockImplementationOnce(
      () => new Promise<WebContainer>((resolve) => {
        resolveBoot = resolve
      }),
    )

    const bootPromise = manager.boot()
    const teardownPromise = manager.teardown()

    resolveBoot(mockInstance)
    await Promise.all([bootPromise, teardownPromise])

    expect(teardownSpy).toHaveBeenCalledTimes(1)
    expect(manager.getInstance()).toBeNull()
  })
})
