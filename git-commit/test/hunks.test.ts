import { chmod, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  expectExitStatus,
  expectGitStatusHas,
  expectMode,
  expectNoStagedDiff,
  expectStagedDiff,
  expectStagedEmpty,
  expectStderrHas,
  expectStdoutHas,
  expectUnstagedDiff,
  expectUnstagedEmpty,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type CliResult = Awaited<ReturnType<typeof runCli>>;
type Fixture = Parameters<Parameters<typeof withFixture>[0]>[0];

function run(fixture: Fixture, args: readonly string[]): Promise<CliResult> {
  return runCli(args, { cwd: fixture.root });
}

function numberedLines(count: number, overrides: Readonly<Record<number, string>> = {}): string {
  const lines: string[] = [];
  for (let line = 1; line <= count; line += 1) {
    lines.push(overrides[line] ?? `line ${line}`);
  }
  return `${lines.join('\n')}\n`;
}

async function checkHunksMode(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', numberedLines(20));
  await fixture.commit();
  await fixture.write('f.txt', numberedLines(20, { 2: 'line 2 fixed', 19: 'line 19 feature' }));
  const selected = await run(fixture, ['--hunks', 'f.txt', '1']);
  expectExitStatus(selected, 0, 'hunks mode: valid rc');
  await expectStagedDiff(fixture, '+line 2 fixed', 'hunks mode: selected staged');
  await expectNoStagedDiff(fixture, '+line 19 feature', 'hunks mode: other not staged');
  const invalid = await run(fixture, ['--hunks', 'f.txt', 'x']);
  expectExitStatus(invalid, 1, 'hunks mode: invalid rc');
  expectStderrHas(invalid, 'invalid hunk selector', 'hunks mode: invalid message');
}

async function setupDiffConfig(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', numberedLines(30));
  await fixture.commit();
  await fixture.write('f.txt', numberedLines(30, { 2: 'line 2 fixed', 25: 'line 25 feature' }));
  await fixture.git(['config', 'diff.noprefix', 'true']);
  await fixture.git(['config', 'diff.mnemonicPrefix', 'true']);
  await fixture.git(['config', 'diff.context', '7']);
  await fixture.git(['config', 'diff.interhunkcontext', '100']);
  await fixture.git(['config', 'color.ui', 'always']);
}

async function checkDiffConfigOverrides(fixture: Fixture): Promise<void> {
  await setupDiffConfig(fixture);
  const list = await run(fixture, ['--list', 'f.txt']);
  expectExitStatus(list, 0, 'config: list rc');
  expectStdoutHas(list, 'hunks: 2', 'config: interhunkcontext overridden');
  expectStdoutHas(list, '@@ -2 +2 @@', 'config: context overridden');
  const staged = await run(fixture, ['f.txt', '1']);
  expectExitStatus(staged, 0, 'config: stage rc');
  await expectStagedDiff(fixture, '+line 2 fixed', 'config: hunk staged');
  await expectNoStagedDiff(fixture, '+line 25 feature', 'config: other hunk not staged');
}

async function checkDiffExternal(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\n');
  await fixture.git(['config', 'diff.external', 'false']);
  const result = await run(fixture, ['f.txt', '1']);
  expectExitStatus(result, 0, 'config: external diff bypassed');
  await expectStagedDiff(fixture, '+B', 'config: external diff staged');
}

async function checkDiffCustomDriver(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\n');
  await fixture.write('.gitattributes', '*.txt diff=broken\n');
  await fixture.git(['config', 'diff.broken.command', 'false']);
  const result = await run(fixture, ['f.txt', '1']);
  expectExitStatus(result, 0, 'config: custom diff driver bypassed');
  await expectStagedDiff(fixture, '+B', 'config: custom driver staged');
}

async function checkDiffTextconv(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\n');
  await fixture.write('.gitattributes', '*.txt diff=broken\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\n');
  await fixture.git(['config', 'diff.broken.textconv', 'sed s/^/X/']);
  const result = await run(fixture, ['f.txt', '1']);
  expectExitStatus(result, 0, 'config: textconv bypassed');
  await expectStagedDiff(fixture, '+B', 'config: textconv staged');
}

async function checkDiffAutocrlf(fixture: Fixture): Promise<void> {
  await fixture.git(['config', 'core.autocrlf', 'true']);
  await fixture.write('f.txt', 'a\r\nb\r\nc\r\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\r\nB\r\nc\r\n');
  const result = await run(fixture, ['f.txt', '1']);
  expectExitStatus(result, 0, 'config: autocrlf rc');
  await expectStagedDiff(fixture, '+B', 'config: autocrlf staged');
}

async function checkDiffQuotePath(fixture: Fixture): Promise<void> {
  await fixture.git(['config', 'core.quotePath', 'false']);
  await fixture.write('héllo.txt', 'a\nb\n');
  await fixture.commit();
  await fixture.write('héllo.txt', 'a\nB\n');
  const result = await run(fixture, ['héllo.txt', '1']);
  expectExitStatus(result, 0, 'config: quotePath false rc');
  await expectStagedDiff(fixture, '+B', 'config: quotePath false staged');
}

async function setupWholeMode(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', numberedLines(10));
  await fixture.write('g.txt', 'a\nb\n');
  await fixture.commit();
  await fixture.write('f.txt', numberedLines(10, { 2: 'line 2 fixed', 9: 'line 9 feature' }));
  await fixture.write('g.txt', 'a\nB\n');
}

async function checkWholeBarePath(fixture: Fixture): Promise<void> {
  const bare = await run(fixture, ['f.txt']);
  expectExitStatus(bare, 0, 'whole: bare path rc');
  await expectStagedDiff(fixture, '+line 2 fixed', 'whole: first change staged');
  await expectStagedDiff(fixture, '+line 9 feature', 'whole: second change staged');
  await expectUnstagedDiff(fixture, '+B', 'whole: other path remains');
}

async function checkWholeMultiPath(fixture: Fixture): Promise<void> {
  await fixture.git(['reset', '-q']);
  const multi = await run(fixture, ['f.txt', 'g.txt']);
  expectExitStatus(multi, 0, 'whole: multi-path rc');
  await expectStagedDiff(fixture, '+line 2 fixed', 'whole: multi first staged');
  await expectStagedDiff(fixture, '+B', 'whole: multi second staged');
  await expectUnstagedEmpty(fixture, 'whole: multi nothing unstaged');
}

async function checkWholeMode(fixture: Fixture): Promise<void> {
  await setupWholeMode(fixture);
  await checkWholeBarePath(fixture);
  await checkWholeMultiPath(fixture);
}

async function checkWholeSpacePath(fixture: Fixture): Promise<void> {
  await fixture.write('a b.txt', 'x\ny\n');
  await fixture.commit();
  await fixture.write('a b.txt', 'x\nY\n');
  const result = await run(fixture, ['a b.txt']);
  expectExitStatus(result, 0, 'whole: space path rc');
  await expectStagedDiff(fixture, '+Y', 'whole: space path staged');
}

async function checkWholeNoChanges(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\n');
  await fixture.commit();
  const result = await run(fixture, ['f.txt']);
  expectExitStatus(result, 0, 'whole: no changes rc');
  expectStdoutHas(result, 'nothing to stage', 'whole: no changes message');
  await expectStagedEmpty(fixture, 'whole: no changes index empty');
}

async function checkWholeInvalidMulti(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\n');
  const result = await run(fixture, ['f.txt', 'nope.txt']);
  expectExitStatus(result, 1, 'whole: invalid multi rc');
  expectStderrHas(result, 'does not exist', 'whole: invalid multi message');
  await expectStagedEmpty(fixture, 'whole: valid path not staged after invalid');
}

async function setupWholeFileTypes(fixture: Fixture): Promise<void> {
  await fixture.write('del.txt', 'a\nb\n');
  await fixture.write('old.txt', 'old\n');
  await fixture.write('mode.sh', 'a\nb\n');
  await fixture.write('bin.dat', new Uint8Array([0, 1, 2]));
  await fixture.commit();
  await rm(join(fixture.root, 'del.txt'));
  await rename(join(fixture.root, 'old.txt'), join(fixture.root, 'moved.txt'));
  await chmod(join(fixture.root, 'mode.sh'), 0o755);
  await fixture.write('bin.dat', new Uint8Array([0, 1, 3]));
  await fixture.write('newfile.txt', 'new\ncontent\n');
}

async function checkWholeDeletion(fixture: Fixture): Promise<void> {
  const deletion = await run(fixture, ['del.txt']);
  expectExitStatus(deletion, 0, 'whole types: deletion rc');
  await expectGitStatusHas(fixture, 'D  del.txt', 'whole types: deletion staged');
}

async function checkWholeRename(fixture: Fixture): Promise<void> {
  const renameResult = await run(fixture, ['old.txt', 'moved.txt']);
  expectExitStatus(renameResult, 0, 'whole types: rename rc');
  await expectStagedDiff(fixture, 'rename from old.txt', 'whole types: rename old');
  await expectStagedDiff(fixture, 'rename to moved.txt', 'whole types: rename new');
}

async function checkWholeModeChange(fixture: Fixture): Promise<void> {
  const mode = await run(fixture, ['mode.sh']);
  expectExitStatus(mode, 0, 'whole types: mode rc');
  await expectMode(fixture, 'mode.sh', '100755', 'whole types: mode staged');
}

async function checkWholeBinary(fixture: Fixture): Promise<void> {
  const binary = await run(fixture, ['bin.dat']);
  expectExitStatus(binary, 0, 'whole types: binary rc');
  expectStderrHas(binary, 'binary file', 'whole types: binary warning');
  await expectGitStatusHas(fixture, 'M  bin.dat', 'whole types: binary staged');
}

async function checkWholeNewFile(fixture: Fixture): Promise<void> {
  const newFile = await run(fixture, ['newfile.txt']);
  expectExitStatus(newFile, 0, 'whole types: new file rc');
  await expectGitStatusHas(fixture, 'A  newfile.txt', 'whole types: new file staged');
}

async function checkWholeFileTypes(fixture: Fixture): Promise<void> {
  await setupWholeFileTypes(fixture);
  await checkWholeDeletion(fixture);
  await checkWholeRename(fixture);
  await checkWholeModeChange(fixture);
  await checkWholeBinary(fixture);
  await checkWholeNewFile(fixture);
}

async function checkWholeDryRun(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\n');
  const result = await run(fixture, ['-n', 'f.txt']);
  expectExitStatus(result, 0, 'whole dry-run: rc');
  expectStdoutHas(result, 'path: f.txt', 'whole dry-run: path header');
  expectStdoutHas(result, '+B', 'whole dry-run: diff');
  await expectStagedEmpty(fixture, 'whole dry-run: index unchanged');
}

async function checkPathsMode(fixture: Fixture): Promise<void> {
  await fixture.write('1', 'a\nb\n');
  await fixture.write('2', 'a\nb\n');
  await fixture.commit();
  await fixture.write('1', 'a\nB\n');
  await fixture.write('2', 'a\nB\n');
  const result = await run(fixture, ['--paths', '1', '2']);
  expectExitStatus(result, 0, 'paths mode: rc');
  await expectStagedDiff(fixture, '+B', 'paths mode: staged');
  await expectUnstagedEmpty(fixture, 'paths mode: nothing unstaged');
}

describe('hunks and whole-path staging', () => {
  it('test_hunks_mode', async () => {
    expect.hasAssertions();
    await withFixture(checkHunksMode);
  });

  it('test_diff_config', async () => {
    expect.hasAssertions();
    await withFixture(checkDiffConfigOverrides);
    await withFixture(checkDiffExternal);
    await withFixture(checkDiffCustomDriver);
    await withFixture(checkDiffTextconv);
    await withFixture(checkDiffAutocrlf);
    await withFixture(checkDiffQuotePath);
  });

  it('test_whole_mode', async () => {
    expect.hasAssertions();
    await withFixture(checkWholeMode);
    await withFixture(checkWholeSpacePath);
    await withFixture(checkWholeNoChanges);
    await withFixture(checkWholeInvalidMulti);
  });

  it('test_whole_file_types', async () => {
    expect.hasAssertions();
    await withFixture(checkWholeFileTypes);
  });

  it('test_whole_dry_run', async () => {
    expect.hasAssertions();
    await withFixture(checkWholeDryRun);
  });

  it('test_paths_mode', async () => {
    expect.hasAssertions();
    await withFixture(checkPathsMode);
  });
});
