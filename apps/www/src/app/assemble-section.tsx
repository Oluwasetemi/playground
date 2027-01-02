'use client'

import type { FileNode, PlaygroundEngine } from '@setemiojo/playground-core'
import type { ConsoleMessage, PlaygroundStableValue, PlaygroundVolatileValue } from '@setemiojo/playground-react'
import type { ReactNode } from 'react'
import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import './assemble-section.css'

const PIECES = [
  { id: 'files', tag: 'PlaygroundFileTree', name: 'file tree' },
  { id: 'editor', tag: 'PlaygroundEditor', name: 'editor' },
  { id: 'panel', tag: 'PlaygroundPanel', name: 'output panel' },
] as const

type PieceId = typeof PIECES[number]['id']
type Framework = 'react' | 'vue'

const FRAMEWORKS: { id: Framework, name: string, open: string[] }[] = [
  { id: 'react', name: 'React', open: ['<Playground template={page}>', '  <div className="frame">'] },
  { id: 'vue', name: 'Vue', open: ['<Playground :template="page">', '  <div class="frame">'] },
]

const ALLOWED_CONSOLE_TYPES = new Set<ConsoleMessage['type']>(['log', 'info', 'warn', 'error'])

// A page with no packages to install, so these parts work without the runtime.
// Only one runtime can exist per page, and the hero has it.
const SAMPLE: Record<string, string> = {
  '/index.html': `<link rel="stylesheet" href="style.css">

<h1>Hello there</h1>
<button>Change the colour</button>

<script src="script.js"></script>
`,
  '/style.css': `body {
  min-height: 100vh;
  margin: 0;
  display: grid;
  place-content: center;
  gap: 16px;
  background: hsl(48 100% 55%);
  font-family: system-ui;
}

button {
  padding: 12px;
  font: inherit;
}
`,
  '/script.js': `const button = document.querySelector('button')

button.onclick = () => {
  const hue = Math.round(Math.random() * 360)
  document.body.style.background = \`hsl(\${hue} 100% 65%)\`
  console.log('Hue', hue)
}
`,
}

const FILES: FileNode[] = Object.keys(SAMPLE).map(path => ({ name: path.slice(1), path, type: 'file' }))

const FORWARD_CONSOLE = `<script>
for (const type of ['log', 'info', 'warn', 'error']) {
  const print = console[type]
  console[type] = (...args) => { print(...args); parent.postMessage({ source: 'sample', type, text: args.map(String).join(' ') }, '*') }
}
addEventListener('error', event => console.error(event.message))
</script>`

export function buildPage(files: Record<string, string>) {
  const script = files['/script.js'].replace(/<\/script/gi, '<\\/script')
  const style = files['/style.css'].replace(/<\/style/gi, '<\\/style')
  return `<!doctype html>${FORWARD_CONSOLE}${files['/index.html']
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>${style}</style>`)
    .replace('<script src="script.js"></script>', () => `<script>${script}</script>`)}`
}

async function loadKit() {
  const [core, ui] = await Promise.all([
    import('@setemiojo/playground-core'),
    import('@setemiojo/playground-react'),
  ])
  return { core, ui }
}

type Kit = Awaited<ReturnType<typeof loadKit>>

// Let the browser morph the pieces to their new places.
function withTransition(update: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return
  }
  // A quick second press skips the first transition, which rejects `ready`.
  document.startViewTransition(() => flushSync(update)).ready.catch(() => {})
}

class PiecesErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="frame-empty">
          <p>The preview hit an error.</p>
          <button type="button" onClick={() => this.setState({ hasError: false })}>Reset preview</button>
        </div>
      )
    }
    return this.props.children
  }
}

export interface AssembleSectionProps {
  snippetOpenHtml?: Record<Framework, string[]>
  pieceTagsHtml?: Record<PieceId, string>
  installHtml?: Record<Framework, string>
  closeDivHtml?: string
  closePlaygroundHtml?: string
}

export function AssembleSection({
  snippetOpenHtml,
  pieceTagsHtml,
  installHtml,
  closeDivHtml,
  closePlaygroundHtml,
}: AssembleSectionProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const kitPromiseRef = useRef<Promise<Kit> | null>(null)
  const [framework, setFramework] = useState<Framework>('react')
  const [added, setAdded] = useState<PieceId[]>([])
  const [kit, setKit] = useState<Kit | null>(null)
  const [loadError, setLoadError] = useState(false)
  const { open } = FRAMEWORKS.find(option => option.id === framework)!

  const ensureKit = useCallback(() => {
    if (kit || kitPromiseRef.current)
      return
    setLoadError(false)
    const promise = loadKit()
    kitPromiseRef.current = promise
    promise.then(setKit).catch(() => {
      kitPromiseRef.current = null
      setLoadError(true)
    })
  }, [kit])

  // Load only once the preview frame itself enters the viewport (not the 88px hero peek).
  useEffect(() => {
    if (!frameRef.current || kit)
      return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting)
        return
      observer.disconnect()
      ensureKit()
    }, { rootMargin: '0px' })
    observer.observe(frameRef.current)
    return () => observer.disconnect()
  }, [ensureKit, kit])

  const toggle = (id: PieceId) => {
    ensureKit()
    withTransition(() => {
      setAdded(current => current.includes(id) ? current.filter(other => other !== id) : [...current, id])
    })
  }

  const installCommand = `npm install @setemiojo/playground-${framework} @setemiojo/playground-templates`

  return (
    <section className="assemble" aria-labelledby="assemble-title">
      <h2 id="assemble-title">Add a line, get a piece.</h2>

      <div className="assemble-body">
        <div className="assemble-code">
          <p>
            The file tree, editor and output panel are separate components.
            Use the ones you need and arrange them with your own CSS.
          </p>

          <fieldset className="framework">
            <legend>Framework</legend>
            {FRAMEWORKS.map(option => (
              <label key={option.id}>
                <input
                  type="radio"
                  name="framework"
                  checked={framework === option.id}
                  onChange={() => setFramework(option.id)}
                />
                {option.name}
              </label>
            ))}
          </fieldset>

          <div className="snippet">
            {open.map((line, i) => (
              snippetOpenHtml?.[framework]?.[i]
                ? <code key={line} dangerouslySetInnerHTML={{ __html: snippetOpenHtml[framework][i] }} />
                : <code key={line}>{line}</code>
            ))}
            {PIECES.map(piece => (
              <button
                key={piece.id}
                type="button"
                aria-pressed={added.includes(piece.id)}
                onPointerOver={ensureKit}
                onFocus={ensureKit}
                onClick={() => toggle(piece.id)}
              >
                <span className="sr-only">{`Toggle ${piece.name}: `}</span>
                {pieceTagsHtml?.[piece.id]
                  ? <code dangerouslySetInnerHTML={{ __html: pieceTagsHtml[piece.id] }} />
                  : <code>{`    <${piece.tag} />`}</code>}
              </button>
            ))}
            {closeDivHtml ? <code dangerouslySetInnerHTML={{ __html: closeDivHtml }} /> : <code>{'  </div>'}</code>}
            {closePlaygroundHtml ? <code dangerouslySetInnerHTML={{ __html: closePlaygroundHtml }} /> : <code>{'</Playground>'}</code>}
          </div>

          <CopyCommand
            command={installCommand}
            html={installHtml?.[framework]}
            label={`Copy ${framework} install command`}
          />
        </div>

        <figure>
          <div ref={frameRef} className="frame">
            {added.length === 0 && <p className="frame-empty">Press a line with a plus to add it here.</p>}
            {added.length > 0 && !kit && !loadError && <p className="frame-empty" role="status">Loading components…</p>}
            {added.length > 0 && !kit && loadError && (
              <div className="frame-empty" role="alert">
                <p>The components didn’t load.</p>
                <button type="button" onClick={ensureKit}>Try again</button>
              </div>
            )}
            {kit && (
              <PiecesErrorBoundary>
                <Pieces kit={kit} added={added} />
              </PiecesErrorBoundary>
            )}
          </div>
          <figcaption>These are the real components, running a small HTML page you can edit.</figcaption>
        </figure>
      </div>
    </section>
  )
}

export function CopyCommand({ command, html, label }: { command: string, html?: string, label?: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied)
      return
    const timer = setTimeout(setCopied, 2000, false)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <div className="install">
      {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{command}</code>}
      <button
        type="button"
        aria-label={label}
        onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(true), () => {})}
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  )
}

function Pieces({ kit, added }: { kit: Kit, added: PieceId[] }) {
  const { core, ui } = kit
  const [files, setFiles] = useState(SAMPLE)
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null)
  const [messages, setMessages] = useState<ConsoleMessage[]>([])
  const filesRef = useRef(files)
  const activeRef = useRef('/index.html')
  // The markup alone is not enough: a remounted panel is a new iframe with the same HTML.
  const lastRenderRef = useRef<{ frame: HTMLIFrameElement, html: string } | null>(null)

  const { events, editor } = useMemo(() => {
    const events = new core.EventEmitter()
    return { events, editor: new core.CodeMirrorEditor(events) }
  }, [core])

  // The parts only ask the engine for these two things.
  const engine = useMemo(() => ({
    async mountEditor(container: HTMLElement) {
      await editor.initialize(container, { theme: 'light', wordWrap: 'on' })
      await editor.openFile(activeRef.current, filesRef.current[activeRef.current])
    },
    mountPreview: setFrame,
  }) as unknown as PlaygroundEngine, [editor])

  useEffect(() => events.on('file:change', (path: string, content: string) => {
    filesRef.current = { ...filesRef.current, [path]: content }
    setFiles(filesRef.current)
  }), [events])

  // PlaygroundPanel never clears its preview, so drop the detached iframe with the piece.
  useEffect(() => {
    if (!added.includes('panel'))
      setFrame(null)
  }, [added])

  useEffect(() => {
    if (!frame)
      return
    const onMessage = ({ source, data }: MessageEvent) => {
      if (source !== frame.contentWindow || data?.source !== 'sample')
        return
      const type = ALLOWED_CONSOLE_TYPES.has(data.type) ? data.type : 'log'
      const text = typeof data.text === 'string' ? data.text : String(data.text ?? '')
      setMessages(current => [...current, { type, text, timestamp: Date.now() }].slice(-200))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [frame])

  useEffect(() => {
    if (!frame) {
      lastRenderRef.current = null
      return
    }
    const nextHtml = buildPage(files)
    const sameFrame = lastRenderRef.current?.frame === frame
    if (sameFrame && lastRenderRef.current?.html === nextHtml)
      return
    // A new iframe has to be filled immediately. Debounce only edits on the iframe already showing.
    const delay = sameFrame ? 150 : 0
    const timer = setTimeout(() => {
      lastRenderRef.current = { frame, html: nextHtml }
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.srcdoc = nextHtml
    }, delay)
    return () => clearTimeout(timer)
  }, [frame, files])

  const stable = useMemo<PlaygroundStableValue>(() => {
    const unused = async () => {}
    return {
      async openFile(path) {
        activeRef.current = path
        if (document.querySelector('.assemble .cm-editor'))
          await editor.openFile(path, filesRef.current[path])
      },
      clearConsole: () => setMessages([]),
      clearTerminal: () => {},
      toggleLineNumbers: () => {},
      updateFile: unused,
      saveSnapshot: unused,
      formatCode: unused,
      resetCode: unused,
      openInStackBlitz: unused,
      hiddenFiles: [],
    }
  }, [editor])

  const volatile: PlaygroundVolatileValue = {
    engine,
    status: 'ready',
    files: FILES,
    previewUrl: window.location.origin,
    showLineNumbers: true,
    consoleMessages: messages,
    terminalMessages: [],
    template: null,
  }

  const parts = {
    files: <ui.PlaygroundFileTree />,
    editor: <ui.PlaygroundEditor />,
    panel: <ui.PlaygroundPanel />,
  }

  return (
    <ui.PlaygroundStableContext.Provider value={stable}>
      <ui.PlaygroundVolatileContext.Provider value={volatile}>
        {PIECES.filter(piece => added.includes(piece.id)).map(({ id }) => (
          <div key={id} className={`piece piece-${id}`} style={{ viewTransitionName: `piece-${id}` }}>
            {parts[id]}
          </div>
        ))}
      </ui.PlaygroundVolatileContext.Provider>
    </ui.PlaygroundStableContext.Provider>
  )
}
