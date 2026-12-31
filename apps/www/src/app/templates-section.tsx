'use client'

import type { Template } from '@setemiojo/playground-templates'
import * as templatesPackage from '@setemiojo/playground-templates'
import { useState } from 'react'
import { CopyCommand } from './assemble-section'
import './templates-section.css'

// Everything here is read from the package, so it always matches what ships.
const TEMPLATES = Object.entries(templatesPackage).map(([exportName, template]) => {
  const files = listFiles(template.files)
  return { ...template, exportName, files, script: JSON.parse(files['/package.json']).scripts.dev as string }
}).sort((a, b) => a.id.localeCompare(b.id))

function listFiles(tree: Template['files'], folder = ''): Record<string, string> {
  return Object.assign({}, ...Object.entries(tree).map(([name, node]) => {
    const path = `${folder}/${name}`
    if ('directory' in node)
      return listFiles(node.directory, path)
    return 'contents' in node.file ? { [path]: String(node.file.contents).trim() } : {}
  }))
}

export function TemplatesSection() {
  const [id, setId] = useState('react')
  const template = TEMPLATES.find(option => option.id === id)!
  // Null until the visitor picks a file, so each template opens on its main one.
  const [picked, setPicked] = useState<string | null>(null)
  const path = picked ?? template.entryFile

  return (
    <section className="templates" aria-labelledby="templates-title">
      <h2 id="templates-title">Eleven places to start.</h2>

      <div className="templates-body">
        <fieldset className="template-names">
          <legend>Template</legend>
          {TEMPLATES.map(option => (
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
            <code>{template.commands.dev}</code>
            {' runs '}
            <code>{template.script}</code>
            .
          </p>

          <fieldset className="template-files">
            <legend>File</legend>
            {Object.keys(template.files).map(file => (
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
            <code>{template.files[path]}</code>
          </pre>

          <CopyCommand key={template.id} command={`import { ${template.exportName} } from '@setemiojo/playground-templates'`} />
        </div>
      </div>
    </section>
  )
}
