import { useEffect, useMemo, useRef, useState } from 'react'
import { usePlaygroundContext } from '../context/PlaygroundContext'
import { Terminal } from './Terminal'

export type PanelTab = 'result' | 'console' | 'terminal'
export type ConsoleFilter = 'all' | 'log' | 'warn' | 'error' | 'info'

export interface PlaygroundPanelProps {
  defaultTab?: PanelTab
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

function getSafePreviewUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href
    }
    return null
  }
  catch {
    return null
  }
}

function ErrorIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="5.5" fill="#f44336" />
      <path d="M4 4l4 4M8 4l-4 4" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function WarnIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M6 1L11.2 10H.8L6 1z" fill="#f9a825" />
      <path d="M6 4.5v2.5M6 8.5v.5" stroke="#1a1a1a" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function InfoIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="5.5" fill="#1976d2" />
      <path d="M6 5v4M6 3.5v.5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function LogIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 4h8M2 6h6M2 8h7" stroke="#9e9e9e" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function ClearIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M15 9l-6 6M9 9l6 6" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  )
}

function ExternalLinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  )
}

export function PlaygroundPanel({ defaultTab = 'result' }: PlaygroundPanelProps) {
  const { engine, previewUrl, status, consoleMessages, clearConsole, terminalMessages } = usePlaygroundContext()
  const [activeTab, setActiveTab] = useState<PanelTab>(defaultTab)
  const [terminalMounted, setTerminalMounted] = useState(defaultTab === 'terminal')
  const [filter, setFilter] = useState<ConsoleFilter>('all')
  const [inputUrl, setInputUrl] = useState('')
  const [iframeLoading, setIframeLoading] = useState(false)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const lastUrlRef = useRef<string | null>(null)
  const lastEngineRef = useRef<typeof engine>(null)
  const consoleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const shouldMount
      = iframeRef.current
        && engine
        && previewUrl
        && (previewUrl !== lastUrlRef.current || engine !== lastEngineRef.current)

    if (shouldMount && iframeRef.current) {
      engine.mountPreview(iframeRef.current)
      lastUrlRef.current = previewUrl
      lastEngineRef.current = engine
    }
  }, [engine, previewUrl])

  // Keep URL input in sync when the server URL changes (new template boot / switch)
  useEffect(() => {
    if (previewUrl) {
      setInputUrl(previewUrl)
      setIframeLoading(true)
    }
  }, [previewUrl])

  useEffect(() => {
    if (consoleRef.current && activeTab === 'console') {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight
    }
  }, [consoleMessages, activeTab])

  const errorCount = useMemo(
    () => consoleMessages.filter(m => m.type === 'error').length,
    [consoleMessages],
  )
  const warnCount = useMemo(
    () => consoleMessages.filter(m => m.type === 'warn').length,
    [consoleMessages],
  )
  const filtered = useMemo(
    () => filter === 'all' ? consoleMessages : consoleMessages.filter(m => m.type === filter),
    [consoleMessages, filter],
  )

  const isReady = status === 'ready' && !!previewUrl

  function handleUrlSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!iframeRef.current || !inputUrl)
      return
    const safeUrl = getSafePreviewUrl(inputUrl)
    if (!safeUrl)
      return
    setIframeLoading(true)
    iframeRef.current.src = safeUrl
  }

  return (
    <div className="playground-panel">
      <div className="playground-panel-header">
        <div className="playground-panel-tabs" role="tablist" aria-label="Output panels">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'result'}
            className={`playground-panel-tab ${activeTab === 'result' ? 'active' : ''}`}
            onClick={() => setActiveTab('result')}
          >
            Result
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'console'}
            className={`playground-panel-tab ${activeTab === 'console' ? 'active' : ''}`}
            onClick={() => setActiveTab('console')}
          >
            Console
            {consoleMessages.length > 0 && (
              <span className={`console-badge ${errorCount > 0 ? 'error' : warnCount > 0 ? 'warn' : 'log'}`}>
                {consoleMessages.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'terminal'}
            className={`playground-panel-tab ${activeTab === 'terminal' ? 'active' : ''}`}
            onClick={() => {
              setTerminalMounted(true)
              setActiveTab('terminal')
            }}
          >
            Terminal
          </button>
        </div>

        {activeTab === 'result' && (
          <form className="panel-url-form" onSubmit={handleUrlSubmit}>
            <div className="panel-url-bar">
              {iframeLoading && isReady
                ? <span className="panel-url-spinner" aria-hidden="true" />
                : <span className="panel-url-dot" aria-hidden="true" data-ready={isReady} />}
              <input
                type="text"
                className="panel-url-input"
                value={inputUrl}
                onChange={e => setInputUrl(e.target.value)}
                disabled={!isReady}
                spellCheck={false}
                aria-label="Preview URL"
                placeholder="Waiting for server…"
              />
            </div>
          </form>
        )}

        <div className="playground-panel-actions">
          {activeTab === 'result' && (
            <>
              <button
                type="button"
                className="playground-panel-action-btn"
                onClick={() => {
                  if (!iframeRef.current)
                    return
                  setIframeLoading(true)
                  // eslint-disable-next-line no-self-assign
                  iframeRef.current.src = iframeRef.current.src
                }}
                disabled={!isReady}
                title="Refresh preview"
                aria-label="Refresh preview"
              >
                <RefreshIcon />
              </button>
              <button
                type="button"
                className="playground-panel-action-btn"
                onClick={() => {
                  const safeUrl = getSafePreviewUrl(inputUrl || previewUrl || '')
                  if (safeUrl) {
                    window.open(safeUrl, '_blank', 'noopener,noreferrer')
                  }
                }}
                disabled={!isReady}
                title="Open in new tab"
                aria-label="Open in new tab"
              >
                <ExternalLinkIcon />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="playground-panel-content">
        <div role="tabpanel" className={`playground-panel-result ${activeTab === 'result' ? 'active' : ''}`}>
          {(!previewUrl || status !== 'ready') && (
            <div className="playground-panel-loading">
              <span className="playground-panel-loading-text">
                {status === 'initializing' && 'Starting WebContainer…'}
                {status === 'installing' && 'Installing dependencies…'}
                {status === 'error' && 'Failed to load preview'}
                {status === 'ready' && !previewUrl && 'Waiting for dev server…'}
              </span>
            </div>
          )}
          <iframe
            ref={iframeRef}
            title="Preview"
            className="playground-panel-iframe"
            style={{ display: previewUrl ? 'block' : 'none' }}
            onLoad={() => setIframeLoading(false)}
          />
        </div>

        <div
          role="tabpanel"
          className={`playground-panel-console ${activeTab === 'console' ? 'active' : ''}`}
        >
          {/* DevTools-style toolbar */}
          <div className="console-toolbar">
            <button
              type="button"
              className="console-toolbar-clear"
              onClick={clearConsole}
              title="Clear console"
              aria-label="Clear console"
            >
              <ClearIcon />
            </button>
            <div className="console-toolbar-divider" />
            <div className="console-filters">
              {(['all', 'log', 'warn', 'error', 'info'] as ConsoleFilter[]).map(f => (
                <button
                  type="button"
                  key={f}
                  className={`console-filter-btn ${filter === f ? 'active' : ''} ${f !== 'all' ? f : ''}`}
                  onClick={() => setFilter(f)}
                >
                  {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                  {f === 'error' && errorCount > 0 && <span className="filter-count">{errorCount}</span>}
                  {f === 'warn' && warnCount > 0 && <span className="filter-count">{warnCount}</span>}
                </button>
              ))}
            </div>
          </div>

          {/* Message list */}
          <div className="console-messages" ref={consoleRef}>
            {filtered.length === 0
              ? (
                  <div className="playground-console-empty">
                    {consoleMessages.length === 0 ? 'No console output' : `No ${filter} messages`}
                  </div>
                )
              : (
                  filtered.map((msg, i) => (
                    <div key={`${i}-${msg.timestamp}-${msg.type}`} className={`console-row ${msg.type}`}>
                      <span className="console-row-icon" aria-label={msg.type}>
                        {msg.type === 'error' && <ErrorIcon />}
                        {msg.type === 'warn' && <WarnIcon />}
                        {msg.type === 'info' && <InfoIcon />}
                        {msg.type === 'log' && <LogIcon />}
                      </span>
                      <span className="console-row-text">{msg.text}</span>
                      <span className="console-row-time">{formatTime(msg.timestamp)}</span>
                    </div>
                  ))
                )}
          </div>
        </div>
        <div
          role="tabpanel"
          className={`playground-panel-terminal ${activeTab === 'terminal' ? 'active' : ''}`}
        >
          {terminalMounted && <Terminal messages={terminalMessages} />}
        </div>
      </div>
    </div>
  )
}
