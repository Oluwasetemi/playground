import type { FileSystemTree, WebContainer } from '@webcontainer/api'
import type { EventEmitter } from '../engine/EventEmitter'
import type { FileNode, PlaygroundEvents } from '../engine/types'
import { playgroundActions } from '../state/actions'
import { FileWatcher } from './FileWatcher'

export class FileSystemManager {
  private webcontainer: WebContainer
  private events: EventEmitter<PlaygroundEvents>
  private fileCache: Map<string, string> = new Map()
  private knownFiles: Set<string> = new Set()
  private fileWatcher: FileWatcher

  constructor(webcontainer: WebContainer, events: EventEmitter<PlaygroundEvents>) {
    this.webcontainer = webcontainer
    this.events = events
    this.fileWatcher = new FileWatcher(webcontainer, events, 150)
  }

  async mount(files: FileSystemTree): Promise<void> {
    this.fileCache.clear()
    this.knownFiles.clear()

    await this.webcontainer.mount(files)

    const fileTree = await this.buildFileTree('/')
    this.syncKnownFiles(fileTree)
    this.events.emit('files:update', fileTree)
    playgroundActions.setFiles(fileTree)

    await this.fileWatcher.watch('/')
  }

  /**
   * Explicitly clear file cache
   * Call this before template switches or major filesystem changes
   */
  clearCache(): void {
    this.fileCache.clear()
  }

  async readFile(path: string): Promise<string> {
    try {
      const normalizedPath = this.normalizePath(path)

      const cached = this.fileCache.get(normalizedPath)
      if (cached !== undefined) {
        return cached
      }

      const content = await this.webcontainer.fs.readFile(normalizedPath, 'utf-8')
      this.fileCache.set(normalizedPath, content)

      return content
    }
    catch (error) {
      throw new Error(`Failed to read file ${path}: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  async writeFile(path: string, content: string, options?: { silent?: boolean }): Promise<void> {
    try {
      const normalizedPath = this.normalizePath(path)

      if (normalizedPath.endsWith('/')) {
        throw new Error(`Cannot write to directory: ${path}`)
      }

      const silent = options?.silent ?? false
      const isNewFile = !this.knownFiles.has(normalizedPath)

      const dirPath = normalizedPath.substring(0, normalizedPath.lastIndexOf('/'))
      if (dirPath && dirPath !== '/') {
        await this.webcontainer.fs.mkdir(dirPath, { recursive: true })
      }

      await this.webcontainer.fs.writeFile(normalizedPath, content)
      this.fileCache.delete(normalizedPath)

      if (isNewFile) {
        this.knownFiles.add(normalizedPath)
        const fileTree = await this.getFileTree()
        this.syncKnownFiles(fileTree)
        this.events.emit('files:update', fileTree)
        playgroundActions.setFiles(fileTree)
      }

      if (!silent) {
        this.fileWatcher.notifyChange(normalizedPath, content)
      }
    }
    catch (error) {
      throw new Error(`Failed to write file ${path}: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  async removeFile(path: string): Promise<void> {
    const normalizedPath = this.normalizePath(path)
    await this.webcontainer.fs.rm(normalizedPath, { recursive: true, force: true })

    this.fileCache.delete(normalizedPath)
    this.knownFiles.delete(normalizedPath)

    const prefix = normalizedPath.endsWith('/') ? normalizedPath : `${normalizedPath}/`
    for (const cachedPath of Array.from(this.fileCache.keys())) {
      if (cachedPath.startsWith(prefix)) {
        this.fileCache.delete(cachedPath)
      }
    }
    for (const knownPath of Array.from(this.knownFiles)) {
      if (knownPath.startsWith(prefix)) {
        this.knownFiles.delete(knownPath)
      }
    }
  }

  /**
   * Watch a file or directory for changes
   */
  async watchFile(path: string): Promise<void> {
    await this.fileWatcher.watch(path)
  }

  /**
   * Stop watching a file
   */
  unwatchFile(path: string): void {
    this.fileWatcher.unwatch(path)
  }

  async getFileTree(): Promise<FileNode[]> {
    const tree = await this.buildFileTree('/', 0)
    this.syncKnownFiles(tree)
    return tree
  }

  private syncKnownFiles(nodes: FileNode[]): void {
    const next = new Set<string>()
    const walk = (list: FileNode[]) => {
      for (const node of list) {
        if (node.type === 'directory') {
          if (node.children)
            walk(node.children)
        }
        else {
          next.add(node.path)
        }
      }
    }
    walk(nodes)
    this.knownFiles = next
  }

  private async buildFileTree(
    dirPath: string,
    depth: number = 0,
    includeDotfiles: boolean = false,
  ): Promise<FileNode[]> {
    // Guard against unbounded recursion
    const MAX_DEPTH = 10
    if (depth > MAX_DEPTH) {
      console.warn(`Maximum directory depth (${MAX_DEPTH}) exceeded at path: ${dirPath}`)
      return []
    }

    try {
      const entries = await this.webcontainer.fs.readdir(dirPath, {
        withFileTypes: true,
      })

      const nodes: FileNode[] = []

      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git') {
          continue
        }
        if (!includeDotfiles && entry.name.startsWith('.')) {
          continue
        }

        const fullPath = dirPath === '/' ? `/${entry.name}` : `${dirPath}/${entry.name}`

        if (entry.isDirectory()) {
          const children = await this.buildFileTree(fullPath, depth + 1, includeDotfiles)
          nodes.push({ name: entry.name, path: fullPath, type: 'directory', children })
        }
        else {
          nodes.push({ name: entry.name, path: fullPath, type: 'file' })
        }
      }

      return nodes.sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === 'directory' ? -1 : 1
        }
        return a.name.localeCompare(b.name)
      })
    }
    catch (error) {
      console.error(`Error building file tree for ${dirPath}:`, error)
      return []
    }
  }

  private normalizePath(path: string): string {
    if (!path.startsWith('/')) {
      return `/${path}`
    }
    return path
  }

  async getAllFiles(options?: { includeDotfiles?: boolean }): Promise<Record<string, string>> {
    const flattenTree = (nodes: FileNode[]): FileNode[] =>
      nodes.flatMap(n => n.type === 'directory' ? flattenTree(n.children ?? []) : [n])

    const tree = await this.buildFileTree('/', 0, options?.includeDotfiles ?? true)
    const fileNodes = flattenTree(tree)

    const entries = await Promise.all(
      fileNodes.map(async (node) => {
        try {
          const content = await this.readFile(node.path)
          return [node.path, content] as const
        }
        catch (error) {
          console.warn(`getAllFiles: failed to read ${node.path}:`, error)
          return null
        }
      }),
    )

    return Object.fromEntries(entries.filter((e): e is [string, string] => e !== null))
  }

  destroy(): void {
    this.fileWatcher.clearAll()
    this.fileCache.clear()
    this.knownFiles.clear()
  }
}
