'use client'

import type { HeroSource } from '../hero/hero-template'
import type { Scheme } from './hero-prototype'
import { $error, PlaygroundEngine } from '@setemiojo/playground-core'
import { Playground, PlaygroundFileTree, Terminal, usePlaygroundContext } from '@setemiojo/playground-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createHeroTemplate, readHeadline } from '../hero/hero-template'
import { SourceListing, WorkspaceShell } from './hero-prototype'

export const preboot = () => PlaygroundEngine.preboot()

export interface LiveWorkspaceProps {
  source: HeroSource
  sourceLinesHtml?: string[]
  scheme: Scheme
  frameSlot: HTMLElement
  live: boolean
  onHeadline: (headline: string | undefined) => void
  onLive: () => void
  onEdit: () => void
  onToggleTheme: () => void
  onClose: () => void
}

const OPTIONS = {
  theme: 'light', // Colours come from globals.css in both schemes.
  editorOptions: { fontSize: 14, tabSize: 2, wordWrap: 'on' },
} as const

const ENTRY = '/src/app.jsx'

// Put the visitor's cursor on the headline, unless they've moved on already.
function selectHeadline(editor: HTMLElement) {
  if (!document.activeElement?.matches('[data-close], body') || !matchMedia('(hover: hover)').matches)
    return
  const line = [...editor.querySelectorAll('.cm-line')].find(el => el.textContent?.includes('headline = '))
  const text = line && [...line.querySelectorAll('span')].find(el => /^['"`].*['"`]$/.test(el.textContent ?? ''))?.firstChild
  if (!text)
    return
  editor.querySelector<HTMLElement>('.cm-content')?.focus({ preventScroll: true })
  getSelection()?.setBaseAndExtent(text, 1, text, text.textContent!.length - 1)
}

const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']

function terminalTheme(scheme: Scheme) {
  const [ink, paper] = scheme === 'dark' ? ['#ffffff', '#000000'] : ['#000000', '#ffffff']
  const ansi = ANSI.flatMap(name => [[name, ink], [`bright${name[0].toUpperCase()}${name.slice(1)}`, ink]])
  return { background: paper, foreground: ink, cursor: paper, cursorAccent: paper, ...Object.fromEntries(ansi) }
}

export function LiveWorkspace(props: LiveWorkspaceProps) {
  const template = useMemo(() => createHeroTemplate(props.source), [props.source])
  return (
    <Playground template={template} options={OPTIONS}>
      <Panes {...props} />
    </Playground>
  )
}

function Panes({ source, sourceLinesHtml, scheme, frameSlot, live, onHeadline, onLive, onEdit, onToggleTheme, onClose }: LiveWorkspaceProps) {
  const { engine, status, previewUrl, terminalMessages, resetCode } = usePlaygroundContext()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const editorMounted = useRef(false)
  const [editorShown, setEditorShown] = useState(false)
  const theme = useMemo(() => terminalTheme(scheme), [scheme])
  const previewOrigin = useMemo(() => {
    if (!previewUrl)
      return null
    try {
      return new URL(previewUrl).origin
    }
    catch {
      return null
    }
  }, [previewUrl])

  useEffect(() => {
    if (engine && previewUrl && frameRef.current)
      engine.mountPreview(frameRef.current)
  }, [engine, previewUrl])

  useEffect(() => {
    if (!previewOrigin)
      return
    const postScheme = () =>
      frameRef.current?.contentWindow?.postMessage({ source: 'hero-host', scheme }, previewOrigin)
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow || event.origin !== previewOrigin || event.data?.source !== 'hero')
        return
      if (event.data.type === 'ready')
        postScheme()
      if (event.data.type === 'painted')
        onLive()
      if (event.data.type === 'edit')
        onEdit()
      if (event.data.type === 'theme')
        onToggleTheme()
    }
    window.addEventListener('message', onMessage)
    if (live)
      postScheme()
    return () => window.removeEventListener('message', onMessage)
  }, [scheme, live, previewOrigin, onLive, onEdit, onToggleTheme])

  // <PlaygroundEditor> waits for 'ready'. The files are on disk as soon as the
  // install starts, so mount the engine's editor then and let people type.
  useEffect(() => {
    if (!engine || editorMounted.current || (status !== 'installing' && status !== 'ready'))
      return
    editorMounted.current = true
    engine.mountEditor(editorRef.current!).then(() => {
      setEditorShown(true)
      selectHeadline(editorRef.current!)
    }).catch(console.error)
  }, [engine, status])

  useEffect(() => engine?.on('file:change', (path, content) => {
    if (path === ENTRY)
      onHeadline(readHeadline(content))
  }), [engine, onHeadline])

  return (
    <>
      {createPortal(<iframe ref={frameRef} title="This page, running live" />, frameSlot)}
      <WorkspaceShell
        status={statusText(status, live)}
        actions={live && <button type="button" onClick={resetCode}>Undo all edits</button>}
        files={<PlaygroundFileTree />}
        editor={(
          <>
            <div className="playground-editor">
              <div ref={editorRef} className="editor-container" />
            </div>
            {!editorShown && <SourceListing code={source.jsx} linesHtml={sourceLinesHtml} />}
          </>
        )}
        terminal={<Terminal messages={terminalMessages} theme={theme} fontFamily="'JetBrains Mono Variable', 'JetBrains Mono', monospace" fontSize={12} />}
        onClose={onClose}
      />
    </>
  )
}

function statusText(status: string, live: boolean) {
  if (status === 'error') {
    return $error.get()?.message.includes('iOS')
      ? 'Live editing isn’t available on iPhone or iPad yet. You can still read the source.'
      : 'The runtime didn’t start. Reload the page to try again.'
  }
  if (live)
    return 'Live. Change anything.'
  if (status === 'installing' || status === 'ready')
    return 'Change the headline. The rest goes live in a moment.'
  return 'Starting the runtime'
}
