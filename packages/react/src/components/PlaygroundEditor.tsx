import { useStore } from '@nanostores/react'
import { $error } from '@setemiojo/playground-core'
import { useEffect, useRef } from 'react'
import { usePlaygroundContext } from '../context/PlaygroundContext'

function SwitchingIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 2H3v16h5v4l4-4h5l4-4V2zM11 11V7M15 11V7" />
    </svg>
  )
}

export function PlaygroundEditor() {
  const { engine, status, template } = usePlaygroundContext()
  const error = useStore($error)
  const containerRef = useRef<HTMLDivElement>(null)
  const mountedEngineRef = useRef<typeof engine>(null)
  const hasBeenReadyRef = useRef(false)

  useEffect(() => {
    if (status === 'ready') {
      hasBeenReadyRef.current = true
    }
  }, [status])

  useEffect(() => {
    if (containerRef.current && engine && status === 'ready' && mountedEngineRef.current !== engine) {
      mountedEngineRef.current = engine
      engine.mountEditor(containerRef.current).catch((err) => {
        console.error('Failed to mount editor:', err)
        mountedEngineRef.current = null
      })
    }
  }, [engine, status])

  const isSwitching = status === 'initializing' || status === 'installing'

  const switchingLabel = status === 'installing'
    ? `Installing ${template?.name ?? ''} dependencies…`
    : hasBeenReadyRef.current
      ? `Switching to ${template?.name ?? ''}…`
      : `Loading ${template?.name ?? 'playground'}…`

  return (
    <div className="playground-editor">
      <div ref={containerRef} className="editor-container" />
      {isSwitching && (
        <div className="editor-switching-overlay" aria-live="polite" aria-label={switchingLabel}>
          <div className="editor-switching-card">
            <span className="editor-switching-icon"><SwitchingIcon /></span>
            <span className="editor-switching-label">{switchingLabel}</span>
            <span className="editor-switching-dots">
              <span />
              <span />
              <span />
            </span>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="editor-switching-overlay" role="alert">
          <div className="editor-switching-card">
            <span className="editor-switching-label">{error?.message || 'Failed to load playground'}</span>
          </div>
        </div>
      )}
    </div>
  )
}
