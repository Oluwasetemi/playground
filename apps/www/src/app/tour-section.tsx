'use client'

import { useRef, useState } from 'react'
import './tour-section.css'

export function TourSection() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)

  const start = () => {
    setStarted(true)
    videoRef.current!.focus()
    // If the browser refuses, the video's own controls are showing by then.
    videoRef.current!.play().catch(() => {})
  }

  return (
    <section className="tour" aria-labelledby="tour-title">
      <h2 id="tour-title">The whole page in a minute.</h2>
      <p>
        Everything above, set to music. It’s also the way to see it on an iPhone
        or iPad, where the playground can’t run yet.
      </p>

      <div className="tour-screen">
        {/* Music only, so there is nothing to caption. */}
        <video
          ref={videoRef}
          src="/tour.mp4"
          width={1440}
          height={900}
          preload="none"
          controls={started}
          playsInline
          tabIndex={started ? 0 : -1}
          aria-label="A tour of this page: editing the headline, adding components, picking templates and opening a custom one in StackBlitz"
        />
        {/* An image instead of the poster attribute, so it can load lazily. */}
        {!started && (
          <button type="button" onClick={start}>
            <img src="/tour-poster.jpg" alt="" width={1440} height={900} loading="lazy" />
            <span>Play with sound</span>
          </button>
        )}
      </div>
    </section>
  )
}
