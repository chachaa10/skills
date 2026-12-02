import { writeFile } from 'node:fs/promises'
import { ConventionalChangelog } from 'conventional-changelog'

const currentTag = process.env.CURRENT_TAG
if (!currentTag) {
  throw new Error('CURRENT_TAG is required')
}

const previousTag = process.env.PREVIOUS_TAG || undefined
const version = currentTag.replace(/^v/, '')
const outputFile = process.env.OUTPUT_FILE || 'RELEASE_NOTES.md'

const types = [
  { type: 'feat', section: 'Features' },
  { type: 'feature', section: 'Features' },
  { type: 'fix', section: 'Bug Fixes' },
  { type: 'perf', section: 'Performance Improvements' },
  { type: 'revert', section: 'Reverts' },
  { type: 'refactor', section: 'Code Refactoring', effect: 'changelog' },
  { type: 'docs', section: 'Documentation', effect: 'changelog' },
  { type: 'test', section: 'Tests', effect: 'changelog' },
  { type: 'build', section: 'Build System', effect: 'changelog' },
  { type: 'ci', section: 'Continuous Integration', effect: 'changelog' },
  { type: 'style', section: 'Styles', effect: 'changelog' },
  { type: 'chore', section: 'Miscellaneous Chores', effect: 'hidden' },
]

const generator = new ConventionalChangelog()
  .loadPreset({ name: 'conventionalcommits', types })
  .tags({ prefix: 'v' })
  .commits(previousTag ? { from: previousTag, to: currentTag } : { to: currentTag })
  .readRepository()
  .context({ version })
  .options({ releaseCount: 1, outputUnreleased: false })

let notes = ''
for await (const section of generator.write()) {
  notes += section
}

if (!notes.trim()) {
  notes = `## ${version}\n\nNo conventional commit changes.\n`
}

await writeFile(outputFile, notes)
console.log(`wrote release notes for ${currentTag} to ${outputFile}`)
