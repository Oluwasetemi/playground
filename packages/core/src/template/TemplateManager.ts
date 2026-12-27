import type { FileSystemTree, WebContainer } from '@webcontainer/api'
import type { Template } from '../engine/types'

export interface FileDiff {
  added: string[]
  removed: string[]
  modified: string[]
}

/**
 * Manages template switching with minimal filesystem disruption
 * Inspired by TutorialKit's lesson switching mechanism
 */
export class TemplateManager {
  private webcontainer: WebContainer
  private currentFiles: Map<string, string> = new Map()

  constructor(webcontainer: WebContainer) {
    this.webcontainer = webcontainer
  }

  /**
   * Compute file differences between live filesystem (falling back to tracked template state)
   * and target template so user edits and user-created files don't leak across switches.
   */
  async computeDiff(targetTemplate: Template): Promise<FileDiff> {
    const targetFiles = this.flattenFileTree(targetTemplate.files)
    const liveFiles = await this.collectLiveFiles()
    const baseFiles = liveFiles ?? this.currentFiles

    const added: string[] = []
    const removed: string[] = []
    const modified: string[] = []

    // Find added and modified files
    for (const [path, content] of targetFiles.entries()) {
      if (!baseFiles.has(path)) {
        added.push(path)
      }
      else if (baseFiles.get(path) !== content) {
        modified.push(path)
      }
    }

    // Find removed files
    for (const path of baseFiles.keys()) {
      if (!targetFiles.has(path)) {
        removed.push(path)
      }
    }

    return { added, removed, modified }
  }

  /**
   * Apply incremental changes to filesystem
   */
  async applyDiff(diff: FileDiff, targetTemplate: Template): Promise<void> {
    const targetFiles = this.flattenFileTree(targetTemplate.files)
    const errors: string[] = []

    // Step 1: Remove obsolete files sequentially to avoid FS race conditions
    for (const path of diff.removed) {
      try {
        await this.webcontainer.fs.rm(path, { force: true })
        this.currentFiles.delete(path)
      }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        errors.push(`remove ${path}: ${message}`)
      }
    }

    // Step 1.5: Clean up empty directories
    await this.cleanupEmptyDirectories()

    // Step 2: Add/update files (dirs created sequentially to avoid mkdir races)
    for (const path of [...diff.added, ...diff.modified]) {
      const content = targetFiles.get(path)
      if (content === undefined)
        continue // undefined means path not in map; empty string is a valid file
      try {
        const dirPath = path.substring(0, path.lastIndexOf('/'))
        if (dirPath && dirPath !== '/') {
          await this.webcontainer.fs.mkdir(dirPath, { recursive: true })
        }
        await this.webcontainer.fs.writeFile(path, content)
        this.currentFiles.set(path, content)
      }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        errors.push(`write ${path}: ${message}`)
      }
    }

    if (errors.length > 0) {
      throw new Error(`Failed to apply template diff: ${errors.join('; ')}`)
    }
  }

  /**
   * Check if dependencies changed between templates
   */
  dependenciesChanged(current: Template, target: Template): boolean {
    const sorted = (obj: Record<string, string>) =>
      JSON.stringify(Object.fromEntries(Object.entries(obj).sort()))
    return (
      sorted(current.dependencies) !== sorted(target.dependencies)
      || sorted(current.devDependencies) !== sorted(target.devDependencies)
    )
  }

  /**
   * Collect live filesystem files (skipping node_modules and .git) for accurate diffing.
   * Returns null only if the root directory cannot be read.
   */
  private async collectLiveFiles(): Promise<Map<string, string> | null> {
    const files = new Map<string, string>()

    const walk = async (dirPath: string): Promise<void> => {
      const entries = await this.webcontainer.fs.readdir(dirPath, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git')
          continue
        const fullPath = dirPath === '/' ? `/${entry.name}` : `${dirPath}/${entry.name}`
        if (entry.isDirectory()) {
          await walk(fullPath)
        }
        else {
          try {
            const content = await this.webcontainer.fs.readFile(fullPath, 'utf-8')
            files.set(fullPath, content)
          }
          catch {
            // Track unreadable entries as present with sentinel mismatch so they can be removed/overwritten
            files.set(fullPath, '__unreadable__')
          }
        }
      }
    }

    try {
      await walk('/')
      return files
    }
    catch {
      return null
    }
  }

  /**
   * Clean up empty directories after file removal
   * Recursively scans the filesystem and removes any empty directories
   */
  private async cleanupEmptyDirectories(): Promise<void> {
    try {
      await this.removeEmptyDirsRecursive('/')
    }
    catch (error) {
      console.warn('Failed to cleanup empty directories:', error)
    }
  }

  /**
   * Recursively remove truly empty directories (keeps directories containing dotfiles).
   */
  private async removeEmptyDirsRecursive(dirPath: string): Promise<boolean> {
    try {
      const entries = await this.webcontainer.fs.readdir(dirPath, { withFileTypes: true })

      // Never descend into or delete node_modules or .git
      const filteredEntries = entries.filter(
        entry => entry.name !== 'node_modules' && entry.name !== '.git',
      )

      // Check real emptiness using all entries (including dotfiles)
      if (entries.length === 0 && dirPath !== '/') {
        await this.webcontainer.fs.rm(dirPath, { recursive: true, force: true })
        return true
      }

      let removedChild = false
      for (const entry of filteredEntries) {
        if (entry.isDirectory()) {
          const subDir = dirPath === '/' ? `/${entry.name}` : `${dirPath}/${entry.name}`
          if (await this.removeEmptyDirsRecursive(subDir)) {
            removedChild = true
          }
        }
      }

      if (removedChild && dirPath !== '/') {
        const entriesAfter = await this.webcontainer.fs.readdir(dirPath, { withFileTypes: true })
        if (entriesAfter.length === 0) {
          await this.webcontainer.fs.rm(dirPath, { recursive: true, force: true })
          return true
        }
      }

      return false
    }
    catch {
      return false
    }
  }

  /**
   * Flatten FileSystemTree to Map<path, content> for comparison
   */
  private flattenFileTree(tree: FileSystemTree, basePath: string = ''): Map<string, string> {
    const files = new Map<string, string>()

    for (const [name, node] of Object.entries(tree)) {
      const path = basePath ? `${basePath}/${name}` : name

      if ('file' in node && node.file && 'contents' in node.file) {
        const content = typeof node.file.contents === 'string'
          ? node.file.contents
          : new TextDecoder().decode(node.file.contents)
        files.set(`/${path}`, content)
      }
      else if ('directory' in node && node.directory) {
        const nested = this.flattenFileTree(node.directory, path)
        for (const [nestedPath, content] of nested.entries()) {
          files.set(nestedPath, content)
        }
      }
    }

    return files
  }

  /**
   * Update internal state after template mount/switch
   */
  updateCurrentState(template: Template): void {
    this.currentFiles = this.flattenFileTree(template.files)
  }

  /**
   * Get current file count for debugging
   */
  getCurrentFileCount(): number {
    return this.currentFiles.size
  }

  /**
   * Get set of expected file paths for a template
   * Used for validation after template switching
   */
  getExpectedPaths(template: Template): Set<string> {
    const files = this.flattenFileTree(template.files)
    return new Set(files.keys())
  }
}
