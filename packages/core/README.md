# @setemiojo/playground-core

The engine behind the playground packages. It boots a Node.js runtime in the browser, mounts your files, installs packages, runs the dev server, and connects an editor and preview to it. It has no framework dependency.

Using React or Vue? Start with [`playground-react`](https://www.npmjs.com/package/@setemiojo/playground-react) or [`playground-vue`](https://www.npmjs.com/package/@setemiojo/playground-vue), which include this package.

```bash
npm install @setemiojo/playground-core @setemiojo/playground-templates nanostores
```

## Quick start

```ts
import { PlaygroundEngine } from '@setemiojo/playground-core'
import { vanillaTemplate } from '@setemiojo/playground-templates'

const engine = new PlaygroundEngine({ editor: 'codemirror' })

engine.on('status:change', status => console.log(status))
engine.on('error', error => console.error(error))

await engine.initialize(vanillaTemplate)
await engine.mountEditor(document.querySelector<HTMLElement>('#editor')!)
engine.mountPreview(document.querySelector<HTMLIFrameElement>('#preview')!)
```

Call `await engine.cleanup()` when you remove it from the page.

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

## Engine

| Method | What it does |
|---|---|
| `PlaygroundEngine.preboot()` | Starts the runtime early, for example when someone hovers over a button |
| `initialize(template)` | Mounts files, installs packages and starts the dev server |
| `switchTemplate(template)` | Changes project, rewriting only the files that differ |
| `resetToTemplate(template)` | Discards edits and any saved copy |
| `mountEditor(element)` | Shows the editor and opens the entry file |
| `mountPreview(iframe)` | Shows the running project. Call it after `initialize` |
| `mountTerminal(element)` | Writes process and console output as text |
| `openFile(path)`, `updateFile(path, content)`, `getFileTree()` | Work with project files |
| `getEditorContent()`, `setEditorContent(content)` | Read or replace the open file |
| `formatCode()` | Formats the open file with Prettier |
| `switchEditorType(type)`, `setLineNumbers(show)` | Change the editor |
| `saveSnapshot()`, `loadSnapshot()` | Save to and restore from `localStorage` |
| `openInStackBlitz(template)` | Opens the current files in a new StackBlitz tab |
| `getStatus()` | The current status |
| `on(event, handler)` | Listens for an event and returns a function that stops listening |
| `cleanup()` | Shuts everything down |

`initialize` resolves only after packages are installed. To let people type sooner, call `mountEditor` when `status:change` reports `installing`: the files are already in place by then.

## Events

| Event | Handler receives |
|---|---|
| `status:change` | `'initializing'`, `'installing'`, `'ready'` or `'error'` |
| `preview:ready` | The preview's address |
| `file:change` | The path and new content, after an edit |
| `files:update` | The file tree |
| `console:message` | `{ type, args, timestamp }` from the preview |
| `process:output` | `{ processId, command, type, data, timestamp }` |
| `error` | An `Error` |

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

Edits are also saved by the React and Vue packages when they unmount. A saved copy is restored the next time a template with the same `id` loads. `resetToTemplate()` clears it.

Monaco loads on first use. In Vite it uses the workers from your installed `monaco-editor`; elsewhere it falls back to loading them from jsDelivr.

## State

State is also available as [Nanostores](https://github.com/nanostores/nanostores), so you can read it from any framework:

```ts
import { $playgroundStatus, $previewUrl } from '@setemiojo/playground-core'

$playgroundStatus.subscribe(status => console.log(status))
console.log($previewUrl.get())
```

The stores are `$playgroundStatus`, `$bootStatus`, `$isPlatformSupported`, `$currentTemplate`, `$files`, `$previewUrl`, `$error`, `$isReady`, `$isLoading` and `$hasError`. They are shared by the whole page, because only one playground can run per page.

## Related packages

- [`@setemiojo/playground-react`](https://www.npmjs.com/package/@setemiojo/playground-react): React components and hooks
- [`@setemiojo/playground-vue`](https://www.npmjs.com/package/@setemiojo/playground-vue): Vue 3 components and composables
- [`@setemiojo/playground-templates`](https://www.npmjs.com/package/@setemiojo/playground-templates): starter projects

[Full documentation](https://github.com/Oluwasetemi/playground#readme) · [Live demo](https://playground-demo-five.vercel.app) · [Report an issue](https://github.com/Oluwasetemi/playground/issues)

## License

MIT
