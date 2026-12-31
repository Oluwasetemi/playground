# @setemiojo/playground-templates

Starter projects for the playground packages. Each one is a plain object holding a project's files, dependencies and dev command.

```bash
npm install @setemiojo/playground-templates
```

```tsx
import { Playground, PlaygroundEditor } from '@setemiojo/playground-react'
import { svelteTemplate } from '@setemiojo/playground-templates'

export function SvelteExample() {
  return (
    <Playground template={svelteTemplate}>
      <PlaygroundEditor />
    </Playground>
  )
}
```

They work the same way with [`playground-vue`](https://www.npmjs.com/package/@setemiojo/playground-vue) and [`playground-core`](https://www.npmjs.com/package/@setemiojo/playground-core).

## Included templates

| Export | Project |
|---|---|
| `vanillaTemplate` | JavaScript with Vite |
| `reactTemplate` | React 19 with Vite |
| `reactEslintTemplate` | React 19 with Vite and ESLint |
| `vueTemplate` | Vue 3 with Vite |
| `vueEslintTemplate` | Vue 3 with Vite and ESLint |
| `solidTemplate` | SolidJS with Vite |
| `svelteTemplate` | Svelte 5 with Vite |
| `astroTemplate` | Astro 6 |
| `nextjsTemplate` | Next.js 16 with the App Router |
| `nodeTemplate` | Node.js with Express |
| `honoTemplate` | Hono on Node.js |

## Make your own

```ts
import type { Template } from '@setemiojo/playground-templates'

const server = `import { createServer } from 'node:http'

createServer((req, res) => res.end('Hello')).listen(3000)
`

export const helloTemplate: Template = {
  id: 'hello',
  name: 'Hello',
  description: 'The smallest server that works',
  files: {
    'package.json': {
      file: {
        contents: JSON.stringify({
          name: 'hello',
          type: 'module',
          scripts: { dev: 'node server.js' },
        }),
      },
    },
    'server.js': { file: { contents: server } },
  },
  dependencies: {},
  devDependencies: {},
  commands: { dev: 'npm run dev' },
  entryFile: '/server.js',
  hiddenFiles: ['/package.json'],
}
```

| Field | What it does |
|---|---|
| `id` | Identifies the template. Saved edits are stored under it, so keep it unique |
| `files` | The project, in the [WebContainers file tree format](https://webcontainers.io/guides/working-with-the-file-system) |
| `dependencies`, `devDependencies` | Merged into `package.json` before installing. If both are empty, nothing is installed, so list your packages here as well |
| `commands.dev` | The command that starts the project |
| `entryFile` | The file opened first. Starts with `/` |
| `hiddenFiles` | Paths to leave out of the file tree. Optional |

Output from `console.log` in the preview reaches the Console tab only if the page includes a small forwarding script. The Vite-based templates here have it. For your own, copy the script from [`console-forwarder.ts`](https://github.com/Oluwasetemi/playground/blob/main/packages/templates/src/console-forwarder.ts) into your `index.html`.

## Related packages

- [`@setemiojo/playground-core`](https://www.npmjs.com/package/@setemiojo/playground-core): the engine, with no framework
- [`@setemiojo/playground-react`](https://www.npmjs.com/package/@setemiojo/playground-react): React components and hooks
- [`@setemiojo/playground-vue`](https://www.npmjs.com/package/@setemiojo/playground-vue): Vue 3 components and composables

[Full documentation](https://github.com/Oluwasetemi/playground#readme) · [Live demo](https://playground-demo-five.vercel.app) · [Report an issue](https://github.com/Oluwasetemi/playground/issues)

## License

MIT
