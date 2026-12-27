import type { FileSystemTree, WebContainer } from '@webcontainer/api'
import type { Template } from '../engine/types'
import { describe, expect, it, vi } from 'vitest'
import { TemplateManager } from './TemplateManager'

function createMockFs(initialFiles: Record<string, string>, initialDirs: string[] = ['/']) {
  const files = new Map<string, string>(Object.entries(initialFiles))
  const dirs = new Set<string>(['/', ...initialDirs])
  const failWrites = new Set<string>()
  const failRemoves = new Set<string>()

  const webcontainer = {
    fs: {
      readdir: vi.fn(async (dir: string) => {
        const prefix = dir === '/' ? '/' : `${dir}/`
        const entries = new Map<string, { name: string, isDirectory: () => boolean }>()

        for (const filePath of files.keys()) {
          if (!filePath.startsWith(prefix))
            continue
          const rest = filePath.slice(prefix.length)
          const slash = rest.indexOf('/')
          if (slash === -1) {
            entries.set(rest, { name: rest, isDirectory: () => false })
          }
          else {
            const name = rest.slice(0, slash)
            entries.set(name, { name, isDirectory: () => true })
          }
        }

        for (const dirPath of dirs) {
          if (dirPath === dir || !dirPath.startsWith(prefix))
            continue
          const rest = dirPath.slice(prefix.length)
          if (rest && !rest.includes('/')) {
            entries.set(rest, { name: rest, isDirectory: () => true })
          }
        }

        return Array.from(entries.values())
      }),
      readFile: vi.fn(async (path: string) => {
        if (!files.has(path))
          throw new Error(`ENOENT: ${path}`)
        return files.get(path)!
      }),
      writeFile: vi.fn(async (path: string, content: string) => {
        if (failWrites.has(path))
          throw new Error(`EACCES: ${path}`)
        files.set(path, content)
      }),
      mkdir: vi.fn(async (dir: string) => {
        dirs.add(dir)
      }),
      rm: vi.fn(async (path: string, opts?: { recursive?: boolean }) => {
        if (failRemoves.has(path))
          throw new Error(`EBUSY: ${path}`)
        files.delete(path)
        dirs.delete(path)
        if (opts?.recursive) {
          const prefix = path.endsWith('/') ? path : `${path}/`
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
  } as unknown as WebContainer

  return { webcontainer, files, dirs, failWrites, failRemoves }
}

function makeTemplate(
  id: string,
  files: FileSystemTree,
  deps: Record<string, string> = {},
  devDeps: Record<string, string> = {},
): Template {
  return {
    id,
    name: id,
    description: '',
    files,
    dependencies: deps,
    devDependencies: devDeps,
    commands: { dev: 'npm run dev' },
    entryFile: '/src/app.js',
  }
}

describe('templateManager', () => {
  it('diffs against live filesystem so user edits to shared files are reset on switch', async () => {
    const { webcontainer, files } = createMockFs({
      '/shared.js': 'user edited version',
      '/empty.txt': '',
      '/extra.js': 'user created',
    })
    const manager = new TemplateManager(webcontainer)
    const source = makeTemplate('source', {
      'shared.js': { file: { contents: 'original' } },
      'empty.txt': { file: { contents: '' } },
    })
    const target = makeTemplate('target', {
      'shared.js': { file: { contents: 'original' } },
      'empty.txt': { file: { contents: '' } },
    })
    manager.updateCurrentState(source)

    const diff = await manager.computeDiff(target)
    expect(diff.added).toEqual([])
    expect(diff.modified).toEqual(['/shared.js'])
    expect(diff.removed).toEqual(['/extra.js'])

    await manager.applyDiff(diff, target)
    expect(files.get('/shared.js')).toBe('original')
    expect(files.get('/empty.txt')).toBe('')
    expect(files.has('/extra.js')).toBe(false)
  })

  it('preserves directories that contain only dotfiles during empty-dir cleanup', async () => {
    const { webcontainer, files, dirs } = createMockFs(
      {
        '/config/.env': 'API_KEY=secret',
        '/old/child/file.js': 'remove me',
      },
      ['/config', '/old', '/old/child'],
    )
    const manager = new TemplateManager(webcontainer)
    const target = makeTemplate('target', {
      config: { directory: { '.env': { file: { contents: 'API_KEY=secret' } } } },
    })

    const diff = await manager.computeDiff(target)
    expect(diff.removed).toEqual(['/old/child/file.js'])
    await manager.applyDiff(diff, target)

    expect(files.get('/config/.env')).toBe('API_KEY=secret')
    expect(dirs.has('/config')).toBe(true)
    expect(dirs.has('/old/child')).toBe(false)
    expect(dirs.has('/old')).toBe(false)
  })

  it('surfaces aggregated errors when applyDiff fails to write or remove files', async () => {
    const { webcontainer, failWrites, failRemoves } = createMockFs({
      '/remove-me.js': 'old',
    })
    failRemoves.add('/remove-me.js')
    failWrites.add('/add-me.js')

    const manager = new TemplateManager(webcontainer)
    const target = makeTemplate('target', {
      'add-me.js': { file: { contents: 'new' } },
    })

    const diff = await manager.computeDiff(target)
    await expect(manager.applyDiff(diff, target)).rejects.toThrow(
      /Failed to apply template diff:.*remove \/remove-me\.js.*write \/add-me\.js/,
    )
  })

  it('compares dependencies and devDependencies independent of key order', () => {
    const { webcontainer } = createMockFs({})
    const manager = new TemplateManager(webcontainer)
    const a = makeTemplate('a', {}, { b: '1.0.0', a: '2.0.0' }, { z: '1.0.0', y: '1.0.0' })
    const b = makeTemplate('b', {}, { a: '2.0.0', b: '1.0.0' }, { y: '1.0.0', z: '1.0.0' })
    const c = makeTemplate('c', {}, { a: '2.0.0', b: '1.0.1' }, { y: '1.0.0', z: '1.0.0' })

    expect(manager.dependenciesChanged(a, b)).toBe(false)
    expect(manager.dependenciesChanged(a, c)).toBe(true)
  })
})
