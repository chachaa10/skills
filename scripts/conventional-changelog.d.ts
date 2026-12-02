declare module 'conventional-changelog' {
  export interface CommitType {
    type: string;
    section: string;
    effect?: string;
  }

  export interface ChangelogBuilder {
    loadPreset(preset: { name: string; types: readonly CommitType[] }): ChangelogBuilder;
    tags(options: { prefix: string }): ChangelogBuilder;
    commits(range: { from?: string; to: string }): ChangelogBuilder;
    readRepository(): ChangelogBuilder;
    context(value: { version: string }): ChangelogBuilder;
    options(value: { releaseCount: number; outputUnreleased: boolean }): ChangelogBuilder;
    write(): AsyncIterable<string>;
  }

  export class ConventionalChangelog {
    loadPreset(preset: { name: string; types: readonly CommitType[] }): ChangelogBuilder;
    tags(options: { prefix: string }): ChangelogBuilder;
    commits(range: { from?: string; to: string }): ChangelogBuilder;
    readRepository(): ChangelogBuilder;
    context(value: { version: string }): ChangelogBuilder;
    options(value: { releaseCount: number; outputUnreleased: boolean }): ChangelogBuilder;
    write(): AsyncIterable<string>;
  }
}
