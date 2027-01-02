import type { Extension } from '@codemirror/state'
import type { EventEmitter } from '../engine/EventEmitter'
import type { PlaygroundEvents } from '../engine/types'
import type { EditorAdapter, EditorOptions } from './EditorAdapter'
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { bracketMatching, defaultHighlightStyle, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'

/**
 * CodeMirror-based editor implementation
 */
export class CodeMirrorEditor implements EditorAdapter {
  private view: EditorView | null = null
  private events: EventEmitter<PlaygroundEvents>
  private activeFile: string = ''
  private openTabs: Set<string> = new Set()
  private states: Map<string, EditorState> = new Map()
  private baseExtensions: Extension[] = []
  private theme: 'light' | 'dark' = 'dark'
  private updateTimeout: ReturnType<typeof setTimeout> | null = null
  private pendingEdit: { path: string, content: string } | null = null
  private lineNumbersCompartment: Compartment
  private themeCompartment: Compartment
  private languageCompartment: Compartment
  private showLineNumbers: boolean = true
  private languageRequestId = 0
  private static grammarCache = new Map<string, () => Extension>()

  constructor(events: EventEmitter<PlaygroundEvents>) {
    this.events = events
    this.lineNumbersCompartment = new Compartment()
    this.themeCompartment = new Compartment()
    this.languageCompartment = new Compartment()
  }

  async initialize(container: HTMLElement, options: EditorOptions = {}): Promise<void> {
    this.theme = options.theme || 'dark'
    this.showLineNumbers = options.lineNumbers !== false

    // Idempotent re-attach if view already exists
    if (this.view) {
      if (this.view.dom.parentElement !== container) {
        container.appendChild(this.view.dom)
      }
      return
    }

    const extensions: Extension[] = [
      this.lineNumbersCompartment.of(this.showLineNumbers ? lineNumbers() : []),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      indentOnInput(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      syntaxHighlighting(classHighlighter),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      this.languageCompartment.of(javascript({ jsx: true, typescript: true })),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
      ]),
      this.themeCompartment.of(this.theme === 'dark' ? oneDark : []),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          this.handleContentChange(update.state.doc.toString())
        }
      }),
    ]

    if (options.tabSize && options.tabSize > 0) {
      extensions.push(EditorState.tabSize.of(options.tabSize))
      extensions.push(indentUnit.of(' '.repeat(options.tabSize)))
    }

    if (options.wordWrap && options.wordWrap !== 'off') {
      extensions.push(EditorView.lineWrapping)
    }

    // Apply font settings if provided
    if (options.fontSize || options.fontFamily) {
      const themeSpec: Record<string, Record<string, string>> = {}
      if (options.fontSize) {
        themeSpec['&'] = { fontSize: `${options.fontSize}px` }
      }
      if (options.fontFamily) {
        themeSpec['.cm-content'] = { fontFamily: options.fontFamily }
      }
      extensions.push(EditorView.theme(themeSpec))
    }

    // Apply read-only mode if specified
    if (options.readOnly) {
      extensions.push(EditorState.readOnly.of(true))
    }

    this.baseExtensions = extensions

    const state = EditorState.create({
      doc: '',
      extensions: this.baseExtensions,
    })

    this.view = new EditorView({
      state,
      parent: container,
    })
  }

  async openFile(path: string, content: string): Promise<void> {
    if (!this.view) {
      throw new Error('Editor not initialized')
    }

    // Flush any pending debounced edit for the previous file BEFORE switching
    this.flushPendingChanges()

    // Save the current file's EditorState (including undo history) even when re-opening the active file
    if (this.activeFile) {
      this.states.set(this.activeFile, this.view.state)
    }

    this.activeFile = path
    this.openTabs.add(path)

    const requestId = ++this.languageRequestId
    const syncLanguage = this.getLanguageExtension(path)
    const existingState = this.states.get(path)

    if (existingState) {
      this.view.setState(existingState)
      if (this.view.state.doc.toString() !== content) {
        this.view.dispatch({
          changes: {
            from: 0,
            to: this.view.state.doc.length,
            insert: content,
          },
          effects: [
            ...(syncLanguage ? [this.languageCompartment.reconfigure(syncLanguage)] : []),
            this.lineNumbersCompartment.reconfigure(this.showLineNumbers ? lineNumbers() : []),
            this.themeCompartment.reconfigure(this.theme === 'dark' ? oneDark : []),
          ],
        })
      }
      else {
        this.view.dispatch({
          effects: [
            ...(syncLanguage ? [this.languageCompartment.reconfigure(syncLanguage)] : []),
            this.lineNumbersCompartment.reconfigure(this.showLineNumbers ? lineNumbers() : []),
            this.themeCompartment.reconfigure(this.theme === 'dark' ? oneDark : []),
          ],
        })
      }
    }
    else {
      const nextState = EditorState.create({
        doc: content,
        extensions: this.baseExtensions,
      })
      this.view.setState(nextState)
      this.view.dispatch({
        effects: [
          ...(syncLanguage ? [this.languageCompartment.reconfigure(syncLanguage)] : []),
          this.lineNumbersCompartment.reconfigure(this.showLineNumbers ? lineNumbers() : []),
          this.themeCompartment.reconfigure(this.theme === 'dark' ? oneDark : []),
        ],
      })
      this.states.set(path, this.view.state)
    }

    if (!syncLanguage) {
      const loaded = await this.loadLanguageExtension(path)
      if (loaded && requestId === this.languageRequestId && this.view && this.activeFile === path) {
        this.view.dispatch({
          effects: this.languageCompartment.reconfigure(loaded),
        })
        this.states.set(path, this.view.state)
      }
    }
  }

  getContent(): string {
    if (!this.view)
      return ''
    return this.view.state.doc.toString()
  }

  setContent(content: string): void {
    if (!this.view)
      return

    this.view.dispatch({
      changes: {
        from: 0,
        to: this.view.state.doc.length,
        insert: content,
      },
    })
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
    this.states.delete(path)
  }

  setLineNumbers(show: boolean): void {
    this.showLineNumbers = show
    if (!this.view)
      return

    this.view.dispatch({
      effects: this.lineNumbersCompartment.reconfigure(
        show ? lineNumbers() : [],
      ),
    })
  }

  getLineNumbers(): boolean {
    return this.showLineNumbers
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme
    if (!this.view)
      return

    this.view.dispatch({
      effects: this.themeCompartment.reconfigure(
        theme === 'dark' ? oneDark : [],
      ),
    })
  }

  focus(): void {
    this.view?.focus()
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
    if (this.view) {
      this.view.destroy()
      this.view = null
    }
    this.activeFile = ''
    this.openTabs.clear()
    this.states.clear()
  }

  private handleContentChange(content: string): void {
    if (!this.activeFile)
      return

    // Snapshot path and content immediately so switching files never loses edits
    this.pendingEdit = { path: this.activeFile, content }

    if (this.updateTimeout !== null) {
      clearTimeout(this.updateTimeout)
    }

    this.updateTimeout = setTimeout(() => {
      this.updateTimeout = null
      if (this.pendingEdit) {
        const { path, content: nextContent } = this.pendingEdit
        this.pendingEdit = null
        this.events.emit('file:change', path, nextContent)
      }
    }, 300)
  }

  /**
   * Return an immediately available language extension, or null when a lazy
   * grammar needs to be imported on demand.
   */
  private getLanguageExtension(path: string): Extension | null {
    const ext = path.split('.').pop()?.toLowerCase()

    switch (ext) {
      case 'js':
      case 'mjs':
      case 'cjs':
        return javascript()
      case 'jsx':
        return javascript({ jsx: true })
      case 'ts':
      case 'mts':
      case 'cts':
        return javascript({ typescript: true })
      case 'tsx':
        return javascript({ jsx: true, typescript: true })
      case 'json':
      case 'html':
      case 'htm':
      case 'xml':
      case 'css':
      case 'scss':
      case 'less':
      case 'md':
      case 'markdown': {
        const key = this.getGrammarCacheKey(ext)
        const cached = key ? CodeMirrorEditor.grammarCache.get(key) : undefined
        return cached ? cached() : null
      }
      case 'vue':
      case 'svelte':
      case 'astro':
      default:
        // Safe fallback for SFC/unknown files (avoids @codemirror/lang-vue/@lezer mismatch)
        return javascript({ jsx: true, typescript: true })
    }
  }

  private getGrammarCacheKey(ext: string): 'json' | 'html' | 'css' | 'markdown' | null {
    switch (ext) {
      case 'json':
        return 'json'
      case 'html':
      case 'htm':
      case 'xml':
        return 'html'
      case 'css':
      case 'scss':
      case 'less':
        return 'css'
      case 'md':
      case 'markdown':
        return 'markdown'
      default:
        return null
    }
  }

  private async loadLanguageExtension(path: string): Promise<Extension | null> {
    const ext = path.split('.').pop()?.toLowerCase()
    const key = ext ? this.getGrammarCacheKey(ext) : null
    if (!key)
      return null

    const cached = CodeMirrorEditor.grammarCache.get(key)
    if (cached)
      return cached()

    let factory: () => Extension
    switch (key) {
      case 'json': {
        const { json } = await import('@codemirror/lang-json')
        factory = json
        break
      }
      case 'html': {
        const { html } = await import('@codemirror/lang-html')
        factory = html
        break
      }
      case 'css': {
        const { css } = await import('@codemirror/lang-css')
        factory = css
        break
      }
      case 'markdown': {
        const { markdown } = await import('@codemirror/lang-markdown')
        factory = markdown
        break
      }
    }

    CodeMirrorEditor.grammarCache.set(key, factory)
    return factory()
  }
}
