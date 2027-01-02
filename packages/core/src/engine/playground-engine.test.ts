import type { FileSystemTree, WebContainer } from '@webcontainer/api'
import type { MockInstance } from 'vitest'
import type { PlaygroundEvents, Template } from './types'
import { WebContainer as MockedWebContainer } from '@webcontainer/api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CodeMirrorEditor } from '../editor/CodeMirrorEditor'
import { $isPlatformSupported } from '../state/stores'
import { EventEmitter } from './EventEmitter'
import { PlaygroundEngine } from './PlaygroundEngine'

function makeTemplate(
  id: string,
  files: FileSystemTree,
  deps: Record<string, string> = {},
  devDeps: Record<string, string> = {},
  entryFile = '/index.js',
): Template {
  return {
    id,
    name: id,
    description: `${id} description`,
    files,
    dependencies: deps,
    devDependencies: devDeps,
    commands: { dev: 'npm run dev' },
    entryFile,
  }
}

function createInMemoryWebContainer(options?: { failInstallOnce?: boolean }) {
  const files = new Map<string, string>()
  const dirs = new Set<string>(['/'])
  let failInstall = options?.failInstallOnce ?? false
  let installCalls = 0
  let devServerSpawns = 0

  const populateTree = (tree: FileSystemTree, base = '') => {
    for (const [name, node] of Object.entries(tree)) {
      const fullPath = `${base}/${name}`
      if ('file' in node && 'contents' in node.file) {
        const content = typeof node.file.contents === 'string'
          ? node.file.contents
          : new TextDecoder().decode(node.file.contents)
        files.set(fullPath, content)
      }
      else if ('directory' in node) {
        dirs.add(fullPath)
        populateTree(node.directory, fullPath)
      }
    }
  }

  const wc = {
    mount: vi.fn(async (tree: FileSystemTree) => {
      populateTree(tree)
    }),
    fs: {
      readdir: vi.fn(async (dir: string) => {
        const prefix = dir === '/' ? '/' : `${dir}/`
        const entries = new Map<string, { name: string, isDirectory: () => boolean }>()
        for (const p of files.keys()) {
          if (!p.startsWith(prefix))
            continue
          const rest = p.slice(prefix.length)
          const slash = rest.indexOf('/')
          if (slash === -1)
            entries.set(rest, { name: rest, isDirectory: () => false })
          else
            entries.set(rest.slice(0, slash), { name: rest.slice(0, slash), isDirectory: () => true })
        }
        for (const d of dirs) {
          if (d === dir || !d.startsWith(prefix))
            continue
          const rest = d.slice(prefix.length)
          if (rest && !rest.includes('/'))
            entries.set(rest, { name: rest, isDirectory: () => true })
        }
        return Array.from(entries.values())
      }),
      readFile: vi.fn(async (path: string) => {
        if (!files.has(path))
          throw new Error(`ENOENT: ${path}`)
        return files.get(path)!
      }),
      writeFile: vi.fn(async (path: string, content: string) => {
        files.set(path, content)
      }),
      mkdir: vi.fn(async (dir: string) => {
        dirs.add(dir)
      }),
      rm: vi.fn(async (path: string, opts?: { recursive?: boolean }) => {
        const normalized = path.startsWith('/') ? path : `/${path}`
        files.delete(normalized)
        dirs.delete(normalized)
        if (opts?.recursive) {
          const prefix = normalized.endsWith('/') ? normalized : `${normalized}/`
          for (const key of Array.from(files.keys())) {
            if (key.startsWith(prefix))
              files.delete(key)
          }
          for (const d of Array.from(dirs)) {
            if (d.startsWith(prefix))
              dirs.delete(d)
          }
        }
      }),
    },
    spawn: vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === 'npm' && args[0] === 'install') {
        installCalls++
        const shouldFail = failInstall
        failInstall = false
        return {
          output: new ReadableStream<string>({
            start(controller) {
              controller.enqueue(shouldFail ? 'ERESOLVE failed' : 'added packages')
              controller.close()
            },
          }),
          exit: Promise.resolve(shouldFail ? 1 : 0),
          kill: vi.fn(),
        }
      }
      devServerSpawns++
      return {
        output: new ReadableStream<string>({
          start(controller) {
            controller.close()
          },
        }),
        exit: new Promise<number>(() => {}),
        kill: vi.fn(),
      }
    }),
    on: vi.fn(() => () => {}),
    teardown: vi.fn(async () => {}),
  } as unknown as WebContainer

  return {
    wc,
    files,
    getInstallCalls: () => installCalls,
    getDevServerSpawns: () => devServerSpawns,
  }
}

describe('playgroundEngine', () => {
  let storageData: Map<string, string>
  let engine: PlaygroundEngine | null = null
  let bootSpy: MockInstance

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    bootSpy = vi.spyOn(MockedWebContainer, 'boot')
    $isPlatformSupported.set(true)
    storageData = new Map()
    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key: string) => storageData.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => {
        storageData.set(key, value)
      }),
      removeItem: vi.fn((key: string) => {
        storageData.delete(key)
      }),
      clear: vi.fn(() => {
        storageData.clear()
      }),
    })
  })

  afterEach(async () => {
    await engine?.cleanup().catch(() => {})
    engine = null
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('preserves target snapshot and stops old autosave interval on switchTemplate', async () => {
    const { wc } = createInMemoryWebContainer()
    bootSpy.mockResolvedValue(wc)

    const templateA = makeTemplate('tpl-a', {
      'index.js': { file: { contents: 'const a = 1' } },
    })
    const templateB = makeTemplate('tpl-b', {
      'index.js': { file: { contents: 'const b = 1' } },
    })

    const savedB = JSON.stringify({
      version: 1,
      timestamp: Date.now(),
      files: { '/index.js': 'const b = "saved"' },
      openTabs: ['/index.js'],
      activeFile: '/index.js',
      templateId: 'tpl-b',
    })
    storageData.set('playground-tpl-b', savedB)

    engine = new PlaygroundEngine({ autoSave: true, autoSaveInterval: 1000 })
    await engine.initialize(templateA)
    // Start autosave interval on template A
    await vi.advanceTimersByTimeAsync(3000)

    await engine.updateFile('/index.js', 'const a = "edited"')
    await engine.switchTemplate(templateB)

    // Outgoing A saved, target B preserved and restored into live FS
    expect(JSON.parse(storageData.get('playground-tpl-a')!).files['/index.js']).toBe('const a = "edited"')
    expect(JSON.parse(storageData.get('playground-tpl-b')!).files['/index.js']).toBe('const b = "saved"')
    expect(await wc.fs.readFile('/index.js', 'utf-8')).toBe('const b = "saved"')

    // Cleanup stops all active intervals
    await engine.cleanup()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('allows retrying switchTemplate after a failed npm install', async () => {
    const { wc, getInstallCalls } = createInMemoryWebContainer({ failInstallOnce: true })
    bootSpy.mockResolvedValue(wc)

    const templateA = makeTemplate('retry-a', {
      'index.js': { file: { contents: 'a' } },
    })
    const templateB = makeTemplate(
      'retry-b',
      {
        'package.json': { file: { contents: JSON.stringify({ name: 'retry-b', dependencies: { foo: '^1.0.0' } }) } },
        'index.js': { file: { contents: 'b' } },
      },
      { foo: '^1.0.0' },
    )

    engine = new PlaygroundEngine()
    await engine.initialize(templateA)

    await expect(engine.switchTemplate(templateB)).rejects.toThrow('npm install failed')
    expect(engine.getStatus()).toBe('error')
    expect(getInstallCalls()).toBe(1)

    await engine.switchTemplate(templateB)
    expect(engine.getStatus()).toBe('ready')
    expect(getInstallCalls()).toBe(2)
  })

  it('restores safe user-created snapshot files while blocking traversal paths and preserves custom package.json fields', async () => {
    const { wc, files } = createInMemoryWebContainer()
    bootSpy.mockResolvedValue(wc)

    storageData.set('playground-snap-a', JSON.stringify({
      version: 1,
      timestamp: Date.now(),
      files: {
        '/index.js': 'restored',
        '/custom.js': 'user-created',
        '/../escape.js': 'blocked',
        '/node_modules/bad.js': 'blocked',
      },
      openTabs: ['/index.js', '/custom.js'],
      activeFile: '/custom.js',
      templateId: 'snap-a',
    }))

    const template = makeTemplate(
      'snap-a',
      {
        'package.json': {
          file: {
            contents: JSON.stringify({
              name: 'snap-a',
              private: true,
              engines: { node: '>=20' },
              overrides: { x: '1.0.0' },
              dependencies: { dep: '^1.0.0' },
            }),
          },
        },
        'index.js': { file: { contents: 'original' } },
      },
      { dep: '^1.0.0' },
    )

    engine = new PlaygroundEngine()
    await engine.initialize(template)

    expect(files.get('/custom.js')).toBe('user-created')
    expect(files.has('/../escape.js')).toBe(false)
    expect(files.has('/node_modules/bad.js')).toBe(false)

    const pkg = JSON.parse(files.get('/package.json')!)
    expect(pkg.private).toBe(true)
    expect(pkg.engines).toEqual({ node: '>=20' })
    expect(pkg.overrides).toEqual({ x: '1.0.0' })
    expect('type' in pkg).toBe(false)
  })

  it('removes user-created files and restarts preview on resetToTemplate', async () => {
    const { wc, files, getDevServerSpawns } = createInMemoryWebContainer()
    bootSpy.mockResolvedValue(wc)

    const template = makeTemplate('reset-a', {
      'index.js': { file: { contents: 'original' } },
    })

    engine = new PlaygroundEngine()
    await engine.initialize(template)
    await engine.updateFile('/index.js', 'edited')
    await engine.updateFile('/extra.js', 'user file')

    const spawnsBefore = getDevServerSpawns()
    await engine.resetToTemplate(template)

    expect(files.get('/index.js')).toBe('original')
    expect(files.has('/extra.js')).toBe(false)
    expect(getDevServerSpawns()).toBe(spawnsBefore + 1)
  })

  it('clears filesystem before teardown and re-attaches file:change handler on re-initialize', async () => {
    const { wc } = createInMemoryWebContainer()
    bootSpy.mockResolvedValue(wc)

    const callOrder: string[] = []
    vi.mocked(wc.fs.rm).mockImplementation(async () => {
      callOrder.push('rm')
    })
    vi.mocked(wc.teardown).mockImplementation(async () => {
      callOrder.push('teardown')
    })

    const template = makeTemplate('reinit-a', {
      'index.js': { file: { contents: 'v1' } },
    })

    engine = new PlaygroundEngine()
    await engine.initialize(template)
    await engine.cleanup()

    expect(callOrder.indexOf('rm')).toBeGreaterThan(-1)
    expect(callOrder.indexOf('rm')).toBeLessThan(callOrder.indexOf('teardown'))

    // Re-initialize after cleanup must restore internal file:change persistence
    await engine.initialize(template)
    const internalEvents = (engine as unknown as { events: { emit: (e: string, ...a: unknown[]) => void } }).events
    internalEvents.emit('file:change', '/index.js', 'v2')
    await Promise.resolve()

    expect(await wc.fs.readFile('/index.js', 'utf-8')).toBe('v2')
  })

  it('blocks boot when platform is unsupported', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' },
    })

    try {
      $isPlatformSupported.set(false)
      const template = makeTemplate('ios-a', { 'index.js': { file: { contents: '' } } })
      engine = new PlaygroundEngine()

      await expect(engine.initialize(template)).rejects.toThrow('iOS or iPadOS')
      await PlaygroundEngine.preboot()
      expect(bootSpy).not.toHaveBeenCalled()
    }
    finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'navigator', originalDescriptor)
      }
      $isPlatformSupported.set(true)
    }
  })

  it('loads only the postcss plugin when formatting css files', async () => {
    const { wc } = createInMemoryWebContainer()
    bootSpy.mockResolvedValue(wc)
    const formatMock = vi.fn(async (code: string) => `${code.trim()}\n`)
    const postcssPlugin = { name: 'postcss' }
    const babelSpy = vi.fn(() => ({ default: {} }))
    const tsSpy = vi.fn(() => ({ default: {} }))
    const htmlSpy = vi.fn(() => ({ default: {} }))

    vi.doMock('prettier', () => ({ default: { format: formatMock } }))
    vi.doMock('prettier/plugins/postcss', () => ({ default: postcssPlugin }))
    vi.doMock('prettier/plugins/babel', babelSpy)
    vi.doMock('prettier/plugins/typescript', tsSpy)
    vi.doMock('prettier/plugins/html', htmlSpy)

    try {
      const template = makeTemplate('fmt-css', {
        'style.css': { file: { contents: 'a{color:red}' } },
      }, {}, {}, '/style.css')
      engine = new PlaygroundEngine()
      await engine.initialize(template)

      const internalEditor = (engine as unknown as {
        editor: { getActiveFile: () => string, getContent: () => string, setContent: (v: string) => void }
      }).editor
      vi.spyOn(internalEditor, 'getActiveFile').mockReturnValue('/style.css')
      vi.spyOn(internalEditor, 'getContent').mockReturnValue('a{color:red}')
      const setContentSpy = vi.spyOn(internalEditor, 'setContent').mockImplementation(() => {})

      await engine.formatCode()

      expect(formatMock).toHaveBeenCalledWith('a{color:red}', expect.objectContaining({
        parser: 'css',
        plugins: [postcssPlugin],
      }))
      expect(setContentSpy).toHaveBeenCalledWith('a{color:red}\n')
      expect(babelSpy).not.toHaveBeenCalled()
      expect(tsSpy).not.toHaveBeenCalled()
      expect(htmlSpy).not.toHaveBeenCalled()
    }
    finally {
      vi.doUnmock('prettier')
      vi.doUnmock('prettier/plugins/postcss')
      vi.doUnmock('prettier/plugins/babel')
      vi.doUnmock('prettier/plugins/typescript')
      vi.doUnmock('prettier/plugins/html')
    }
  })

  it('preserves selection state when re-opening the active file in CodeMirrorEditor', async () => {
    const events = new EventEmitter<PlaygroundEvents>()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const editor = new CodeMirrorEditor(events)
    try {
      await editor.initialize(container, { theme: 'light' })
      await editor.openFile('/style.css', 'zero')

      // Simulate typing at the end so the live cursor moves past offset 0 without changing files.
      const view = (editor as unknown as {
        view: {
          state: { selection: { main: { head: number } } }
          dispatch: (spec: { changes: { from: number, to: number, insert: string }, selection: { anchor: number } }) => void
        }
      }).view
      view.dispatch({
        changes: { from: 4, to: 4, insert: ' one' },
        selection: { anchor: 8 },
      })
      expect(view.state.selection.main.head).toBe(8)

      // On main, openFile skips saving activeFile state and restores the old offset-0 selection.
      await editor.openFile('/style.css', 'zero one')
      expect(editor.getContent()).toBe('zero one')
      expect(view.state.selection.main.head).toBe(8)
    }
    finally {
      editor.destroy()
      container.remove()
    }
  })

  it('flushes pending edits and awaits in-flight writes before reading in PlaygroundEngine.openFile', async () => {
    const { wc, files } = createInMemoryWebContainer()
    let gateWrites = false
    let releaseWrite: (() => void) | undefined
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve
    })
    vi.mocked(wc.fs.writeFile).mockImplementation(async (path: string, content: string | Uint8Array) => {
      if (gateWrites && path === '/style.css')
        await writeGate
      files.set(path, typeof content === 'string' ? content : new TextDecoder().decode(content))
    })

    bootSpy.mockResolvedValue(wc)
    const template = makeTemplate('flush-open', {
      'style.css': { file: { contents: 'a { color: red; }' } },
    }, {}, {}, '/style.css')

    engine = new PlaygroundEngine()
    await engine.initialize(template)
    gateWrites = true

    const internal = engine as unknown as {
      events: EventEmitter<PlaygroundEvents>
      editor: {
        flushPendingChanges: () => void
        openFile: (path: string, content: string) => Promise<void>
      }
    }
    vi.spyOn(internal.editor, 'flushPendingChanges').mockImplementation(() => {
      internal.events.emit('file:change', '/style.css', 'a { color: blue; }')
    })
    const openSpy = vi.spyOn(internal.editor, 'openFile').mockResolvedValue()

    const openPromise = engine.openFile('/style.css')
    await Promise.resolve()
    // FS still has old content while the flushed write is in flight.
    expect(files.get('/style.css')).toBe('a { color: red; }')
    expect(openSpy).not.toHaveBeenCalled()

    releaseWrite!()
    await openPromise

    expect(files.get('/style.css')).toBe('a { color: blue; }')
    expect(openSpy).toHaveBeenCalledWith('/style.css', 'a { color: blue; }')
  })

  it('ignores stale openFile completions, serializes overlapping writes, and lets updateFile win over pending edits', async () => {
    const { wc, files } = createInMemoryWebContainer()
    let gateFirst = false
    let releaseFirst: (() => void) | undefined
    const firstWriteGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const writeOrder: string[] = []
    vi.mocked(wc.fs.writeFile).mockImplementation(async (path: string, content: string | Uint8Array) => {
      const text = typeof content === 'string' ? content : new TextDecoder().decode(content)
      if (gateFirst && path === '/a.js' && text === 'a-v1')
        await firstWriteGate
      writeOrder.push(`${path}:${text}`)
      files.set(path, text)
    })

    bootSpy.mockResolvedValue(wc)
    const template = makeTemplate('race-open', {
      'a.js': { file: { contents: 'a-v0' } },
      'b.js': { file: { contents: 'b-v0' } },
    }, {}, {}, '/a.js')

    engine = new PlaygroundEngine()
    await engine.initialize(template)

    const internal = engine as unknown as {
      events: EventEmitter<PlaygroundEvents>
      editor: {
        flushPendingChanges: () => void
        openFile: (path: string, content: string) => Promise<void>
      }
    }
    const opened: string[] = []
    vi.spyOn(internal.editor, 'openFile').mockImplementation(async (path, content) => {
      opened.push(`${path}:${content}`)
    })

    // Overlapping writes to /a.js must complete in order (a-v1 then a-v2).
    gateFirst = true
    const w1 = engine.updateFile('/a.js', 'a-v1')
    const w2 = engine.updateFile('/a.js', 'a-v2')

    // Click /a.js while its write is blocked, then click /b.js: /b.js must win.
    const openA = engine.openFile('/a.js')
    const openB = engine.openFile('/b.js')
    await openB
    releaseFirst!()
    await Promise.all([w1, w2, openA])

    expect(writeOrder).toEqual(['/a.js:a-v1', '/a.js:a-v2'])
    expect(files.get('/a.js')).toBe('a-v2')
    expect(opened).toEqual(['/b.js:b-v0'])

    // Pending editor typing must flush before updateFile so explicit X wins on openFile.
    let pending: string | null = 'typed-old'
    vi.spyOn(internal.editor, 'flushPendingChanges').mockImplementation(() => {
      if (pending !== null) {
        const value = pending
        pending = null
        internal.events.emit('file:change', '/a.js', value)
      }
    })
    await engine.updateFile('/a.js', 'explicit-X')
    await engine.openFile('/a.js')
    expect(files.get('/a.js')).toBe('explicit-X')
    expect(opened.at(-1)).toBe('/a.js:explicit-X')
  })

  it('waits for pending writes before snapshotting and diffing in switchTemplate', async () => {
    const { wc, files } = createInMemoryWebContainer()
    let gateWrite = false
    let releaseWrite: (() => void) | undefined
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve
    })
    vi.mocked(wc.fs.writeFile).mockImplementation(async (path: string, content: string | Uint8Array) => {
      const text = typeof content === 'string' ? content : new TextDecoder().decode(content)
      if (gateWrite && path === '/index.js' && text === 'tpl-a-edited')
        await writeGate
      files.set(path, text)
    })

    bootSpy.mockResolvedValue(wc)
    const templateA = makeTemplate('sw-a', {
      'index.js': { file: { contents: 'tpl-a-orig' } },
    })
    const templateB = makeTemplate('sw-b', {
      'index.js': { file: { contents: 'tpl-b-orig' } },
    })

    engine = new PlaygroundEngine({ autoSave: true })
    await engine.initialize(templateA)
    gateWrite = true

    const internal = engine as unknown as {
      events: EventEmitter<PlaygroundEvents>
      editor: { flushPendingChanges: () => void }
    }
    let pending: string | null = 'tpl-a-edited'
    vi.spyOn(internal.editor, 'flushPendingChanges').mockImplementation(() => {
      if (pending !== null) {
        const value = pending
        pending = null
        internal.events.emit('file:change', '/index.js', value)
      }
    })

    const switchPromise = engine.switchTemplate(templateB)
    await Promise.resolve()
    releaseWrite!()
    await switchPromise

    expect(JSON.parse(storageData.get('playground-sw-a')!).files['/index.js']).toBe('tpl-a-edited')
    expect(files.get('/index.js')).toBe('tpl-b-orig')
  })
})
