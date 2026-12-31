'use client'

import type { EditorAdapter, EditorType } from '@setemiojo/playground-core'
import type { Template } from '@setemiojo/playground-templates'
import { useEffect, useRef, useState } from 'react'
import { CopyCommand } from './assemble-section'
import './custom-section.css'

const EDITORS: { id: EditorType, name: string, note: string }[] = [
  { id: 'codemirror', name: 'CodeMirror', note: 'CodeMirror is the default. It’s small and works on phones.' },
  { id: 'monaco', name: 'Monaco', note: 'Monaco is the editor inside VS Code.' },
]

const PATH = '/my-template.js'

const STARTER = `const server = \`import { createServer } from 'node:http'

const page = '<h1>Made by you</h1>'

createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html')
  response.end(page)
}).listen(3000)
\`

const manifest = {
  type: 'module',
  scripts: { dev: 'node server.js' },
}

export const myTemplate = {
  id: 'my-template',
  name: 'My template',
  description: 'A web page from a Node.js server',
  files: {
    'package.json': { file: { contents: JSON.stringify(manifest) } },
    'server.js': { file: { contents: server } },
  },
  dependencies: {},
  devDependencies: {},
  commands: { dev: 'npm run dev' },
  entryFile: '/server.js',
}
`

async function loadKit() {
  const [core, { default: stackblitz }] = await Promise.all([
    import('@setemiojo/playground-core'),
    import('@stackblitz/sdk'),
  ])
  return { core, stackblitz }
}

type Kit = Awaited<ReturnType<typeof loadKit>>

// The visitor's own code, run in their own tab, the way their app would import it.
async function readTemplate(code: string): Promise<Template> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  try {
    const [template] = Object.values(await import(/* turbopackIgnore: true */ url)) as Template[]
    if (!template?.files)
      throw new Error('Export an object with a "files" field.')
    return template
  }
  finally {
    URL.revokeObjectURL(url)
  }
}

function flatten(tree: Template['files'], folder = ''): Record<string, string> {
  return Object.assign({}, ...Object.entries(tree).map(([name, node]) => {
    if ('directory' in node)
      return flatten(node.directory, `${folder}${name}/`)
    return 'contents' in node.file ? { [folder + name]: String(node.file.contents) } : {}
  }))
}

// Same steps as the engine's openInStackBlitz(), which needs the page's one runtime.
function openInStackBlitz({ stackblitz }: Kit, template: Template) {
  const files = flatten(template.files)
  if (files['package.json']) {
    const manifest = JSON.parse(files['package.json'])
    manifest.dependencies = { ...manifest.dependencies, ...template.dependencies }
    manifest.devDependencies = { ...manifest.devDependencies, ...template.devDependencies }
    files['package.json'] = JSON.stringify(manifest, null, 2)
  }
  stackblitz.openProject(
    { title: template.name, description: template.description, template: 'node', files },
    { newWindow: true, openFile: template.entryFile?.replace(/^\//, '') },
  )
}

export function CustomSection() {
  const sectionRef = useRef<HTMLElement>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<EditorAdapter | null>(null)
  const [kit, setKit] = useState<Kit | null>(null)
  const [type, setType] = useState<EditorType>('codemirror')
  const [problem, setProblem] = useState('')

  // Fetch the editor shortly before the section scrolls into view.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting)
        return
      observer.disconnect()
      loadKit().then(setKit).catch(console.error)
    }, { rootMargin: '200px' })
    observer.observe(sectionRef.current!)
    return () => observer.disconnect()
  }, [])

  // Load the next editor behind the current one, then swap and carry the text across.
  useEffect(() => {
    if (!kit)
      return
    let active = true
    const container = document.createElement('div')
    container.className = 'custom-editor'
    const mount = async () => {
      const editor = await kit.core.createEditorAsync(type, new kit.core.EventEmitter())
      if (!active)
        return
      const pane = paneRef.current!
      pane.append(container)
      await editor.initialize(container, { theme: 'light', wordWrap: 'on', fontSize: 14, minimap: false })
      if (active)
        await editor.openFile(PATH, editorRef.current?.getContent() ?? STARTER)
      if (!active) {
        editor.destroy()
        container.remove()
        return
      }
      editorRef.current?.destroy()
      editorRef.current = editor
      for (const child of [...pane.children]) {
        if (child !== container)
          child.remove()
      }
      container.dataset.ready = ''
    }
    mount().catch(() => active && setProblem('The editor didn’t load. Check your connection and try again.'))
    return () => {
      active = false
    }
  }, [kit, type])

  const open = async () => {
    setProblem('')
    try {
      openInStackBlitz(kit!, await readTemplate(editorRef.current?.getContent() ?? STARTER))
    }
    catch (error) {
      setProblem(`This template can’t run yet. ${error instanceof Error ? error.message : error}`)
    }
  }

  return (
    <section ref={sectionRef} className="custom" aria-labelledby="custom-title">
      <h2 id="custom-title">Or write your own.</h2>

      <div className="custom-body">
        <div className="custom-steps">
          <p>
            A template is one object: your files, your packages and the command
            that starts them. Change this one, then run it.
          </p>

          <button type="button" className="custom-open" disabled={!kit} onClick={open}>Open in StackBlitz</button>
          <p>
            Your users get the same button. It takes their project, edits
            included, to a full StackBlitz editor in a new tab.
          </p>
          <p role="alert" className="custom-problem">{problem}</p>

          <fieldset className="framework">
            <legend>Editor</legend>
            {EDITORS.map(option => (
              <label key={option.id}>
                <input
                  type="radio"
                  name="editor"
                  checked={type === option.id}
                  onChange={() => {
                    setProblem('')
                    setType(option.id)
                  }}
                />
                {option.name}
              </label>
            ))}
          </fieldset>
          <p>{EDITORS.find(option => option.id === type)!.note}</p>
        </div>

        <div className="custom-code">
          <div ref={paneRef} className="custom-pane">
            <pre>{STARTER}</pre>
          </div>
          <CopyCommand command={`<Playground template={myTemplate} options={{ editor: '${type}' }}>`} />
        </div>
      </div>
    </section>
  )
}
