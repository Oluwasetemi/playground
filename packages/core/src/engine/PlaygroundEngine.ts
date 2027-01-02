import type {
  FileNode,
  PlaygroundEvents,
  PlaygroundOptions,
  PlaygroundSnapshot,
  PlaygroundStatus,
  Template,
} from './types'
import { EditorController } from '../editor/EditorController'
import { PersistenceManager } from '../persistence/PersistenceManager'
import { PreviewServer } from '../preview/PreviewServer'
import { playgroundActions } from '../state/actions'
import { $isPlatformSupported, checkPlatformSupport } from '../state/stores'
import { TemplateCache } from '../template/TemplateCache'
import { TemplateManager } from '../template/TemplateManager'
import { TerminalController } from '../terminal/TerminalController'
import { FileSystemManager } from '../webcontainer/FileSystemManager'
import { WebContainerManager } from '../webcontainer/WebContainerManager'
import { EventEmitter } from './EventEmitter'

function isSafeSnapshotPath(path: string): boolean {
  if (!path || !path.startsWith('/'))
    return false
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0)
    return false
  return !segments.some(seg => seg === '..' || seg === 'node_modules' || seg === '.git')
}

export class PlaygroundEngine {
  private static templateCache = new TemplateCache({ ttl: 10 * 60 * 1000, maxSize: 15 })

  private webcontainerManager: WebContainerManager
  private filesystemManager: FileSystemManager | null = null
  private editor: EditorController
  private preview: PreviewServer | null = null
  private terminal: TerminalController
  private persistence: PersistenceManager
  private templateManager: TemplateManager | null = null
  private events: EventEmitter<PlaygroundEvents>

  private currentTemplate: Template | null = null
  private status: PlaygroundStatus = 'initializing'
  private options: PlaygroundOptions
  private installedDependenciesHash: string | null = null
  private autoSaveSetupTimer: ReturnType<typeof setTimeout> | null = null
  private editorContainer: HTMLElement | null = null
  private editorInitialized: boolean = false
  private eventHandlersAttached: boolean = false
  private pendingWrites = new Map<string, Promise<void>>()
  private fileWriteVersions = new Map<string, number>()
  private openFileRequestId = 0
  private pendingSnapshotRestore: PlaygroundSnapshot | null = null
  private currentLineNumbers: boolean

  constructor(options: PlaygroundOptions = {}) {
    this.options = options
    this.currentLineNumbers = options.showLineNumbers !== false
    this.events = new EventEmitter<PlaygroundEvents>()
    this.webcontainerManager = new WebContainerManager(this.events, options.webcontainerAuth)
    // Create editor with specified type (defaults to codemirror)
    this.editor = new EditorController(this.events, options.editor || 'codemirror')
    this.terminal = new TerminalController(this.events)
    this.persistence = new PersistenceManager('default')

    this.setupEventHandlers()
  }

  static async preboot(): Promise<void> {
    checkPlatformSupport()
    if (!$isPlatformSupported.get())
      return
    await WebContainerManager.preboot()
  }

  async initialize(template: Template): Promise<void> {
    try {
      checkPlatformSupport()
      if (!$isPlatformSupported.get()) {
        throw new Error('WebContainers are not supported on iOS or iPadOS')
      }

      this.setupEventHandlers()
      this.stopAutoSave()

      this.setStatus('initializing')
      playgroundActions.setStatus('initializing')

      // Cache latest template definition without returning stale cached content
      PlaygroundEngine.templateCache.set(template.id, template)
      playgroundActions.setTemplate(template)

      // Clean existing filesystem before mounting new template to prevent file conflicts
      if (this.filesystemManager && this.webcontainerManager.getInstance()) {
        await this.clearFileSystem()
      }

      this.currentTemplate = template
      this.pendingSnapshotRestore = null
      this.persistence = new PersistenceManager(template.id)

      const webcontainer = await this.webcontainerManager.boot()
      playgroundActions.setBootStatus('booted')

      this.filesystemManager?.destroy()
      this.filesystemManager = new FileSystemManager(webcontainer, this.events)
      this.preview?.destroy()
      this.preview = new PreviewServer(webcontainer, this.events, () => {
        this.status = 'error'
      })
      this.templateManager = new TemplateManager(webcontainer)

      await this.filesystemManager.mount(template.files)
      this.templateManager.updateCurrentState(template)

      // Restore previous snapshot files for THIS template (tab restore is deferred until mountEditor)
      await this.loadSnapshot().catch(() => false)

      this.setStatus('installing')
      playgroundActions.setStatus('installing')
      await this.installDependencies(template)

      // Refresh file tree after npm install — package-lock.json and generated files are now on disk
      const fileTreeAfterInstall = await this.filesystemManager.getFileTree()
      this.events.emit('files:update', fileTreeAfterInstall)
      playgroundActions.setFiles(fileTreeAfterInstall)

      // Start preview server
      if (!this.preview) {
        throw new Error('Preview server not initialized')
      }
      await this.preview.start(template.commands.dev)

      if (!this.preview.hasFailed()) {
        this.setStatus('ready')
        playgroundActions.setStatus('ready')
      }

      this.scheduleAutoSave()
    }
    catch (error) {
      this.setStatus('error')
      playgroundActions.setStatus('error')
      playgroundActions.setError(error as Error)
      this.events.emit('error', error as Error)
      throw error
    }
  }

  /**
   * Switch to a new template with minimal disruption
   * Reuses WebContainer, only updates changed files
   */
  async switchTemplate(newTemplate: Template): Promise<void> {
    // If no current template, use full initialization
    if (!this.currentTemplate || !this.templateManager || !this.filesystemManager) {
      return this.initialize(newTemplate)
    }

    // Don't switch if already on this template
    if (this.currentTemplate.id === newTemplate.id) {
      return
    }

    const previousTemplate = this.currentTemplate

    try {
      this.setStatus('initializing')
      playgroundActions.setStatus('initializing')

      // Flush pending edits and wait for in-flight writes before snapshotting/diffing
      this.editor.flushPendingChanges()
      await this.waitForAllPendingWrites()
      this.stopAutoSave()

      // Save the outgoing template's snapshot when autosave is enabled
      if (this.options.autoSave) {
        await this.saveSnapshot().catch(() => undefined)
      }

      // Stop dev server before making filesystem changes
      await this.preview?.stop()

      // Diff live filesystem against target template so user edits don't leak across switches
      const diff = await this.templateManager.computeDiff(newTemplate)
      await this.templateManager.applyDiff(diff, newTemplate)
      this.filesystemManager.clearCache()

      const depsChanged = this.templateManager.dependenciesChanged(
        previousTemplate,
        newTemplate,
      )

      if (depsChanged) {
        // Invalidate hash so retry works if npm install fails
        this.installedDependenciesHash = null
        this.setStatus('installing')
        playgroundActions.setStatus('installing')
        await this.installDependencies(newTemplate)
      }
      else if (
        Object.keys(newTemplate.dependencies).length === 0
        && Object.keys(newTemplate.devDependencies).length === 0
      ) {
        this.installedDependenciesHash = null
      }

      // Commit target template state only after diff and dependency installation succeed
      PlaygroundEngine.templateCache.set(newTemplate.id, newTemplate)
      this.currentTemplate = newTemplate
      this.pendingSnapshotRestore = null
      this.persistence = new PersistenceManager(newTemplate.id)
      this.templateManager.updateCurrentState(newTemplate)

      // Restore target template's saved snapshot if one exists
      await this.loadSnapshot().catch(() => false)

      if (this.preview) {
        await this.preview.start(newTemplate.commands.dev)
      }

      const fileTree = await this.filesystemManager.getFileTree()
      this.events.emit('files:update', fileTree)
      playgroundActions.setFiles(fileTree)
      playgroundActions.setTemplate(newTemplate)

      if (this.editorInitialized) {
        await this.restoreOrOpenInitialFile(newTemplate)
      }

      if (!this.preview?.hasFailed()) {
        this.setStatus('ready')
        playgroundActions.setStatus('ready')
      }

      this.scheduleAutoSave()
    }
    catch (error) {
      this.setStatus('error')
      playgroundActions.setStatus('error')
      playgroundActions.setError(error as Error)
      this.events.emit('error', error as Error)
      throw error
    }
  }

  async updateFile(path: string, content: string): Promise<void> {
    if (!this.filesystemManager) {
      throw new Error('Filesystem not initialized')
    }

    // Flush pending editor edits first so this explicit write wins last, and serialize writes per path.
    this.editor.flushPendingChanges()
    return this.queueFileWrite(path, content)
  }

  async openFile(path: string): Promise<void> {
    if (!this.filesystemManager) {
      throw new Error('Filesystem not initialized')
    }

    const requestId = ++this.openFileRequestId
    this.editor.flushPendingChanges()
    await this.waitForPendingWrite(path)
    if (requestId !== this.openFileRequestId || !this.filesystemManager) {
      return
    }

    const versionBeforeRead = this.fileWriteVersions.get(path) ?? 0
    let content = await this.filesystemManager.readFile(path)
    if (requestId !== this.openFileRequestId || !this.filesystemManager) {
      return
    }

    // If typing or a direct write landed during the read, flush and re-read so newer text wins.
    this.editor.flushPendingChanges()
    if ((this.fileWriteVersions.get(path) ?? 0) !== versionBeforeRead || this.pendingWrites.has(path)) {
      await this.waitForPendingWrite(path)
      if (requestId !== this.openFileRequestId || !this.filesystemManager) {
        return
      }
      content = await this.filesystemManager.readFile(path)
      if (requestId !== this.openFileRequestId || !this.filesystemManager) {
        return
      }
    }

    await this.editor.openFile(path, content)
  }

  async getFileTree(): Promise<FileNode[]> {
    if (!this.filesystemManager) {
      throw new Error('Filesystem not initialized')
    }

    return this.filesystemManager.getFileTree()
  }

  async mountEditor(container: HTMLElement): Promise<void> {
    this.editorContainer = container

    if (!this.editorInitialized) {
      await this.editor.initialize(container, {
        theme: this.options.theme,
        lineNumbers: this.currentLineNumbers,
        ...this.options.editorOptions,
      })
      this.editorInitialized = true
    }

    if (this.filesystemManager && this.currentTemplate) {
      await this.restoreOrOpenInitialFile(this.currentTemplate)
    }
  }

  async switchEditorType(type: 'codemirror' | 'monaco'): Promise<void> {
    if (!this.editorContainer)
      return

    this.editor.flushPendingChanges()

    const previousEditor = this.editor
    const activeFile = previousEditor.getActiveFile()
    const content = previousEditor.getContent()
    const openTabs = previousEditor.getOpenTabs()

    // Ensure Monaco bundle is loadable before destroying the working editor
    if (type === 'monaco') {
      await import('../editor/MonacoEditor')
    }

    const nextEditor = new EditorController(this.events, type)
    previousEditor.destroy()
    this.editor = nextEditor
    this.editorInitialized = false

    try {
      await this.editor.initialize(this.editorContainer, {
        theme: this.options.theme,
        lineNumbers: this.currentLineNumbers,
        ...this.options.editorOptions,
      })
      this.editorInitialized = true
    }
    catch (error) {
      // Restore a fresh codemirror editor if the new adapter fails to initialize
      this.editor = new EditorController(this.events, previousEditor.getEditorType())
      await this.editor.initialize(this.editorContainer, {
        theme: this.options.theme,
        lineNumbers: this.currentLineNumbers,
        ...this.options.editorOptions,
      })
      this.editorInitialized = true
      throw error
    }

    // Restore previously open tabs, active file last so it ends up focused
    const tabsToRestore = openTabs.filter(t => t !== activeFile)
    for (const tab of tabsToRestore) {
      try {
        const tabContent = this.filesystemManager
          ? await this.filesystemManager.readFile(tab)
          : ''
        await this.editor.openFile(tab, tabContent)
      }
      catch { /* skip missing tabs */ }
    }

    if (activeFile) {
      await this.editor.openFile(activeFile, content)
    }
  }

  mountPreview(iframe: HTMLIFrameElement): void {
    if (!this.preview) {
      console.warn('Preview not initialized yet, skipping mount')
      return
    }

    this.preview.mountIframe(iframe)
  }

  mountTerminal(container: HTMLElement): void {
    this.terminal.mount(container)
  }

  async saveSnapshot(): Promise<void> {
    if (!this.filesystemManager || !this.currentTemplate) {
      return
    }

    const snapshot: PlaygroundSnapshot = {
      version: 1,
      timestamp: Date.now(),
      files: await this.filesystemManager.getAllFiles(),
      openTabs: this.editor.getOpenTabs(),
      activeFile: this.editor.getActiveFile(),
      templateId: this.currentTemplate.id,
    }

    await this.persistence.saveSnapshot(snapshot)
  }

  async loadSnapshot(): Promise<boolean> {
    const snapshot = await this.persistence.loadSnapshot()
    if (!snapshot || !this.filesystemManager) {
      return false
    }

    // Verify snapshot matches current template
    if (snapshot.templateId !== this.currentTemplate?.id) {
      return false
    }

    // Restore both template and user-created files while blocking unsafe paths
    await Promise.all(
      Object.entries(snapshot.files).map(([path, content]) => {
        if (!isSafeSnapshotPath(path))
          return Promise.resolve()
        return this.filesystemManager!.writeFile(path, content, { silent: true })
      }),
    )

    if (!this.editorInitialized) {
      this.pendingSnapshotRestore = snapshot
      return true
    }

    await this.applySnapshotTabs(snapshot)
    return true
  }

  on<K extends keyof PlaygroundEvents>(event: K, handler: PlaygroundEvents[K]): () => void {
    return this.events.on(event, handler)
  }

  getStatus(): PlaygroundStatus {
    return this.status
  }

  /**
   * Toggle line numbers in the editor
   */
  setLineNumbers(show: boolean): void {
    this.currentLineNumbers = show
    this.editor.setLineNumbers(show)
  }

  /**
   * Format the current file using Prettier
   * @see https://prettier.io/docs/en/browser
   */
  async formatCode(): Promise<void> {
    // formatCode only needs the editor and a template (for context); it no longer
    // reads from the filesystem, so filesystemManager is not required here.
    if (!this.currentTemplate) {
      return
    }

    const activeFile = this.editor.getActiveFile()
    if (!activeFile) {
      return
    }

    const content = this.editor.getContent()
    const ext = activeFile.split('.').pop()?.toLowerCase()

    interface ParserEntry { parser: string, plugins: any[] }

    const extToParser: Record<string, string> = {
      js: 'babel',
      jsx: 'babel',
      mjs: 'babel',
      cjs: 'babel',
      ts: 'typescript',
      tsx: 'typescript',
      html: 'html',
      htm: 'html',
      vue: 'vue',
      css: 'css',
      scss: 'scss',
      less: 'less',
    }

    const parser = ext ? extToParser[ext] : undefined
    if (!parser) {
      console.warn(`File type .${ext} is not supported for formatting`)
      return
    }

    try {
      const resolvePrettier = (mod: typeof import('prettier') & { default?: typeof import('prettier') }): Pick<typeof import('prettier'), 'format'> =>
        mod.default ?? mod

      const loadPrettier = async (): Promise<ParserEntry & { prettier: Pick<typeof import('prettier'), 'format'> }> => {
        switch (parser) {
          case 'babel': {
            const [prettier, babelPlugin, estreePlugin] = await Promise.all([
              import('prettier'),
              import('prettier/plugins/babel'),
              import('prettier/plugins/estree'),
            ])
            return { prettier: resolvePrettier(prettier), parser: 'babel', plugins: [babelPlugin.default, estreePlugin.default] }
          }
          case 'typescript': {
            const [prettier, tsPlugin, estreePlugin] = await Promise.all([
              import('prettier'),
              import('prettier/plugins/typescript'),
              import('prettier/plugins/estree'),
            ])
            return { prettier: resolvePrettier(prettier), parser: 'typescript', plugins: [tsPlugin.default, estreePlugin.default] }
          }
          case 'html':
          case 'vue': {
            const [prettier, htmlPlugin] = await Promise.all([
              import('prettier'),
              import('prettier/plugins/html'),
            ])
            return { prettier: resolvePrettier(prettier), parser, plugins: [htmlPlugin.default] }
          }
          case 'css':
          case 'scss':
          case 'less': {
            const [prettier, postcssPlugin] = await Promise.all([
              import('prettier'),
              import('prettier/plugins/postcss'),
            ])
            return { prettier: resolvePrettier(prettier), parser, plugins: [postcssPlugin.default] }
          }
          default:
            throw new Error(`No Prettier config for parser: ${parser}`)
        }
      }

      const entry = await loadPrettier()

      const formattedCode = await entry.prettier.format(content, {
        parser: entry.parser,
        plugins: entry.plugins,
        tabWidth: 2,
        useTabs: false,
        semi: true,
        singleQuote: true,
        trailingComma: 'es5',
        printWidth: 80,
      })

      this.editor.setContent(formattedCode)
      await this.updateFile(activeFile, formattedCode)
    }
    catch (error) {
      console.error('Failed to format code with Prettier:', error)
      this.events.emit('error', new Error(`Format failed: ${error instanceof Error ? error.message : 'Unknown error'}`))
    }
  }

  /**
   * Reset to original template code
   */
  async resetToTemplate(template: Template): Promise<void> {
    if (!this.filesystemManager) {
      return
    }

    try {
      this.editor.flushPendingChanges()
      await this.waitForAllPendingWrites()
      this.pendingSnapshotRestore = null
      this.persistence.clearSnapshot()

      await this.preview?.stop()

      if (this.templateManager) {
        const diff = await this.templateManager.computeDiff(template)
        await this.templateManager.applyDiff(diff, template)
        this.templateManager.updateCurrentState(template)
      }
      else {
        await this.filesystemManager.mount(template.files)
      }

      this.filesystemManager.clearCache()

      // Refresh file tree
      const fileTree = await this.filesystemManager.getFileTree()
      this.events.emit('files:update', fileTree)
      playgroundActions.setFiles(fileTree)

      // Reopen entry file when editor is mounted
      if (template.entryFile && this.editorInitialized) {
        const content = await this.filesystemManager.readFile(template.entryFile)
        await this.editor.openFile(template.entryFile, content)
      }

      if (this.preview) {
        await this.preview.start(template.commands.dev)
        if (!this.preview.hasFailed()) {
          this.setStatus('ready')
          playgroundActions.setStatus('ready')
        }
      }
    }
    catch (error) {
      console.error('Failed to reset to template:', error)
      this.events.emit('error', error as Error)
    }
  }

  /**
   * Open playground in StackBlitz using the official SDK
   * Uses current filesystem state (including user edits), not the original template
   * @see https://developer.stackblitz.com/platform/api/javascript-sdk
   */
  async openInStackBlitz(template: Template): Promise<void> {
    if (!this.filesystemManager) {
      return
    }

    // Get current files from the filesystem (includes user edits)
    const currentFiles = await this.filesystemManager.getAllFiles()

    // Remove leading slashes from file paths for StackBlitz compatibility
    const files: Record<string, string> = {}
    for (const [path, content] of Object.entries(currentFiles)) {
      const cleanPath = path.startsWith('/') ? path.slice(1) : path
      files[cleanPath] = content
    }

    // Determine the StackBlitz template type based on the project type
    const getStackBlitzTemplate = (): 'node' | 'javascript' | 'typescript' => {
      // Use 'node' template for projects that need npm/WebContainers
      // This includes React, Vue, Node.js, etc.
      if (template.id.includes('react') || template.id.includes('vue') || template.id.includes('node')) {
        return 'node'
      }
      // For vanilla JS projects without build tools
      if (template.id.includes('vanilla')) {
        return 'javascript'
      }
      // Default to node for full npm support
      return 'node'
    }

    // Get the entry file path without leading slash
    const entryFile = template.entryFile?.startsWith('/')
      ? template.entryFile.slice(1)
      : template.entryFile || 'index.js'

    const { default: sdk } = await import('@stackblitz/sdk')

    // Open project in StackBlitz using the SDK
    sdk.openProject(
      {
        title: template.name || template.id,
        description: template.description || `${template.name} playground`,
        template: getStackBlitzTemplate(),
        files,
      },
      {
        newWindow: true,
        openFile: entryFile,
      },
    )
  }

  /**
   * Get current editor content
   */
  getEditorContent(): string {
    return this.editor.getContent()
  }

  /**
   * Set editor content
   */
  setEditorContent(content: string): void {
    this.editor.setContent(content)
  }

  /**
   * Get the static template cache instance
   */
  static getTemplateCache(): TemplateCache {
    return PlaygroundEngine.templateCache
  }

  /**
   * Preload templates into cache for faster switching
   */
  static async preloadTemplates(
    templates: Template[],
  ): Promise<void> {
    for (const template of templates) {
      PlaygroundEngine.templateCache.set(template.id, template)
    }
    console.warn(`Preloaded ${templates.length} templates into cache`)
  }

  async cleanup(): Promise<void> {
    this.editor.flushPendingChanges()
    await this.waitForAllPendingWrites()
    this.stopAutoSave()

    this.editor.destroy()
    this.editorInitialized = false
    this.terminal.destroy()
    await this.preview?.stop()
    this.preview?.destroy()

    if (this.filesystemManager) {
      await this.clearFileSystem()
      this.filesystemManager.destroy()
    }

    await this.webcontainerManager.teardown()

    this.events.removeAllListeners()
    this.eventHandlersAttached = false
    this.pendingWrites.clear()
    this.fileWriteVersions.clear()

    this.filesystemManager = null
    this.preview = null
    this.currentTemplate = null
    this.pendingSnapshotRestore = null
    this.templateManager = null
    this.installedDependenciesHash = null

    // Reset stores
    playgroundActions.reset()
  }

  private async clearFileSystem(): Promise<void> {
    try {
      const instance = this.webcontainerManager.getInstance()
      if (!instance)
        return

      const files = await instance.fs.readdir('/', { withFileTypes: true })

      for (const file of files) {
        if (file.name === 'node_modules')
          continue

        try {
          await instance.fs.rm(file.name, { recursive: true, force: true })
        }
        catch (error) {
          console.warn(`Failed to remove ${file.name}:`, error)
        }
      }

      // Reset dependency cache since we might have cleared package.json
      this.installedDependenciesHash = null
    }
    catch (error) {
      console.warn('Failed to clear filesystem:', error)
    }
  }

  private async installDependencies(template: Template): Promise<void> {
    if (Object.keys(template.dependencies).length === 0 && Object.keys(template.devDependencies).length === 0) {
      return
    }

    // Compute hash of target template dependencies (both deps and devDeps)
    const sortedStringify = (obj: Record<string, string>) =>
      JSON.stringify(obj, Object.keys(obj).sort())
    const combinedHash = sortedStringify(template.dependencies)
      + sortedStringify(template.devDependencies)

    // Check if dependencies match what's already installed
    if (this.installedDependenciesHash === combinedHash) {
      return
    }

    try {
      const webcontainer = this.webcontainerManager.getInstance()
      if (!webcontainer) {
        throw new Error('WebContainer not initialized')
      }

      // Read existing package.json from mounted template files and preserve all custom fields
      let templatePackageJson: Record<string, unknown> = {}
      try {
        const content = await webcontainer.fs.readFile('/package.json', 'utf-8')
        templatePackageJson = JSON.parse(content)
      }
      catch {
        // Template has no package.json — build minimal one below
      }

      const packageJson: Record<string, unknown> = {
        ...templatePackageJson,
        name: templatePackageJson.name || template.id,
        version: templatePackageJson.version || '1.0.0',
        scripts: (templatePackageJson.scripts as Record<string, string> | undefined) || {},
        dependencies: {
          ...((templatePackageJson.dependencies as Record<string, string> | undefined) || {}),
          ...template.dependencies,
        },
        devDependencies: {
          ...((templatePackageJson.devDependencies as Record<string, string> | undefined) || {}),
          ...template.devDependencies,
        },
      }

      await webcontainer.fs.writeFile('/package.json', JSON.stringify(packageJson, null, 2))

      const installProcess = await webcontainer.spawn('npm', ['install'])

      // Capture output for error reporting and emit to terminal
      let output = ''
      // eslint-disable-next-line ts/no-this-alias
      const self = this
      const pipePromise = installProcess.output.pipeTo(
        new WritableStream({
          write(data) {
            output += data
            self.events.emit('process:output', {
              processId: 'npm-install',
              command: 'npm install',
              type: 'stdout',
              data,
              timestamp: Date.now(),
            })
          },
        }),
      ).catch((err) => {
        console.warn('[npm] output stream error:', err)
      })

      const [exitCode] = await Promise.all([installProcess.exit, pipePromise])

      if (exitCode !== 0) {
        console.error('npm install failed. Output:', output)
        const errorMsg = output.includes('EACCES')
          ? 'Permission denied. This may be a WebContainer limitation.'
          : output.includes('ERESOLVE')
            ? 'Dependency resolution failed. Check package versions.'
            : output.includes('404')
              ? 'Package not found. Check package names and versions.'
              : output || 'No error details available'

        throw new Error(
          `npm install failed with exit code ${exitCode}.\n${errorMsg}`,
        )
      }

      // Cache successful installation
      this.installedDependenciesHash = combinedHash
    }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      this.events.emit('error', new Error(`Failed to install dependencies: ${message}`))
      throw error
    }
  }

  private setupEventHandlers(): void {
    if (this.eventHandlersAttached)
      return
    this.eventHandlersAttached = true

    this.events.on('file:change', (path, content) => {
      if (path && !path.endsWith('/')) {
        void this.queueFileWrite(path, content).catch((error) => {
          console.error('Failed to update file:', error)
        })
      }
    })
  }

  private queueFileWrite(path: string, content: string): Promise<void> {
    this.fileWriteVersions.set(path, (this.fileWriteVersions.get(path) ?? 0) + 1)
    const previous = this.pendingWrites.get(path)
    const run = async () => {
      if (!this.filesystemManager) {
        throw new Error('Filesystem not initialized')
      }
      // Use silent: true to prevent circular file:change events
      await this.filesystemManager.writeFile(path, content, { silent: true })
    }
    const write = previous ? previous.then(run) : run()
    const tracked = write.catch(() => {}).finally(() => {
      if (this.pendingWrites.get(path) === tracked) {
        this.pendingWrites.delete(path)
      }
    })
    this.pendingWrites.set(path, tracked)
    return write
  }

  private async waitForPendingWrite(path: string): Promise<void> {
    let pending = this.pendingWrites.get(path)
    while (pending) {
      await pending
      pending = this.pendingWrites.get(path)
    }
  }

  private async waitForAllPendingWrites(): Promise<void> {
    while (this.pendingWrites.size > 0) {
      await Promise.all(Array.from(this.pendingWrites.values()))
    }
  }

  private setStatus(status: PlaygroundStatus): void {
    this.status = status
    this.events.emit('status:change', status)
  }

  private scheduleAutoSave(): void {
    if (!this.options.autoSave)
      return
    this.stopAutoSave()
    this.autoSaveSetupTimer = setTimeout(() => {
      this.autoSaveSetupTimer = null
      if (this.filesystemManager && this.currentTemplate) {
        this.enableAutoSave()
      }
    }, 3000)
  }

  private stopAutoSave(): void {
    if (this.autoSaveSetupTimer !== null) {
      clearTimeout(this.autoSaveSetupTimer)
      this.autoSaveSetupTimer = null
    }
    this.persistence.disableAutoSave()
  }

  private enableAutoSave(): void {
    const activePersistence = this.persistence
    activePersistence.enableAutoSave(
      async () => {
        if (!this.filesystemManager || !this.currentTemplate) {
          throw new Error('Cannot auto-save: playground not fully initialized')
        }

        return {
          version: 1,
          timestamp: Date.now(),
          files: await this.filesystemManager.getAllFiles(),
          openTabs: this.editor.getOpenTabs(),
          activeFile: this.editor.getActiveFile(),
          templateId: this.currentTemplate.id,
        }
      },
      this.options.autoSaveInterval,
    )
  }

  private async restoreOrOpenInitialFile(template: Template): Promise<void> {
    if (this.pendingSnapshotRestore && this.pendingSnapshotRestore.templateId === template.id) {
      const snapshot = this.pendingSnapshotRestore
      this.pendingSnapshotRestore = null
      await this.applySnapshotTabs(snapshot)
      return
    }

    if (template.entryFile && this.filesystemManager && this.editor.getActiveFile() !== template.entryFile) {
      try {
        const entryContent = await this.filesystemManager.readFile(template.entryFile)
        await this.editor.openFile(template.entryFile, entryContent)
      }
      catch (error) {
        console.error(`Failed to open entry file ${template.entryFile}:`, error)
      }
    }
  }

  private async applySnapshotTabs(snapshot: PlaygroundSnapshot): Promise<void> {
    for (const tab of snapshot.openTabs) {
      if (!isSafeSnapshotPath(tab) || !(tab in snapshot.files))
        continue
      await this.editor.openFile(tab, snapshot.files[tab])
    }

    if (snapshot.activeFile && isSafeSnapshotPath(snapshot.activeFile) && snapshot.activeFile in snapshot.files) {
      await this.editor.openFile(snapshot.activeFile, snapshot.files[snapshot.activeFile])
    }
  }
}
