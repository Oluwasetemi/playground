import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { AssembleSection } from './assemble-section'
import { HeroPrototype } from './hero-prototype'
import { OwnershipSection } from './ownership-section'
import { TemplatesSection } from './templates-section'

const read = (name: string) => readFileSync(path.join(process.cwd(), 'src/hero', name), 'utf8')

// The same two files are rendered as the page and handed to the playground.
export default function Page() {
  // Double quotes, so a visitor can type an apostrophe without breaking the page.
  const jsx = read('app.jsx').replace(/headline = '(.*)'/, 'headline = "$1"')
  return (
    <HeroPrototype source={{ jsx, css: read('app.css') }}>
      <AssembleSection />
      <OwnershipSection />
      <TemplatesSection />
    </HeroPrototype>
  )
}
