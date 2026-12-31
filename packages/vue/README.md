# @setemiojo/playground-vue

Vue 3 components for putting a real dev environment inside your product: a code editor, file tree, terminal, console and live preview. It installs npm packages and runs the dev server in the browser, so you host no servers.

```bash
npm install @setemiojo/playground-vue @setemiojo/playground-templates
```

Works with Vue 3.3 and later.

## Quick start

```vue
<script setup lang="ts">
import { vueTemplate } from '@setemiojo/playground-templates'
import { Playground, PlaygroundEditor, PlaygroundPanel, ResizablePanel } from '@setemiojo/playground-vue'
import '@setemiojo/playground-vue/styles'
</script>

<template>
  <Playground :template="vueTemplate">
    <div class="playground" style="height: 100vh">
      <ResizablePanel>
        <template #first>
          <PlaygroundEditor />
        </template>
        <template #second>
          <PlaygroundPanel />
        </template>
      </ResizablePanel>
    </div>
  </Playground>
</template>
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

### Nuxt

Turn off server rendering for the playground and send the headers:

```ts
export default defineNuxtConfig({
  ssr: false,
  css: ['@setemiojo/playground-vue/styles'],
  routeRules: {
    '/**': {
      headers: {
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Opener-Policy': 'same-origin',
      },
    },
  },
})
```

To keep server rendering for the rest of your app, remove `ssr: false` and put the playground in a component whose name ends in `.client.vue`.

## Components

Put any of these inside `<Playground>`, in any layout.

| Component | Props | What it shows |
|---|---|---|
| `<Playground>` | `template`, `options` | Nothing itself. Runs the project and shares its state |
| `<PlaygroundEditor>` | | The code editor |
| `<PlaygroundFileTree>` | | The project's files |
| `<PlaygroundPanel>` | `default-tab` | Result, Console and Terminal tabs |
| `<PlaygroundPreview>` | `title` | The live preview on its own |
| `<PlaygroundHeader>` | `title`, `show-sidebar`, `on-toggle-sidebar` | Title, plus sidebar, line number, format, reset and StackBlitz buttons |
| `<PlaygroundToolbar>` | | A save button and the current status |
| `<PlaygroundTerminal>` | | Process and console output as plain text |
| `<Terminal>` | `messages`, `theme`, `font-family`, `font-size`, `line-height` | An xterm.js terminal for messages you pass in |
| `<ResizablePanel>` | See below | A draggable split |

To switch projects, bind a different `template`. Only changed files are rewritten, and the runtime keeps running.

### ResizablePanel

Fill the `#first` and `#second` slots. Sizes are percentages for the first panel.

| Prop | Default | What it does |
|---|---|---|
| `direction` | `'horizontal'` | `'horizontal'` or `'vertical'` |
| `initial-size` | `50` | Starting size |
| `min-size`, `max-size` | `10`, `90` | Limits while dragging |
| `responsive` | `false` | Stack the panels on narrow screens |
| `responsive-breakpoint` | `768` | Width in pixels where they stack |
| `mobile-initial-size` | `40` | Starting size when stacked |
| `storage-key` | | Remember the size in `localStorage` under this key |

It emits `resize-start`, `resize` and `resize-end`. The last two carry the size.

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

`usePlaygroundContext()` gives any component inside `<Playground>` the current state and actions. State values are refs.

```vue
<script setup lang="ts">
import { usePlaygroundContext } from '@setemiojo/playground-vue'

const { status, formatCode } = usePlaygroundContext()
</script>

<template>
  <button type="button" :disabled="status !== 'ready'" @click="formatCode">
    Format code
  </button>
</template>
```

- **State:** `status`, `files`, `previewUrl`, `template`, `consoleMessages`, `terminalMessages`, `showLineNumbers`, `hiddenFiles`, `engine`
- **Actions:** `openFile`, `updateFile`, `formatCode`, `resetCode`, `saveSnapshot`, `toggleLineNumbers`, `openInStackBlitz`, `clearConsole`, `clearTerminal`

`status` moves from `initializing` to `installing` to `ready`, or to `error`. The preview is reachable once `previewUrl` is set, which can be shortly after `ready`.

`usePlayground(templateRef, optionsRef)` returns the same values without the provider. Both arguments are refs. Only one playground can run per page.

## Related packages

- [`@setemiojo/playground-core`](https://www.npmjs.com/package/@setemiojo/playground-core): the engine, with no framework
- [`@setemiojo/playground-react`](https://www.npmjs.com/package/@setemiojo/playground-react): React components and hooks
- [`@setemiojo/playground-templates`](https://www.npmjs.com/package/@setemiojo/playground-templates): starter projects

[Full documentation](https://github.com/Oluwasetemi/playground#readme) · [Live demo](https://playground-demo-five.vercel.app) · [Report an issue](https://github.com/Oluwasetemi/playground/issues)

## License

MIT
