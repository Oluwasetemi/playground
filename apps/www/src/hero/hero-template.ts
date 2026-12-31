import type { Template } from '@setemiojo/playground-templates'

export const FONT_URL = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=JetBrains+Mono:wght@400;700&display=block'

export interface HeroSource {
  jsx: string
  css: string
}

const HEADLINE = /headline = (['"`])((?:\\.|(?!\1).)*)\1/

// Lets the static page follow headline edits before the dev server is up.
export function readHeadline(jsx: string): string | undefined {
  return jsx.match(HEADLINE)?.[2].replace(/\\(.)/g, '$1')
}

const dependencies = { 'react': '^19.2.6', 'react-dom': '^19.2.6' }
// Vite 7 on purpose: cold starts here took 11-12s, against 15-20s with Vite 8.
const devDependencies = { '@vitejs/plugin-react': '^5.0.0', 'vite': '^7.0.0' }

// The iframe and the page around it talk with { source: 'hero', type } messages.
const MAIN = `import { createRoot } from 'react-dom/client'
import App from './app'

const send = type => window.parent.postMessage({ source: 'hero', type }, '*')

window.addEventListener('message', (event) => {
  if (event.source === window.parent && event.data?.source === 'hero-host') {
    document.documentElement.style.colorScheme = event.data.scheme
    requestAnimationFrame(() => requestAnimationFrame(() => send('painted')))
  }
})

createRoot(document.getElementById('root')).render(
  <App onEdit={() => send('edit')} onToggleTheme={() => send('theme')} />,
)

requestAnimationFrame(() => document.fonts.ready.then(() => send('ready')))
`

const file = (contents: string) => ({ file: { contents } })

export function createHeroTemplate({ jsx, css }: HeroSource): Template {
  return {
    id: 'www-hero',
    name: 'This page',
    description: 'The landing page hero, running inside the landing page',
    files: {
      'package.json': file(JSON.stringify({
        name: 'this-page',
        private: true,
        type: 'module',
        scripts: { dev: 'vite' },
        dependencies,
        devDependencies,
      }, null, 2)),
      'vite.config.js': file(`import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [react()] })
`),
      'index.html': file(`<!doctype html>
<html lang="en" style="color-scheme: light dark">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Playground</title>
    <link rel="stylesheet" href="${FONT_URL.replace(/&/g, '&amp;')}" crossorigin />
    <style>body { margin: 0; -webkit-font-smoothing: antialiased; }</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`),
      'src': {
        directory: {
          'app.jsx': file(jsx),
          'app.css': file(css),
          'main.jsx': file(MAIN),
        },
      },
    },
    dependencies,
    devDependencies,
    commands: { dev: 'npm run dev' },
    entryFile: '/src/app.jsx',
    hiddenFiles: ['/package-lock.json', '/vite.config.js', '/src/main.jsx'],
  }
}
