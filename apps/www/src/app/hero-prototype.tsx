'use client'

// PROTOTYPE. Question: does the page turning into its own playground feel good?
// The page ("sheet") lies on top of the workspace. Opening shrinks the sheet
// into the preview slot; the live iframe loads inside the sheet at full size
// and replaces the static page once it has painted. Until then the real editor
// is already open, and headline edits show on the static page.

import type { ComponentType, ReactNode } from 'react'
import type { HeroSource } from '../hero/hero-template'
import type { LiveWorkspaceProps } from './live-workspace'
import { useCallback, useEffect, useRef, useState } from 'react'
// @ts-ignore The root tsconfig has no allowJs, so it can't read the .jsx source.
import Hero from '../hero/app.jsx'

export type Scheme = 'light' | 'dark'

const systemIsDark = () => matchMedia('(prefers-color-scheme: dark)').matches
const schemeMeta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!

function resolveScheme(): Scheme {
  const value = schemeMeta().content
  if (value === 'light' || value === 'dark')
    return value
  return systemIsDark() ? 'dark' : 'light'
}

function toggleStoredScheme() {
  const next: Scheme = resolveScheme() === 'dark' ? 'light' : 'dark'
  const matchesSystem = (next === 'dark') === systemIsDark()
  schemeMeta().content = matchesSystem ? 'light dark' : next
  try {
    if (matchesSystem)
      localStorage.removeItem('color-scheme')
    else
      localStorage.setItem('color-scheme', next)
  }
  catch {}
}

export function SourceListing({ code, linesHtml }: { code: string, linesHtml?: string[] }) {
  const lines = linesHtml ?? code.trimEnd().split('\n')
  return (
    <ol className="source-listing" aria-label="Source of this page">
      {linesHtml
        ? lines.map((html, i) => <li key={i} dangerouslySetInnerHTML={{ __html: html || ' ' }} />)
        : lines.map((line, i) => <li key={i}>{line || ' '}</li>)}
    </ol>
  )
}

interface ShellProps {
  status: ReactNode
  actions?: ReactNode
  files?: ReactNode
  editor: ReactNode
  terminal?: ReactNode
  onClose: () => void
}

export function WorkspaceShell({ status, actions, files, editor, terminal, onClose }: ShellProps) {
  return (
    <div className="workspace">
      <div className="bar">
        <span role="status">{status}</span>
        <div className="bar-actions">
          {actions}
          <button type="button" data-close onClick={onClose}>Back to the page</button>
        </div>
      </div>
      <div className="pane files">{files}</div>
      <div className="pane editor">{editor}</div>
      <div className="slot" data-slot />
      <div className="pane terminal">{terminal}</div>
    </div>
  )
}

const loadWorkspace = () => import('./live-workspace')

export function HeroPrototype({
  source,
  sourceLinesHtml,
  children,
}: {
  source: HeroSource
  sourceLinesHtml?: string[]
  children: ReactNode
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const warmedRef = useRef(false)
  const [frameSlot, setFrameSlot] = useState<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [live, setLive] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [headline, setHeadline] = useState<string>()
  const [scheme, setScheme] = useState<Scheme>('light')
  const [Workspace, setWorkspace] = useState<ComponentType<LiveWorkspaceProps> | null>(null)

  useEffect(() => {
    const sync = () => setScheme(resolveScheme())
    sync()
    const query = matchMedia('(prefers-color-scheme: dark)')
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  const toggleTheme = useCallback(() => {
    toggleStoredScheme()
    setScheme(resolveScheme())
  }, [])

  // Hover or focus starts the runtime early once, so the click has less to wait for.
  const warmUp = useCallback(() => {
    if (warmedRef.current)
      return
    warmedRef.current = true
    loadWorkspace()
      .then(module => module.preboot())
      .catch(() => {
        warmedRef.current = false
      })
  }, [])

  const openWorkspace = useCallback(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: reduce ? 'instant' : 'smooth' })
    setLoadError(false)
    setOpen(true)
    loadWorkspace()
      .then(module => setWorkspace(() => module.LiveWorkspace))
      .catch(() => setLoadError(true))
  }, [])

  const closeWorkspace = useCallback(() => setOpen(false), [])
  const markLive = useCallback(() => setLive(true), [])

  // Place the sheet: identity when closed, fitted to the preview slot when open.
  useEffect(() => {
    const sheet = sheetRef.current!
    const place = () => {
      const slot = workspaceRef.current?.querySelector('[data-slot]')?.getBoundingClientRect()
      if (!open || !slot) {
        sheet.style.transform = 'translate(0px, 0px) scale(1)'
        return
      }
      const { width: w, height: h, left, top } = sheet.parentElement!.getBoundingClientRect()
      const inset = w < 760 ? 12 : 24
      const scale = Math.min((slot.width - inset * 2) / w, (slot.height - inset * 2) / h)
      const x = slot.left - left + (slot.width - w * scale) / 2
      const y = slot.top - top + (slot.height - h * scale) / 2
      sheet.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
    }
    place()
    const onResize = () => {
      sheet.dataset.resizing = ''
      place()
      requestAnimationFrame(() => delete sheet.dataset.resizing)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])

  // Hand focus to whichever surface is now in charge (only when open toggles, never when `live` flips).
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open === wasOpen.current)
      return
    wasOpen.current = open
    if (open)
      workspaceRef.current?.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true })
    else
      sheetRef.current?.querySelector<HTMLElement>(live ? 'iframe' : '.edit')?.focus({ preventScroll: true })
  }, [open, live])

  return (
    <main>
      <div className="stage" data-open={open}>
        <div ref={workspaceRef} inert={!open}>
          {Workspace && frameSlot
            ? (
                <Workspace
                  source={source}
                  sourceLinesHtml={sourceLinesHtml}
                  scheme={scheme}
                  frameSlot={frameSlot}
                  live={live}
                  onHeadline={setHeadline}
                  onLive={markLive}
                  onEdit={openWorkspace}
                  onToggleTheme={toggleTheme}
                  onClose={closeWorkspace}
                />
              )
            : (
                <WorkspaceShell
                  status={loadError ? 'The workspace didn’t load.' : 'Starting the runtime'}
                  actions={loadError ? <button type="button" onClick={openWorkspace}>Try again</button> : undefined}
                  editor={<SourceListing code={source.jsx} linesHtml={sourceLinesHtml} />}
                  onClose={closeWorkspace}
                />
              )}
        </div>

        <div ref={sheetRef} className="sheet">
          <div ref={setFrameSlot} className="sheet-frame" inert={!live} />
          <div
            className="sheet-cover"
            data-hidden={live}
            inert={open || live}
            onPointerOver={e => (e.target as Element).closest('.edit') && warmUp()}
            onFocus={e => (e.target as Element).closest('.edit') && warmUp()}
          >
            <Hero headline={headline} onEdit={openWorkspace} onToggleTheme={toggleTheme} />
          </div>
        </div>
      </div>
      <div inert={open}>{children}</div>
    </main>
  )
}
