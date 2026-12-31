import type { Template } from '@setemiojo/playground-templates'
import type { BundledLanguage, SpecialLanguage, ThemedToken, ThemeRegistration } from 'shiki'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import * as templatesPackage from '@setemiojo/playground-templates'
import { createHighlighter } from 'shiki'
import { AssembleSection } from './assemble-section'
import { CustomSection } from './custom-section'
import { HeroPrototype } from './hero-prototype'
import { OwnershipSection } from './ownership-section'
import { StartSection } from './start-section'
import { TemplatesSection } from './templates-section'
import { TourSection } from './tour-section'

const read = (name: string) => readFileSync(path.join(process.cwd(), 'src/hero', name), 'utf8')

// The install command and example come from the package's README, so the two can't disagree.
function readGuide(name: string) {
  const readme = readFileSync(path.join(process.cwd(), '../../packages', name, 'README.md'), 'utf8')
  const install = readme.match(/```bash\n([\s\S]+?)\n```/)?.[1]
  const example = readme.match(/## Quick start\n+```\w+\n([\s\S]+?)\n```/)?.[1]
  const exampleLang = readme.match(/## Quick start\n+```(\w+)\n/)?.[1] ?? 'tsx'
  if (!install || !example)
    throw new Error(`packages/${name}/README.md needs an install command and a quick start`)
  return { install, example, exampleLang }
}

const CUSTOM_STARTER = `const server = \`import { createServer } from 'node:http'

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

const HEADERS_SNIPPET = 'Cross-Origin-Opener-Policy: same-origin\nCross-Origin-Embedder-Policy: require-corp'

// Three sentinel colors let us emit only tok-k / tok-c / tok-q classes with no inline styles.
const MONO_THEME: ThemeRegistration = {
  name: 'playground-mono',
  type: 'light',
  settings: [
    { settings: { foreground: '#000000' } },
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#000002' },
    },
    {
      scope: [
        'keyword',
        'storage',
        'entity.name.tag',
        'entity.name.type',
        'support.type',
        'constant.language',
        'keyword.operator.expression',
      ],
      settings: { foreground: '#000001' },
    },
    {
      scope: [
        'punctuation.separator',
        'punctuation.terminator',
        'meta.brace',
        'keyword.operator.assignment',
      ],
      settings: { foreground: '#000003' },
    },
  ],
}

const COLOR_TO_TAG: Record<string, { open: string, close: string } | null> = {
  '#000001': { open: '<b>', close: '</b>' },
  '#000002': { open: '<i>', close: '</i>' },
  '#000003': { open: '<span class="q">', close: '</span>' },
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function renderTokens(lines: ThemedToken[][]): string[] {
  return lines.map((line) => {
    let out = ''
    let activeColor = ''
    let buffer = ''

    const flush = () => {
      if (!buffer)
        return
      const escaped = escapeHtml(buffer)
      const tag = activeColor ? (COLOR_TO_TAG[activeColor] ?? null) : null
      out += tag ? `${tag.open}${escaped}${tag.close}` : escaped
      buffer = ''
    }

    for (const token of line) {
      const color = token.color?.toLowerCase() ?? ''
      const mapped = color in COLOR_TO_TAG ? color : ''
      if (mapped !== activeColor) {
        flush()
        activeColor = mapped
      }
      buffer += token.content
    }
    flush()
    return out
  })
}

const EXT_TO_LANG: Record<string, BundledLanguage> = {
  js: 'jsx',
  jsx: 'jsx',
  mjs: 'js',
  cjs: 'js',
  ts: 'tsx',
  tsx: 'tsx',
  json: 'json',
  html: 'html',
  css: 'css',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  md: 'md',
}

function langForPath(filePath: string): BundledLanguage | SpecialLanguage {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? ''
  return EXT_TO_LANG[ext] ?? 'text'
}

function listFiles(tree: Template['files'], folder = ''): Record<string, string> {
  return Object.assign({}, ...Object.entries(tree).map(([name, node]) => {
    const filePath = `${folder}/${name}`
    if ('directory' in node)
      return listFiles(node.directory, filePath)
    return 'contents' in node.file ? { [filePath]: String(node.file.contents).trim() } : {}
  }))
}

function highlightHeaders(text: string): string {
  return text.split('\n').map((line) => {
    const idx = line.indexOf(':')
    if (idx === -1)
      return escapeHtml(line)
    return `<b>${escapeHtml(line.slice(0, idx))}</b><span class="q">:</span>${escapeHtml(line.slice(idx + 1))}`
  }).join('\n')
}

// The same two files are rendered as the page and handed to the playground.
export default async function Page() {
  // Double quotes, so a visitor can type an apostrophe without breaking the page.
  const jsx = read('app.jsx').replace(/headline = '(.*)'/, 'headline = "$1"')

  const highlighter = await createHighlighter({
    themes: [MONO_THEME],
    langs: ['jsx', 'js', 'tsx', 'json', 'html', 'css', 'vue', 'svelte', 'astro', 'md', 'bash'],
  })

  const highlightLines = (code: string, lang: BundledLanguage | SpecialLanguage): string[] => {
    if (lang === 'text')
      return code.split('\n').map(escapeHtml)
    const { tokens } = highlighter.codeToTokens(code, { lang, theme: 'playground-mono' })
    return renderTokens(tokens)
  }

  const highlightCode = (code: string, lang: BundledLanguage | SpecialLanguage): string =>
    highlightLines(code, lang).join('\n')

  const sourceLinesHtml = highlightLines(jsx.trimEnd(), 'jsx')

  const snippetOpenHtml = {
    react: [
      highlightCode('<Playground template={page}>', 'jsx'),
      highlightCode('  <div className="frame">', 'jsx'),
    ],
    vue: [
      highlightCode('<Playground :template="page">', 'vue'),
      highlightCode('  <div class="frame">', 'vue'),
    ],
  }
  const pieceTagsHtml = {
    files: highlightCode('    <PlaygroundFileTree />', 'jsx'),
    editor: highlightCode('    <PlaygroundEditor />', 'jsx'),
    panel: highlightCode('    <PlaygroundPanel />', 'jsx'),
  }
  const assembleInstallHtml = {
    react: highlightCode('npm install @setemiojo/playground-react @setemiojo/playground-templates', 'bash'),
    vue: highlightCode('npm install @setemiojo/playground-vue @setemiojo/playground-templates', 'bash'),
  }

  // Build and highlight all 11 templates on the server so the templates package stays out of the client bundle.
  const templates = Object.entries(templatesPackage).map(([exportName, template]) => {
    const files = listFiles(template.files)
    const filesHtml = Object.fromEntries(
      Object.entries(files).map(([filePath, content]) => [filePath, highlightCode(content, langForPath(filePath))]),
    )
    const importCommand = `import { ${exportName} } from '@setemiojo/playground-templates'`
    return {
      id: template.id,
      name: template.name,
      description: template.description,
      entryFile: template.entryFile ?? Object.keys(files)[0],
      devCommand: template.commands.dev,
      script: JSON.parse(files['/package.json']).scripts.dev as string,
      filePaths: Object.keys(files),
      filesHtml,
      importCommand,
      importHtml: highlightCode(importCommand, 'ts'),
    }
  }).sort((a, b) => a.id.localeCompare(b.id))

  const buildGuide = (id: 'react' | 'vue' | 'core') => {
    const guide = readGuide(id)
    const exampleLang = EXT_TO_LANG[guide.exampleLang] ?? 'tsx'
    return {
      install: guide.install,
      installHtml: highlightCode(guide.install, 'bash'),
      example: guide.example,
      exampleHtml: highlightCode(guide.example, exampleLang),
    }
  }

  const starterHtml = highlightCode(CUSTOM_STARTER, 'js')
  const usageHtml = {
    codemirror: highlightCode('<Playground template={myTemplate} options={{ editor: \'codemirror\' }}>', 'jsx'),
    monaco: highlightCode('<Playground template={myTemplate} options={{ editor: \'monaco\' }}>', 'jsx'),
  }

  return (
    <HeroPrototype source={{ jsx, css: read('app.css') }} sourceLinesHtml={sourceLinesHtml}>
      <AssembleSection
        snippetOpenHtml={snippetOpenHtml}
        pieceTagsHtml={pieceTagsHtml}
        installHtml={assembleInstallHtml}
        closeDivHtml={highlightCode('  </div>', 'jsx')}
        closePlaygroundHtml={highlightCode('</Playground>', 'jsx')}
      />
      <OwnershipSection />
      <TemplatesSection templates={templates} />
      <CustomSection starter={CUSTOM_STARTER} starterHtml={starterHtml} usageHtml={usageHtml} />
      <TourSection />
      <StartSection
        guides={{ react: buildGuide('react'), vue: buildGuide('vue'), core: buildGuide('core') }}
        headersHtml={highlightHeaders(HEADERS_SNIPPET)}
      />
    </HeroPrototype>
  )
}
