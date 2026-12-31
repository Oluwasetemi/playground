# @setemiojo/playground-react

React components for putting a real dev environment inside your product: a code editor, file tree, terminal, console and live preview. It installs npm packages and runs the dev server in the browser, so you host no servers.

```bash
npm install @setemiojo/playground-react @setemiojo/playground-templates
```

Works with React 18 and 19.

## Quick start

```tsx
import { Playground, PlaygroundEditor, PlaygroundPanel, ResizablePanel } from '@setemiojo/playground-react'
import { reactTemplate } from '@setemiojo/playground-templates'
import '@setemiojo/playground-react/styles'

export default function App() {
  return (
    <Playground template={reactTemplate}>
      <div className="playground" style={{ height: '100vh' }}>
        <ResizablePanel
          firstPanel={<PlaygroundEditor />}
          secondPanel={<PlaygroundPanel />}
        />
      </div>
    </Playground>
  )
}
```

`<Playground>` renders no element of its own. The `playground` class on your wrapper supplies the colours, and the wrapper needs a height.

## Before you start

The playground runs Node.js inside the visitor's browser using [WebContainers](https://webcontainers.io). That brings three rules:

- **Your page must send two headers**, or the runtime won't start:

  ```
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  ```

  See [host page setup](https://github.com/Oluwasetemi/playground#host-page-setup) for Vite, Next.js and Vercel.
- **Browsers:** Chromium-based desktop browsers work best. [Safari is in beta and Firefox in alpha](https://webcontainers.io/guides/browser-support). iPhone and iPad are not supported, and the playground shows an error there.
- **Licensing:** this package is MIT, but StackBlitz requires [a WebContainer licence](https://webcontainers.io/enterprise) for production use in a commercial, for-profit setting.

In Next.js, load the playground in the browser only, from a client component:

```tsx
'use client'

import dynamic from 'next/dynamic'

const PlaygroundClient = dynamic(() => import('./playground-client'), { ssr: false })
```

## Components

Put any of these inside `<Playground>`, in any layout.

| Component | Props | What it shows |
|---|---|---|
| `<Playground>` | `template`, `options` | Nothing itself. Runs the project and shares its state |
| `<PlaygroundEditor>` | | The code editor |
| `<PlaygroundFileTree>` | | The project's files |
| `<PlaygroundPanel>` | `defaultTab` | Result, Console and Terminal tabs |
| `<PlaygroundPreview>` | `title` | The live preview on its own |
| `<PlaygroundHeader>` | `title`, `showSidebar`, `onToggleSidebar` | Title, plus sidebar, line number, format, reset and StackBlitz buttons |
| `<PlaygroundToolbar>` | | A save button and the current status |
| `<PlaygroundTerminal>` | | Process and console output as plain text |
| `<Terminal>` | `messages`, `theme`, `fontFamily`, `fontSize`, `lineHeight` | An xterm.js terminal for messages you pass in |
| `<ResizablePanel>` | `firstPanel`, `secondPanel`, `direction`, `responsive`, `storageKey` and more | A draggable split |

To switch projects, pass a different `template`. Only changed files are rewritten, and the runtime keeps running.

## Options

| Option | Type | Default | What it does |
|---|---|---|---|
| `editor` | `'codemirror' \| 'monaco'` | `'codemirror'` | Which editor to use. Monaco also needs `npm install monaco-editor` |
| `theme` | `'light' \| 'dark'` | `'dark'` | Colours inside the code editor only |
| `showLineNumbers` | `boolean` | `true` | Show line numbers |
| `autoSave` | `boolean` | `false` | Save edits to `localStorage` on a timer |
| `autoSaveInterval` | `number` | `30000` | Milliseconds between saves |
| `editorOptions` | `object` | | `fontSize`, `fontFamily`, `tabSize`, `wordWrap`, and `minimap` (Monaco only) |
| `webcontainerAuth` | `{ clientId?, scope? }` | | Passed to the WebContainer API's `auth.init()` |

Edits are also saved when the playground unmounts, even with `autoSave` off. A saved copy is restored the next time a template with the same `id` loads. `resetCode()` clears it.

## Build your own parts

`usePlaygroundContext()` gives any component inside `<Playground>` the current state and actions.

```tsx
import { usePlaygroundContext } from '@setemiojo/playground-react'

function FormatButton() {
  const { status, formatCode } = usePlaygroundContext()

  return (
    <button type="button" onClick={formatCode} disabled={status !== 'ready'}>
      Format code
    </button>
  )
}
```

- **State:** `status`, `files`, `previewUrl`, `template`, `consoleMessages`, `terminalMessages`, `showLineNumbers`, `hiddenFiles`, `engine`
- **Actions:** `openFile`, `updateFile`, `formatCode`, `resetCode`, `saveSnapshot`, `toggleLineNumbers`, `openInStackBlitz`, `clearConsole`, `clearTerminal`

`status` moves from `initializing` to `installing` to `ready`, or to `error`. The preview is reachable once `previewUrl` is set, which can be shortly after `ready`.

`usePlayground(template, options)` returns the same values without the provider. Only one playground can run per page.

## Related packages

- [`@setemiojo/playground-core`](https://www.npmjs.com/package/@setemiojo/playground-core): the engine, with no framework
- [`@setemiojo/playground-vue`](https://www.npmjs.com/package/@setemiojo/playground-vue): Vue 3 components and composables
- [`@setemiojo/playground-templates`](https://www.npmjs.com/package/@setemiojo/playground-templates): starter projects

[Full documentation](https://github.com/Oluwasetemi/playground#readme) · [Live demo](https://playground-demo-five.vercel.app) · [Report an issue](https://github.com/Oluwasetemi/playground/issues)

## License

MIT
