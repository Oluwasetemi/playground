import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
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
  if (!install || !example)
    throw new Error(`packages/${name}/README.md needs an install command and a quick start`)
  return { install, example }
}

// The same two files are rendered as the page and handed to the playground.
export default function Page() {
  // Double quotes, so a visitor can type an apostrophe without breaking the page.
  const jsx = read('app.jsx').replace(/headline = '(.*)'/, 'headline = "$1"')
  return (
    <HeroPrototype source={{ jsx, css: read('app.css') }}>
      <AssembleSection />
      <OwnershipSection />
      <TemplatesSection />
      <CustomSection />
      <TourSection />
      <StartSection guides={{ react: readGuide('react'), vue: readGuide('vue'), core: readGuide('core') }} />
    </HeroPrototype>
  )
}
