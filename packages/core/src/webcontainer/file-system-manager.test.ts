import type { WebContainer } from '@webcontainer/api'
import type { PlaygroundEvents } from '../engine/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from '../engine/EventEmitter'
import { $files } from '../state/stores'
import { FileSystemManager } from './FileSystemManager'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function createMockWebContainer(initialFiles: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initialFiles))
  const pendingWrites = new Map<string, ReturnType<typeof createDeferred<void>>>()

  const webcontainer = {
    mount: vi.fn(async () => {}),
    fs: {
      readdir: vi.fn(async (dir: string) => {
        const prefix = dir === '/' ? '/' : `${dir}/`
        const entries = new Map<string, { name: string, isDirectory: () => boolean }>()
        for (const p of store.keys()) {
          if (!p.startsWith(prefix))
            continue
          const rest = p.slice(prefix.length)
          const slash = rest.indexOf('/')
          if (slash === -1) {
            entries.set(rest, { name: rest, isDirectory: () => false })
          }
          else {
            const name = rest.slice(0, slash)
            entries.set(name, { name, isDirectory: () => true })
          }
        }
        return Array.from(entries.values())
      }),
      readFile: vi.fn(async (path: string) => {
        if (!store.has(path))
          throw new Error(`ENOENT: ${path}`)
        return store.get(path)!
      }),
      writeFile: vi.fn(async (path: string, content: string) => {
        const deferred = pendingWrites.get(path)
        if (deferred) {
          await deferred.promise
        }
        store.set(path, content)
      }),
      mkdir: vi.fn(async () => {}),
      rm: vi.fn(async (path: string, opts?: { recursive?: boolean }) => {
        store.delete(path)
        if (opts?.recursive) {
          const prefix = path.endsWith('/') ? path : `${path}/`
          for (const key of Array.from(store.keys())) {
            if (key.startsWith(prefix))
              store.delete(key)
          }
        }
      }),
    },
  } as unknown as WebContainer

  return { webcontainer, store, pendingWrites }
}

describe('fileSystemManager', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    $files.set([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps concurrent silent and non-silent writes isolated', async () => {
    const { webcontainer, pendingWrites } = createMockWebContainer({
      '/a.js': 'a0',
      '/b.js': 'b0',
    })
    const events = new EventEmitter<PlaygroundEvents>()
    const changes: string[] = []
    events.on('file:change', path => changes.push(path))

    const fsm = new FileSystemManager(webcontainer, events)
    await fsm.mount({})

    const gateA = createDeferred<void>()
    const gateB = createDeferred<void>()
    pendingWrites.set('/a.js', gateA)
    pendingWrites.set('/b.js', gateB)

    const writeA = fsm.writeFile('/a.js', 'a1', { silent: true })
    const writeB = fsm.writeFile('/b.js', 'b1', { silent: false })

    // Resolve non-silent B before silent A finishes
    gateB.resolve()
    await writeB
    gateA.resolve()
    await writeA

    vi.advanceTimersByTime(200)
    expect(changes).toEqual(['/b.js'])
    fsm.destroy()
  })

  it('emits files:update when creating a new file and caches empty strings accurately', async () => {
    const { webcontainer } = createMockWebContainer({})
    const events = new EventEmitter<PlaygroundEvents>()
    const updates: number[] = []
    events.on('files:update', tree => updates.push(tree.length))

    const fsm = new FileSystemManager(webcontainer, events)
    await fsm.mount({})
    await fsm.writeFile('/empty.txt', '', { silent: true })

    expect(updates).toEqual([0, 1])
    expect($files.get()).toHaveLength(1)
    expect(await fsm.readFile('/empty.txt')).toBe('')
    expect(await fsm.readFile('/empty.txt')).toBe('')
    expect(webcontainer.fs.readFile).toHaveBeenCalledTimes(1)
    fsm.destroy()
  })

  it('normalizes path and evicts file and directory caches on removeFile', async () => {
    const { webcontainer, store } = createMockWebContainer({
      '/dir/item.js': 'cached',
    })
    const events = new EventEmitter<PlaygroundEvents>()
    const fsm = new FileSystemManager(webcontainer, events)
    await fsm.mount({})

    expect(await fsm.readFile('/dir/item.js')).toBe('cached')
    await fsm.removeFile('dir')

    expect(store.has('/dir/item.js')).toBe(false)
    await expect(fsm.readFile('/dir/item.js')).rejects.toThrow('ENOENT')
    fsm.destroy()
  })

  it('includes dotfiles in getAllFiles while hiding them from getFileTree', async () => {
    const { webcontainer } = createMockWebContainer({
      '/.env': 'SECRET=1',
      '/.git/HEAD': 'ref: refs/heads/main',
      '/node_modules/pkg/index.js': 'ignored',
      '/index.js': 'console.log(1)',
    })
    const events = new EventEmitter<PlaygroundEvents>()
    const fsm = new FileSystemManager(webcontainer, events)

    const tree = await fsm.getFileTree()
    expect(tree.map(n => n.name)).toEqual(['index.js'])

    const allFiles = await fsm.getAllFiles()
    expect(allFiles).toEqual({
      '/.env': 'SECRET=1',
      '/index.js': 'console.log(1)',
    })
    fsm.destroy()
  })
})
