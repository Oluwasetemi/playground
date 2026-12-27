import type { PlaygroundSnapshot } from '../engine/types'

function isValidSnapshot(value: unknown): value is PlaygroundSnapshot {
  if (!value || typeof value !== 'object')
    return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.version === 'number'
    && typeof candidate.timestamp === 'number'
    && !!candidate.files
    && typeof candidate.files === 'object'
    && !Array.isArray(candidate.files)
    && Object.values(candidate.files as Record<string, unknown>).every(v => typeof v === 'string')
    && Array.isArray(candidate.openTabs)
    && candidate.openTabs.every(t => typeof t === 'string')
    && typeof candidate.activeFile === 'string'
    && typeof candidate.templateId === 'string'
  )
}

export class PersistenceManager {
  private storageKey: string
  private autoSaveInterval: ReturnType<typeof setInterval> | null = null
  private autoSaveGeneration = 0

  constructor(playgroundId: string = 'default') {
    this.storageKey = `playground-${playgroundId}`
  }

  async saveSnapshot(snapshot: PlaygroundSnapshot): Promise<void> {
    try {
      const serialized = JSON.stringify(snapshot)
      localStorage.setItem(this.storageKey, serialized)
    }
    catch (error) {
      console.error('Failed to save snapshot:', error)
      throw new Error('Failed to save playground state')
    }
  }

  async loadSnapshot(): Promise<PlaygroundSnapshot | null> {
    try {
      const serialized = localStorage.getItem(this.storageKey)
      if (!serialized)
        return null

      const parsed: unknown = JSON.parse(serialized)
      if (!isValidSnapshot(parsed)) {
        console.warn(`Invalid snapshot stored under "${this.storageKey}", ignoring`)
        return null
      }
      return parsed
    }
    catch (error) {
      console.error('Failed to load snapshot:', error)
      return null
    }
  }

  enableAutoSave(callback: () => Promise<PlaygroundSnapshot>, interval: number = 30000): void {
    this.disableAutoSave()
    const generation = this.autoSaveGeneration

    this.autoSaveInterval = setInterval(async () => {
      try {
        const snapshot = await callback()
        if (generation !== this.autoSaveGeneration)
          return
        await this.saveSnapshot(snapshot)
      }
      catch (error) {
        console.error('Auto-save failed:', error)
      }
    }, interval)
  }

  disableAutoSave(): void {
    this.autoSaveGeneration++
    if (this.autoSaveInterval !== null) {
      clearInterval(this.autoSaveInterval)
      this.autoSaveInterval = null
    }
  }

  clearSnapshot(): void {
    try {
      localStorage.removeItem(this.storageKey)
    }
    catch (error) {
      console.warn('Failed to clear snapshot:', error)
    }
  }

  exportSnapshot(snapshot: PlaygroundSnapshot): string {
    return JSON.stringify(snapshot, null, 2)
  }

  importSnapshot(data: string): PlaygroundSnapshot | null {
    try {
      const parsed: unknown = JSON.parse(data)
      if (!isValidSnapshot(parsed)) {
        console.error('Failed to import snapshot: invalid schema')
        return null
      }
      return parsed
    }
    catch (error) {
      console.error('Failed to import snapshot:', error)
      return null
    }
  }
}
