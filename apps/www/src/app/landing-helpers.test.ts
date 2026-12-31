import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'
import { readHeadline } from '../hero/hero-template'
import { buildPage } from './assemble-section'

describe('landing page helpers', () => {
  it('reads single-, double-, and backtick-quoted headlines with escapes', () => {
    expect(readHeadline(`const headline = 'Hello world'`)).toBe('Hello world')
    expect(readHeadline(`const headline = "It's live"`)).toBe(`It's live`)
    expect(readHeadline(`const headline = \`Build fast\``)).toBe('Build fast')
    expect(readHeadline(`const headline = "Say \\"hi\\""`)).toBe('Say "hi"')
    expect(readHeadline(`export default function App() {}`)).toBeUndefined()
  })

  it('escapes closing script and style tags case-insensitively in buildPage', () => {
    const html = buildPage({
      '/index.html': `<link rel="stylesheet" href="style.css"><script src="script.js"></script>`,
      '/style.css': `body::after { content: "</STYLE><script>alert(1)</style>"; }`,
      '/script.js': `const s = "</SCRIPT></script>"`,
    })

    expect(html).not.toMatch(/<\/style>";/i)
    expect(html.match(/<\\\/style/g)).toHaveLength(2)
    expect(html).not.toMatch(/<\/script><\/script>"/i)
    expect(html).not.toMatch(/<\/SCRIPT>/)
    expect(html.match(/<\\\/script/g)).toHaveLength(2)
  })

  it('keeps package README install and quick-start blocks matching readGuide', () => {
    const expectedPackages = {
      react: { installToken: '@setemiojo/playground-react', exampleToken: '<Playground' },
      vue: { installToken: '@setemiojo/playground-vue', exampleToken: '<Playground' },
      core: { installToken: '@setemiojo/playground-core', exampleToken: 'PlaygroundEngine' },
    } as const

    for (const [name, expected] of Object.entries(expectedPackages)) {
      const readmePath = path.join(process.cwd(), 'packages', name, 'README.md')
      const readme = readFileSync(readmePath, 'utf8')
      const install = readme.match(/```bash\n([\s\S]+?)\n```/)?.[1]
      const example = readme.match(/## Quick start\n+```\w+\n([\s\S]+?)\n```/)?.[1]

      expect(install, `${name} install command`).toBeTruthy()
      expect(install).toContain(expected.installToken)
      expect(example, `${name} quick start example`).toBeTruthy()
      expect(example).toContain(expected.exampleToken)
    }
  })
})
