import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { CONSOLE_FORWARDER_SCRIPT } from './console-forwarder'
import {
  astroTemplate,
  honoTemplate,
  nextjsTemplate,
  nodeTemplate,
  reactEslintTemplate,
  reactTemplate,
  solidTemplate,
  svelteTemplate,
  vanillaTemplate,
  vueEslintTemplate,
  vueTemplate,
} from './index'

function extractForwarderJs(html: string): string | null {
  const match = html.match(/<script data-playground-console>([\s\S]*?)<\/script>/)
  return match ? match[1] : null
}

describe('console-forwarder', () => {
  const viteTemplates = [
    vanillaTemplate,
    reactTemplate,
    reactEslintTemplate,
    vueTemplate,
    vueEslintTemplate,
    solidTemplate,
    svelteTemplate,
  ]

  it('produces valid JavaScript with no literal newlines', () => {
    const js = extractForwarderJs(CONSOLE_FORWARDER_SCRIPT)
    expect(js).not.toBeNull()
    expect(js!).not.toContain('\n')
    expect(() => new vm.Script(js!)).not.toThrow()
  })

  it.each(viteTemplates)('embeds a parseable forwarder script in %s', (template) => {
    const entry = template.files['index.html']
    expect(entry && 'file' in entry && 'contents' in entry.file).toBe(true)
    const html = (entry as { file: { contents: string } }).file.contents
    const js = extractForwarderJs(html)
    expect(js).not.toBeNull()
    expect(() => new vm.Script(js!)).not.toThrow()
  })

  it('forwards Error stacks and plain-object unhandled rejections safely', () => {
    const posted: Array<{ payload: unknown, targetOrigin: string }> = []
    const listeners = new Map<string, Array<(event: unknown) => void>>()

    const sandboxConsole: Record<string, (...args: unknown[]) => void> = {
      log: () => {},
      warn: () => {},
      error: () => {},
      info: () => {},
      clear: () => {},
    }

    const sandbox: Record<string, unknown> = {
      console: sandboxConsole,
      parent: {
        postMessage: (payload: unknown, targetOrigin: string) => {
          posted.push({ payload, targetOrigin })
        },
      },
      addEventListener: (event: string, handler: (event: unknown) => void) => {
        const list = listeners.get(event) ?? []
        list.push(handler)
        listeners.set(event, list)
      },
    }
    sandbox.window = sandbox

    const js = extractForwarderJs(CONSOLE_FORWARDER_SCRIPT)!
    vm.runInNewContext(js, sandbox)

    // Construct Error inside the VM realm so `instanceof Error` matches
    vm.runInNewContext(
      `var err = new Error('boom'); err.stack = 'Error: boom\\n    at test.js:1:1'; console.error(err);`,
      sandbox,
    )

    const rejectionHandlers = listeners.get('unhandledrejection') ?? []
    expect(rejectionHandlers).toHaveLength(1)
    rejectionHandlers[0]({ reason: { code: 'E_FAIL', detail: 42 } })

    expect(posted).toHaveLength(2)
    expect(posted[0].payload).toEqual({
      source: 'playground-console',
      type: 'error',
      args: ['boom\nError: boom\n    at test.js:1:1'],
    })
    expect(posted[1].payload).toEqual({
      source: 'playground-console',
      type: 'error',
      args: ['Unhandled promise rejection: {\n  "code": "E_FAIL",\n  "detail": 42\n}'],
    })
  })
})

describe('template manifests', () => {
  const allTemplates = [
    vanillaTemplate,
    reactTemplate,
    reactEslintTemplate,
    vueTemplate,
    vueEslintTemplate,
    solidTemplate,
    svelteTemplate,
    astroTemplate,
    nextjsTemplate,
    nodeTemplate,
    honoTemplate,
  ]

  function hasPath(tree: Record<string, unknown>, path: string): boolean {
    const parts = path.split('/').filter(Boolean)
    let cursor: Record<string, unknown> = tree
    for (let i = 0; i < parts.length; i++) {
      const node = cursor[parts[i]] as Record<string, unknown> | undefined
      if (!node)
        return false
      if (i === parts.length - 1)
        return 'file' in node
      if (!('directory' in node))
        return false
      cursor = node.directory as Record<string, unknown>
    }
    return false
  }

  it.each(allTemplates)('keeps package.json deps synced and entryFile present for $id', (template) => {
    const pkgNode = template.files['package.json'] as { file: { contents: string } }
    const pkg = JSON.parse(pkgNode.file.contents)
    expect(pkg.dependencies ?? {}).toEqual(template.dependencies)
    expect(pkg.devDependencies ?? {}).toEqual(template.devDependencies)
    expect(hasPath(template.files as Record<string, unknown>, template.entryFile)).toBe(true)
  })
})
