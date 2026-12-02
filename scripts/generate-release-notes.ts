import { log } from 'node:console';
import { writeFile } from 'node:fs/promises';
import process from 'node:process';

import { ConventionalChangelog, type CommitType } from 'conventional-changelog';

const currentTag = process.env.CURRENT_TAG;
if (currentTag === undefined || currentTag === '') {
  throw new Error('CURRENT_TAG is required');
}

const envPreviousTag = process.env.PREVIOUS_TAG;
const previousTag =
  envPreviousTag === undefined || envPreviousTag === '' ? undefined : envPreviousTag;
const version = currentTag.replace(/^v/, '');

const envOutputFile = process.env.OUTPUT_FILE;
const outputFile =
  envOutputFile === undefined || envOutputFile === '' ? 'RELEASE_NOTES.md' : envOutputFile;

const types: readonly CommitType[] = [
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
];

const generator = new ConventionalChangelog()
  .loadPreset({ name: 'conventionalcommits', types })
  .tags({ prefix: 'v' })
  .commits(previousTag === undefined ? { to: currentTag } : { from: previousTag, to: currentTag })
  .readRepository()
  .context({ version })
  .options({ releaseCount: 1, outputUnreleased: false });

let notes = '';
for await (const section of generator.write()) {
  notes += section;
}

if (!notes.trim()) {
  notes = `## ${version}\n\nNo conventional commit changes.\n`;
}

await writeFile(outputFile, notes);
log(`wrote release notes for ${currentTag} to ${outputFile}`);
