'use client'

import { useState } from 'react'
import { CopyCommand } from './assemble-section'
import './templates-section.css'

export interface SerializedTemplate {
  id: string
  name: string
  description: string
  entryFile: string
  devCommand: string
  script: string
  filePaths: string[]
  filesHtml: Record<string, string>
  importCommand: string
  importHtml: string
}

export function TemplatesSection({ templates }: { templates: SerializedTemplate[] }) {
  const [id, setId] = useState('react')
  const template = templates.find(option => option.id === id) ?? templates[0]
  // Null until the visitor picks a file, so each template opens on its main one.
  const [picked, setPicked] = useState<string | null>(null)
  const path = picked && template.filesHtml[picked] !== undefined ? picked : template.entryFile

  return (
    <section className="templates" aria-labelledby="templates-title">
      <h2 id="templates-title">Eleven places to start.</h2>

      <div className="templates-body">
        <fieldset className="template-names">
          <legend>Template</legend>
          {templates.map(option => (
            <label key={option.id}>
              <input
                type="radio"
                name="template"
                checked={option.id === id}
                onChange={() => {
                  setId(option.id)
                  setPicked(null)
                }}
              />
              {option.name}
            </label>
          ))}
        </fieldset>

        <div className="template-detail">
          <p>
            {template.description}
            .
            {' '}
            <code>{template.devCommand}</code>
            {' runs '}
            <code>{template.script}</code>
            .
          </p>

          <fieldset className="template-files">
            <legend>File</legend>
            {template.filePaths.map(file => (
              <label key={file}>
                <input
                  type="radio"
                  name="template-file"
                  checked={file === path}
                  onChange={() => setPicked(file)}
                />
                {file.slice(1)}
              </label>
            ))}
          </fieldset>

          {/* Focusable, so the keyboard can scroll it. A new key starts each file at the top. */}
          <pre key={id + path} tabIndex={0} role="region" aria-label={`${template.name}, ${path.slice(1)}`}>
            <code dangerouslySetInnerHTML={{ __html: template.filesHtml[path] ?? '' }} />
          </pre>

          <CopyCommand
            key={template.id}
            command={template.importCommand}
            html={template.importHtml}
            label={`Copy import for ${template.name} template`}
          />
        </div>
      </div>
    </section>
  )
}
