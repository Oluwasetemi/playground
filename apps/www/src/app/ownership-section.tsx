import type { ReactNode } from 'react'
import './ownership-section.css'

interface Item {
  name: string
  detail: ReactNode
}

const YOURS: Item[] = [
  {
    name: 'The interface',
    detail: 'Every part is a component with plain CSS classes. Restyle it, move it, or replace it with your own.',
  },
  {
    name: 'The projects',
    detail: 'A template is an object in your code: files, packages and a dev command. Use one of the 11 included or write your own.',
  },
  {
    name: 'The state',
    detail: 'Files, status, console output and errors are there to read and subscribe to, so the playground can talk to the rest of your app.',
  },
  {
    name: 'The edits',
    detail: 'Saved copies stay in the visitor’s browser. Read them from the engine if you want to store them yourself.',
  },
  {
    name: 'The source',
    detail: (
      <>
        MIT licensed and
        {' '}
        <a href="https://github.com/Oluwasetemi/playground">on GitHub</a>
        . Fork it if you need to.
      </>
    ),
  },
]

const BORROWED: Item[] = [
  {
    name: 'The runtime',
    detail: (
      <>
        Node.js runs in the browser through WebContainers, made by StackBlitz.
        {' '}
        <a href="https://webcontainers.io/enterprise">You need their licence</a>
        {' '}
        for commercial, for-profit use in production.
      </>
    ),
  },
  {
    name: 'The reach',
    detail: (
      <>
        Desktop Chrome and Edge work best.
        {' '}
        <a href="https://webcontainers.io/guides/browser-support">Safari is in beta and Firefox in alpha</a>
        . iPhone and iPad can’t run projects yet.
      </>
    ),
  },
]

export function OwnershipSection() {
  return (
    <section className="ownership" aria-labelledby="ownership-title">
      <h2 id="ownership-title">Keep the keys.</h2>
      <Group
        title="Yours"
        intro="The playground is a set of packages, not a hosted service. You install it, and this much belongs to you."
        items={YOURS}
      />
      <Group
        title="Borrowed"
        intro="Two things come from someone else. Check them before you build on this."
        items={BORROWED}
        hollow
      />
    </section>
  )
}

function Group({ title, intro, items, hollow = false }: { title: string, intro: string, items: Item[], hollow?: boolean }) {
  return (
    <div className="ownership-group" data-hollow={hollow}>
      <div className="ownership-intro">
        <h3>{title}</h3>
        <p>{intro}</p>
      </div>
      <dl>
        {items.map(item => (
          <div key={item.name}>
            <dt>{item.name}</dt>
            <dd>{item.detail}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
