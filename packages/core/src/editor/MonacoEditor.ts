import type { EventEmitter } from '../engine/EventEmitter'
import type { PlaygroundEvents } from '../engine/types'
import type { EditorAdapter, EditorOptions } from './EditorAdapter'

// Monaco types - we use dynamic import to avoid bundling Monaco unless needed
type Monaco = typeof import('monaco-editor')
type IStandaloneCodeEditor = import('monaco-editor').editor.IStandaloneCodeEditor
type ITextModel = import('monaco-editor').editor.ITextModel

const MONACO_CDN_VERSION = '0.52.2'
const workerBlobUrls = new Set<string>()

function createCdnWorker(_label: string): Worker {
  const cdnBase = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_CDN_VERSION}/min`
  // Monaco's min/vs build uses workerMain.js with baseUrl (not esm/*.worker.js paths)
  const bootstrap = `self.MonacoEnvironment = { baseUrl: '${cdnBase}/' }; importScripts('${cdnBase}/vs/base/worker/workerMain.js');`

  const blob = new Blob([bootstrap], { type: 'application/javascript' })
  const objectUrl = URL.createObjectURL(blob)
  workerBlobUrls.add(objectUrl)
  const worker = new Worker(objectUrl)
  setTimeout(() => {
    if (workerBlobUrls.delete(objectUrl)) {
      URL.revokeObjectURL(objectUrl)
    }
  }, 1000)
  return worker
}

/**
 * Monaco Editor implementation
 * Provides a powerful, VS Code-like editing experience
 */
export class MonacoEditor implements EditorAdapter {
  private monaco: Monaco | null = null
  private editor: IStandaloneCodeEditor | null = null
  private events: EventEmitter<PlaygroundEvents>
  private activeFile: string = ''
  private openTabs: Set<string> = new Set()
  private models: Map<string, ITextModel> = new Map()
  private theme: 'light' | 'dark' = 'dark'
  private monochrome: boolean = false
  private showLineNumbers: boolean = true
  private updateTimeout: ReturnType<typeof setTimeout> | null = null
  private pendingEdit: { path: string, content: string } | null = null
  private resizeObserver: ResizeObserver | null = null
  private layoutRafId: number | null = null
  private layoutTimeouts: Array<ReturnType<typeof setTimeout>> = []
  private suppressChangeEvents = false

  constructor(events: EventEmitter<PlaygroundEvents>) {
    this.events = events
  }

  async initialize(container: HTMLElement, options: EditorOptions = {}): Promise<void> {
    this.theme = options.theme || 'dark'
    this.monochrome = options.monochrome === true
    this.showLineNumbers = options.lineNumbers !== false

    // Configure Monaco environment BEFORE importing
    this.configureMonacoEnvironment()

    // Dynamically import Monaco to enable code splitting (StandaloneServices is bundled inside monaco-editor)
    const monaco = await this.loadMonaco()
    this.monaco = monaco

    if (this.monochrome) {
      this.defineMonochromeThemes(monaco)
    }

    // Configure TypeScript/JavaScript defaults
    this.configureLanguageDefaults(monaco)

    // Create the editor instance
    this.editor = monaco.editor.create(container, {
      value: '',
      language: 'typescript',
      theme: this.resolveThemeName(),
      automaticLayout: true,
      minimap: {
        enabled: options.minimap !== false,
      },
      lineNumbers: this.showLineNumbers ? 'on' : 'off',
      fontSize: options.fontSize || 14,
      fontFamily: options.fontFamily || '\'JetBrains Mono\', \'Fira Code\', Menlo, Monaco, \'Courier New\', monospace',
      tabSize: options.tabSize || 2,
      wordWrap: options.wordWrap || 'on',
      readOnly: options.readOnly || false,
      scrollBeyondLastLine: false,
      renderWhitespace: 'selection',
      bracketPairColorization: {
        enabled: true,
      },
      padding: {
        top: 10,
        bottom: 10,
      },
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 0,
      overviewRulerBorder: false,
      overviewRulerLanes: 0,
      scrollbar: {
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10,
        useShadows: false,
      },
      suggestOnTriggerCharacters: true,
      quickSuggestions: true,
      formatOnPaste: true,
      formatOnType: true,
      fixedOverflowWidgets: true,
    })

    // Listen for content changes
    this.editor.onDidChangeModelContent(() => {
      if (!this.suppressChangeEvents) {
        this.handleContentChange()
      }
    })

    // Handle resize
    this.resizeObserver = new ResizeObserver(() => {
      this.editor?.layout()
    })
    this.resizeObserver.observe(container)

    // Force initial layout after a frame to ensure container has dimensions
    this.layoutRafId = requestAnimationFrame(() => {
      this.layoutRafId = null
      this.editor?.layout()
      monaco.editor.remeasureFonts()
    })

    // Additional layout and font remeasure after styles are fully loaded
    for (const delay of [100, 1000]) {
      const id = setTimeout(() => {
        this.editor?.layout()
        monaco.editor.remeasureFonts()
      }, delay)
      this.layoutTimeouts.push(id)
    }
  }

  /**
   * Dynamically load Monaco editor
   * This enables code splitting - Monaco is only loaded when needed
   */
  private async loadMonaco(): Promise<Monaco> {
    // Dynamic import for code splitting
    const monaco = await import('monaco-editor')
    return monaco
  }

  /**
   * Configure Monaco web workers
   * This sets up the worker environment for Monaco editor features like IntelliSense.
   */
  private configureMonacoEnvironment(): void {
    // `declare let MonacoEnvironment` in monaco's types is not a `var`, so it doesn't
    // appear on `typeof globalThis`. Cast to reach it without losing type safety.
    const g = globalThis as typeof globalThis & { MonacoEnvironment?: import('monaco-editor').Environment }

    // Skip if already configured
    if (g.MonacoEnvironment?.getWorker) {
      return
    }

    // Configure Monaco to use workers
    // We'll try Vite worker imports first, fallback to CDN
    g.MonacoEnvironment = {
      getWorker: async (_workerId: string, label: string) => {
        // Try to use Vite worker imports (recommended for Vite-based hosts).
        // The ?worker suffix is Vite-only; Turbopack ignores them and falls through to the CDN bootstrap.
        try {
          if (label === 'json') {
            // @ts-ignore - ?worker is a Vite-specific import suffix, no type decls available
            const w = await import(/* turbopackIgnore: true */ 'monaco-editor/esm/vs/language/json/json.worker?worker')
            // eslint-disable-next-line new-cap
            return new w.default()
          }
          if (label === 'css' || label === 'scss' || label === 'less') {
            // @ts-ignore
            const w = await import(/* turbopackIgnore: true */ 'monaco-editor/esm/vs/language/css/css.worker?worker')
            // eslint-disable-next-line new-cap
            return new w.default()
          }
          if (label === 'html' || label === 'handlebars' || label === 'razor') {
            // @ts-ignore
            const w = await import(/* turbopackIgnore: true */ 'monaco-editor/esm/vs/language/html/html.worker?worker')
            // eslint-disable-next-line new-cap
            return new w.default()
          }
          if (label === 'typescript' || label === 'javascript') {
            // @ts-ignore
            const w = await import(/* turbopackIgnore: true */ 'monaco-editor/esm/vs/language/typescript/ts.worker?worker')
            // eslint-disable-next-line new-cap
            return new w.default()
          }
          // @ts-ignore
          const w = await import(/* turbopackIgnore: true */ 'monaco-editor/esm/vs/editor/editor.worker?worker')
          // eslint-disable-next-line new-cap
          return new w.default()
        }
        catch {
          // Fallback to CDN workerMain.js bootstrap when Vite ?worker imports aren't available
          return createCdnWorker(label)
        }
      },
    }
  }

  /**
   * Configure TypeScript/JavaScript language defaults
   */
  private configureLanguageDefaults(monaco: Monaco): void {
    // TypeScript compiler options
    const tsDefaults = monaco.languages.typescript.typescriptDefaults
    tsDefaults.setCompilerOptions({
      ...tsDefaults.getCompilerOptions(),
      target: monaco.languages.typescript.ScriptTarget.ESNext,
      module: monaco.languages.typescript.ModuleKind.ESNext,
      moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
      allowNonTsExtensions: true,
      allowJs: true,
      checkJs: false,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
      reactNamespace: 'React',
      allowSyntheticDefaultImports: true,
      skipLibCheck: true,
      isolatedModules: true,
    })

    // JavaScript compiler options
    const jsDefaults = monaco.languages.typescript.javascriptDefaults
    jsDefaults.setCompilerOptions({
      ...jsDefaults.getCompilerOptions(),
      target: monaco.languages.typescript.ScriptTarget.ESNext,
      module: monaco.languages.typescript.ModuleKind.ESNext,
      allowNonTsExtensions: true,
      allowJs: true,
      checkJs: false,
      jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
    })

    // Enable validation
    tsDefaults.setDiagnosticsOptions({
      noSemanticValidation: false,
      noSyntaxValidation: false,
    })

    jsDefaults.setDiagnosticsOptions({
      noSemanticValidation: false,
      noSyntaxValidation: false,
    })
  }

  async openFile(path: string, content: string): Promise<void> {
    if (!this.editor || !this.monaco) {
      throw new Error('Editor not initialized')
    }

    // Flush any pending debounced edit for the previous file BEFORE switching
    this.flushPendingChanges()

    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    this.activeFile = path
    this.openTabs.add(path)

    // Get or create model for this file
    let model = this.models.get(path)
    const language = this.getLanguageFromPath(path)
    const uri = this.monaco.Uri.file(normalizedPath)

    if (!model) {
      model = this.monaco.editor.getModel(uri) ?? undefined

      if (!model) {
        model = this.monaco.editor.createModel(content, language, uri)
      }
      this.models.set(path, model)
    }

    // Only update model text if it actually differs, preserving undo stack
    if (model.getValue() !== content) {
      this.suppressChangeEvents = true
      try {
        model.setValue(content)
      }
      finally {
        this.suppressChangeEvents = false
      }
    }

    // Set the model on the editor
    this.editor.setModel(model)

    // Remeasure fonts when switching files (helps with rendering)
    this.monaco.editor.remeasureFonts()
  }

  getContent(): string {
    return this.editor?.getValue() || ''
  }

  setContent(content: string): void {
    if (!this.editor)
      return

    const model = this.editor.getModel()
    if (model) {
      // Use pushEditOperations to preserve undo stack
      model.pushEditOperations(
        [],
        [{
          range: model.getFullModelRange(),
          text: content,
        }],
        () => null,
      )
    }
  }

  getActiveFile(): string {
    return this.activeFile
  }

  getOpenTabs(): string[] {
    return Array.from(this.openTabs)
  }

  closeTab(path: string): void {
    if (this.activeFile === path) {
      this.flushPendingChanges()
    }
    this.openTabs.delete(path)

    // Dispose the model
    const model = this.models.get(path)
    if (model) {
      model.dispose()
      this.models.delete(path)
    }
  }

  setLineNumbers(show: boolean): void {
    this.showLineNumbers = show
    this.editor?.updateOptions({
      lineNumbers: show ? 'on' : 'off',
    })
  }

  getLineNumbers(): boolean {
    return this.showLineNumbers
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme
    this.monaco?.editor.setTheme(this.resolveThemeName())
  }

  private resolveThemeName(): string {
    if (this.monochrome) {
      return this.theme === 'dark' ? 'playground-mono-dark' : 'playground-mono-light'
    }
    return this.theme === 'dark' ? 'vs-dark' : 'vs'
  }

  private defineMonochromeThemes(monaco: Monaco): void {
    const createRules = (ink: string, quiet: string) => [
      { token: '', foreground: ink },
      { token: 'keyword', foreground: ink, fontStyle: 'bold' },
      { token: 'storage', foreground: ink, fontStyle: 'bold' },
      { token: 'type', foreground: ink, fontStyle: 'bold' },
      { token: 'tag', foreground: ink, fontStyle: 'bold' },
      { token: 'comment', foreground: quiet, fontStyle: 'italic' },
      { token: 'delimiter', foreground: quiet },
      { token: 'punctuation', foreground: quiet },
    ]

    monaco.editor.defineTheme('playground-mono-light', {
      base: 'vs',
      inherit: false,
      rules: createRules('000000', '666666'),
      colors: {
        'editor.background': '#ffffff',
        'editor.foreground': '#000000',
        'editorLineNumber.foreground': '#666666',
        'editorLineNumber.activeForeground': '#000000',
        'editorCursor.foreground': '#000000',
        'editor.lineHighlightBackground': '#ececec',
        'editor.selectionBackground': '#bbbbbb',
        'editor.inactiveSelectionBackground': '#dddddd',
        'editorIndentGuide.background': '#d9d9d9',
      },
    })

    monaco.editor.defineTheme('playground-mono-dark', {
      base: 'vs-dark',
      inherit: false,
      rules: createRules('ffffff', 'a3a3a3'),
      colors: {
        'editor.background': '#000000',
        'editor.foreground': '#ffffff',
        'editorLineNumber.foreground': '#a3a3a3',
        'editorLineNumber.activeForeground': '#ffffff',
        'editorCursor.foreground': '#ffffff',
        'editor.lineHighlightBackground': '#1c1c1c',
        'editor.selectionBackground': '#555555',
        'editor.inactiveSelectionBackground': '#333333',
        'editorIndentGuide.background': '#333333',
      },
    })
  }

  focus(): void {
    this.editor?.focus()
  }

  flushPendingChanges(): void {
    if (this.updateTimeout !== null) {
      clearTimeout(this.updateTimeout)
      this.updateTimeout = null
    }
    if (this.pendingEdit) {
      const { path, content } = this.pendingEdit
      this.pendingEdit = null
      if (path) {
        this.events.emit('file:change', path, content)
      }
    }
  }

  destroy(): void {
    this.flushPendingChanges()

    if (this.layoutRafId !== null) {
      cancelAnimationFrame(this.layoutRafId)
      this.layoutRafId = null
    }
    for (const id of this.layoutTimeouts) {
      clearTimeout(id)
    }
    this.layoutTimeouts = []

    // Disconnect resize observer
    if (this.resizeObserver) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }

    // Dispose all models
    for (const model of this.models.values()) {
      model.dispose()
    }
    this.models.clear()

    // Dispose editor
    if (this.editor) {
      this.editor.dispose()
      this.editor = null
    }

    for (const url of workerBlobUrls) {
      URL.revokeObjectURL(url)
    }
    workerBlobUrls.clear()

    this.activeFile = ''
    this.openTabs.clear()
  }

  /**
   * Add type definitions for external libraries
   * Useful for providing IntelliSense for npm packages
   */
  addTypeDefinitions(path: string, content: string): void {
    if (!this.monaco)
      return

    this.monaco.languages.typescript.typescriptDefaults.addExtraLib(
      content,
      `file://${path}`,
    )
  }

  /**
   * Get Monaco editor instance for advanced customization
   */
  getEditorInstance(): IStandaloneCodeEditor | null {
    return this.editor
  }

  /**
   * Get Monaco instance for advanced customization
   */
  getMonacoInstance(): Monaco | null {
    return this.monaco
  }

  private handleContentChange(): void {
    if (!this.activeFile)
      return

    this.pendingEdit = { path: this.activeFile, content: this.getContent() }

    if (this.updateTimeout !== null) {
      clearTimeout(this.updateTimeout)
    }

    this.updateTimeout = setTimeout(() => {
      this.updateTimeout = null
      if (this.pendingEdit) {
        const { path, content } = this.pendingEdit
        this.pendingEdit = null
        this.events.emit('file:change', path, content)
      }
    }, 300)
  }

  /**
   * Get Monaco language ID from file path
   */
  private getLanguageFromPath(path: string): string {
    const ext = path.split('.').pop()?.toLowerCase()

    const languageMap: Record<string, string> = {
      js: 'javascript',
      mjs: 'javascript',
      cjs: 'javascript',
      jsx: 'javascript',
      ts: 'typescript',
      mts: 'typescript',
      cts: 'typescript',
      tsx: 'typescript',
      json: 'json',
      html: 'html',
      htm: 'html',
      css: 'css',
      scss: 'scss',
      less: 'less',
      md: 'markdown',
      markdown: 'markdown',
      vue: 'html', // Basic Vue support
      svelte: 'html', // Basic Svelte support
      xml: 'xml',
      yaml: 'yaml',
      yml: 'yaml',
    }

    return languageMap[ext || ''] || 'plaintext'
  }
}
