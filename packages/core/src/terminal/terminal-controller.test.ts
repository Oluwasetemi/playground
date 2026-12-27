import type { PlaygroundEvents } from '../engine/types'
import { describe, expect, it } from 'vitest'
import { EventEmitter } from '../engine/EventEmitter'
import { TerminalController } from './TerminalController'

describe('terminalController', () => {
  it('mounts synchronously so early output is captured and ignores invalid message types', async () => {
    const events = new EventEmitter<PlaygroundEvents>()
    const controller = new TerminalController(events)
    const container = document.createElement('div')

    await controller.mount(container)
    events.emit('process:output', {
      processId: 'npm-install',
      command: 'npm install',
      type: 'stdout',
      data: '\x1B[32minstalled\x1B[0m',
      timestamp: Date.now(),
    })
    events.emit('console:message', {
      type: 'log" onclick="alert(1)' as 'log',
      args: ['should be dropped'],
      timestamp: Date.now(),
    })
    events.emit('console:message', {
      type: 'error',
      args: ['<img src=x onerror=alert(1)>'],
      timestamp: Date.now(),
    })

    expect(container.childElementCount).toBe(2)
    expect(container.children[0].className).toBe('terminal-output')
    expect(container.children[0].textContent).toBe('installed')
    expect(container.children[1].className).toBe('terminal-error')
    expect(container.children[1].textContent).toBe('<img src=x onerror=alert(1)>')
    expect(container.querySelector('img')).toBeNull()

    controller.destroy()
  })

  it('caps output at 1000 lines, clears properly, and stops listening after destroy', async () => {
    const events = new EventEmitter<PlaygroundEvents>()
    const controller = new TerminalController(events)
    const container = document.createElement('div')

    await controller.mount(container)
    for (let i = 0; i < 1005; i++) {
      events.emit('process:output', {
        processId: 'dev',
        command: 'vite',
        type: 'stdout',
        data: `line-${i}`,
        timestamp: i,
      })
    }

    expect(container.childElementCount).toBe(1000)
    expect(container.firstElementChild?.textContent).toBe('line-5')
    expect(container.lastElementChild?.textContent).toBe('line-1004')

    controller.clear()
    expect(container.childElementCount).toBe(0)

    controller.destroy()
    events.emit('process:output', {
      processId: 'dev',
      command: 'vite',
      type: 'stdout',
      data: 'after-destroy',
      timestamp: Date.now(),
    })
    expect(container.childElementCount).toBe(0)
  })
})
