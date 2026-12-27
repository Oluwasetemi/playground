import { useEffect, useRef } from 'react'
import { usePlaygroundContext } from '../context/PlaygroundContext'

export function PlaygroundTerminal() {
  const { engine } = usePlaygroundContext()
  const containerRef = useRef<HTMLDivElement>(null)
  const mountedEngineRef = useRef<typeof engine>(null)

  useEffect(() => {
    if (
      containerRef.current
      && engine
      && mountedEngineRef.current !== engine
    ) {
      mountedEngineRef.current = engine
      engine.mountTerminal(containerRef.current)
    }

    return () => {
      if (mountedEngineRef.current !== engine) {
        mountedEngineRef.current = null
      }
    }
  }, [engine])

  return (
    <div className="playground-terminal">
      <div className="terminal-header">Console</div>
      <div ref={containerRef} className="terminal-content" />
    </div>
  )
}
