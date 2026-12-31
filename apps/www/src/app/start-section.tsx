'use client'

import type { ReactNode } from 'react'
import { useState } from 'react'
import { CopyCommand } from './assemble-section'
import './start-section.css'

export interface Guide {
  install: string
  installHtml?: string
  example: string
  exampleHtml?: string
}

type PackageId = 'react' | 'vue' | 'core'

const REPO = 'https://github.com/Oluwasetemi/playground'

const NOTES: Record<PackageId, ReactNode> = {
  react: 'Components and hooks for React 18 and 19.',
  vue: 'Components and composables for Vue 3.3 and later.',
  core: (
    <>
      The engine on its own, for any framework or none. You bring the page: an
      element for the editor and an iframe for the preview.
    </>
  ),
}

export function StartSection({ guides, headersHtml }: { guides: Record<PackageId, Guide>, headersHtml?: string }) {
  const [selected, setSelected] = useState<PackageId>('react')

  const option = (id: PackageId, word: string, label?: string) => (
    <label>
      <input
        type="radio"
        name="package"
        aria-label={label}
        checked={selected === id}
        onChange={() => setSelected(id)}
      />
      {word}
    </label>
  )

  return (
    <section className="start" aria-labelledby="start-title">
      {/* The headline is the control. */}
      <div role="radiogroup" aria-label="Package">
        <h2 id="start-title" aria-label="Use it with React, Vue or neither.">
          {'Use it with '}
          {option('react', 'React')}
          {', '}
          {option('vue', 'Vue')}
          {' or '}
          {option('core', 'neither', 'Neither, just the core package')}
          .
        </h2>
      </div>

      {/* All three share one grid cell, so switching never changes the height. */}
      <div className="start-guides">
        {(['react', 'vue', 'core'] as const).map(id => (
          <div key={id} className="start-guide" data-selected={id === selected}>
            <div className="start-steps">
              <p>{NOTES[id]}</p>
              <CopyCommand
                command={guides[id].install}
                html={guides[id].installHtml}
                label={`Copy ${id} install command`}
              />
              <p>
                Your page also has to send two headers, or the runtime won’t start.
                {' '}
                <a href={`${REPO}#host-page-setup`}>Set them up in Vite, Next.js or Vercel</a>
                .
              </p>
              <pre>
                {headersHtml
                  ? <code dangerouslySetInnerHTML={{ __html: headersHtml }} />
                  : <code>{'Cross-Origin-Opener-Policy: same-origin\nCross-Origin-Embedder-Policy: require-corp'}</code>}
              </pre>
              <p className="start-links">
                <a href={`${REPO}/tree/main/packages/${id}#readme`}>Read the full guide</a>
                <a href={REPO}>View the source on GitHub</a>
              </p>
            </div>
            <div className="start-example">
              <CopyCommand
                command={guides[id].example}
                html={guides[id].exampleHtml}
                label={`Copy ${id} example`}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
