import { chmod, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  expectExitStatus,
  expectGitStatusHas,
  expectMode,
  expectNoStagedDiff,
  expectStagedDiff,
  expectStagedEmpty,
  expectStderrHas,
  expectStderrLacks,
  expectStdoutHas,
  expectStdoutLacks,
  expectUnstagedDiff,
  expectUnstagedEmpty,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type CliResult = Awaited<ReturnType<typeof runCli>>;

function numberedLines(count: number, overrides: Readonly<Record<number, string>> = {}): string {
  const lines: string[] = [];
  for (let line = 1; line <= count; line += 1) {
    lines.push(overrides[line] ?? `line ${line}`);
  }
  return `${lines.join('\n')}\n`;
}

function run(cwd: string, args: readonly string[]): Promise<CliResult> {
  return runCli(args, { cwd });
}

describe('core', () => {
  it('test_core_tracked', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', numberedLines(30));
      await fixture.commit();
      await fixture.write('f.txt', numberedLines(30, { 2: 'line 2 fixed', 25: 'line 25 feature' }));

      const list = await run(fixture.root, ['--list', 'f.txt']);
      expect(list.status, 'tracked: list rc').toBe(0);
      expectStdoutHas(list, 'hunks: 2', 'tracked: list count');
      expectStderrLacks(list, 'warning', 'tracked: list has no warning');

      const first = await run(fixture.root, ['f.txt', '1']);
      expectExitStatus(first, 0, 'tracked: stage hunk 1 rc');
      await expectStagedDiff(fixture, '+line 2 fixed', 'tracked: hunk 1 staged');
      await expectNoStagedDiff(fixture, '+line 25 feature', 'tracked: hunk 2 not staged');
      await expectUnstagedDiff(fixture, '+line 25 feature', 'tracked: hunk 2 remains');

      const relist = await run(fixture.root, ['--list', 'f.txt']);
      expectStdoutHas(relist, 'hunks: 1', 'tracked: re-list after staging');

      const remaining = await run(fixture.root, ['f.txt', '1']);
      expectExitStatus(remaining, 0, 'tracked: stage remaining rc');
      await expectStagedDiff(fixture, '+line 25 feature', 'tracked: remaining staged');
      await expectUnstagedEmpty(fixture, 'tracked: no unstaged changes left');
    });
  });

  it('test_core_close_changes', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\nc\nd\ne\nf\ng\nh\n');
      await fixture.commit();
      await fixture.write('f.txt', 'a\nB\nc\nd\ne\nF\ng\nh\n');

      const list = await run(fixture.root, ['--list', 'f.txt']);
      expectStdoutHas(list, 'hunks: 2', 'close changes: default context splits hunks');

      const staged = await run(fixture.root, ['f.txt', '2']);
      expect(staged.status, 'close changes: stage second hunk').toBe(0);
      await expectStagedDiff(fixture, '+F', 'close changes: second hunk staged');
      await expectNoStagedDiff(fixture, '+B', 'close changes: first hunk not staged');
    });
  });

  it('test_core_selectors', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', numberedLines(30));
      await fixture.commit();
      await fixture.write(
        'f.txt',
        numberedLines(30, { 2: 'line 2 a', 15: 'line 15 b', 28: 'line 28 c' }),
      );

      const range = await run(fixture.root, ['f.txt', '1-2']);
      expect(range.status, 'selectors: range rc').toBe(0);
      await expectStagedDiff(fixture, '+line 2 a', 'selectors: range includes first');
      await expectStagedDiff(fixture, '+line 15 b', 'selectors: range includes second');
      await expectNoStagedDiff(fixture, '+line 28 c', 'selectors: range excludes third');
      await fixture.git(['reset', '-q']);

      const nonContiguous = await run(fixture.root, ['f.txt', '1', '3']);
      expectExitStatus(nonContiguous, 0, 'selectors: non-contiguous rc');
      await expectStagedDiff(fixture, '+line 2 a', 'selectors: non-contiguous first');
      await expectStagedDiff(fixture, '+line 28 c', 'selectors: non-contiguous third');
      await expectNoStagedDiff(fixture, '+line 15 b', 'selectors: non-contiguous skips middle');
      await fixture.git(['reset', '-q']);

      const reversed = await run(fixture.root, ['f.txt', '3', '1']);
      expectExitStatus(reversed, 0, 'selectors: reversed order rc');
      await expectStagedDiff(fixture, '+line 2 a', 'selectors: reversed first');
      await expectStagedDiff(fixture, '+line 28 c', 'selectors: reversed third');
      await fixture.git(['reset', '-q']);

      const duplicate = await run(fixture.root, ['f.txt', '1', '1']);
      expectExitStatus(duplicate, 0, 'selectors: duplicate rc');
      expectStdoutHas(duplicate, 'staged 1 hunk', 'selectors: duplicate deduped');
      await fixture.git(['reset', '-q']);

      const all = await run(fixture.root, ['--all', 'f.txt']);
      expectExitStatus(all, 0, 'selectors: all rc');
      await expectStagedDiff(fixture, '+line 2 a', 'selectors: all first');
      await expectStagedDiff(fixture, '+line 15 b', 'selectors: all second');
      await expectStagedDiff(fixture, '+line 28 c', 'selectors: all third');
    });
  });

  it('test_core_invalid_selectors', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', numberedLines(10));
      await fixture.commit();
      await fixture.write('f.txt', numberedLines(10, { 2: 'line 2 fixed' }));

      const zero = await run(fixture.root, ['f.txt', '0']);
      expect(zero.status, 'invalid: zero rc').toBe(1);
      expectStderrHas(zero, 'out of range', 'invalid: zero message');

      const outOfRange = await run(fixture.root, ['f.txt', '2']);
      expectExitStatus(outOfRange, 1, 'invalid: out of range rc');

      const reversedRange = await run(fixture.root, ['f.txt', '5-2']);
      expectExitStatus(reversedRange, 1, 'invalid: reversed range rc');
      expectStderrHas(reversedRange, 'invalid hunk range', 'invalid: reversed range message');

      const rangePastEnd = await run(fixture.root, ['f.txt', '1-5']);
      expectExitStatus(rangePastEnd, 1, 'invalid: range past end rc');

      const nonNumeric = await run(fixture.root, ['--hunks', 'f.txt', 'x']);
      expectExitStatus(nonNumeric, 1, 'invalid: non-numeric rc');
      expectStderrHas(nonNumeric, 'invalid hunk selector', 'invalid: non-numeric message');

      const empty = await run(fixture.root, ['--hunks', 'f.txt', '']);
      expectExitStatus(empty, 1, 'invalid: empty selector rc');
    });
  });

  it('test_context', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', numberedLines(20));
      await fixture.commit();
      await fixture.write('f.txt', numberedLines(20, { 5: 'line 5 fixed' }));

      const listOne = await run(fixture.root, ['--list', '-c', '1', 'f.txt']);
      expect(listOne.status, 'context: list -c 1 rc').toBe(0);
      expectStdoutHas(listOne, 'line 4', 'context: -c 1 includes context');

      const listTwo = await run(fixture.root, ['--list', '--context=2', 'f.txt']);
      expectExitStatus(listTwo, 0, 'context: --context=2 rc');

      const applied = await run(fixture.root, ['-c', '2', 'f.txt', '1']);
      expectExitStatus(applied, 0, 'context: apply with context 2');
      await expectStagedDiff(fixture, '+line 5 fixed', 'context: applied change staged');
      await fixture.git(['reset', '-q']);

      const leadingZero = await run(fixture.root, ['--list', '-c', '08', 'f.txt']);
      expectExitStatus(leadingZero, 0, 'context: leading-zero value rc');
      expectStderrLacks(leadingZero, 'value too great', 'context: leading zero is decimal');

      const zero = await run(fixture.root, ['--list', '-c', '0', 'f.txt']);
      expectExitStatus(zero, 0, 'context: zero rc');

      const nonNumeric = await run(fixture.root, ['--list', '-c', 'x', 'f.txt']);
      expectExitStatus(nonNumeric, 1, 'context: non-numeric rc');
      expectStderrHas(nonNumeric, 'context', 'context: non-numeric message');

      const missingValue = await run(fixture.root, ['--list', '-c']);
      expectExitStatus(missingValue, 1, 'context: missing value rc');
      expectStderrHas(missingValue, 'requires a value', 'context: missing value message');

      const negative = await run(fixture.root, ['--list', '-c', '-1', 'f.txt']);
      expectExitStatus(negative, 1, 'context: negative rc');
    });
  });

  it('test_many_hunks', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', numberedLines(300));
      await fixture.commit();
      const overrides: Record<number, string> = {};
      for (let line = 2; line <= 300; line += 3) {
        overrides[line] = `line ${line} changed`;
      }
      await fixture.write('f.txt', numberedLines(300, overrides));

      const list = await run(fixture.root, ['--list', 'f.txt']);
      expect(list.status, 'many hunks: list rc').toBe(0);
      expectStdoutHas(list, 'hunks: 100', 'many hunks: count');

      const selected = await run(fixture.root, ['f.txt', '1', '50', '100']);
      expectExitStatus(selected, 0, 'many hunks: select rc');
      await expectStagedDiff(fixture, '+line 2 changed', 'many hunks: first staged');
      await expectStagedDiff(fixture, '+line 149 changed', 'many hunks: middle staged');
      await expectStagedDiff(fixture, '+line 299 changed', 'many hunks: last staged');
      await expectNoStagedDiff(fixture, '+line 5 changed', 'many hunks: unselected not staged');
    });
  });

  it('test_untracked', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('new.txt', numberedLines(10));

      const list = await run(fixture.root, ['--list', 'new.txt']);
      expectExitStatus(list, 0, 'untracked: list rc');
      expectStderrHas(list, 'untracked file', 'untracked: list warns');
      expectStdoutHas(list, 'hunks: 1', 'untracked: one hunk');

      const staged = await run(fixture.root, ['new.txt', '1']);
      expectExitStatus(staged, 0, 'untracked: stage rc');
      await expectStagedDiff(fixture, '+line 1', 'untracked: content staged');
      await expectGitStatusHas(fixture, 'A  new.txt', 'untracked: file added');
      const worktreeFile = await stat(resolve(fixture.root, 'new.txt'));
      expect(worktreeFile.isFile(), 'untracked: worktree intact').toBe(true);
    });

    await withFixture(async (emptyFixture) => {
      await emptyFixture.write('empty.txt', '');
      const list = await run(emptyFixture.root, ['--list', 'empty.txt']);
      expectExitStatus(list, 1, 'untracked empty: rc');
      expectStderrHas(list, 'no textual hunks', 'untracked empty: message');
    });

    await withFixture(async (executableFixture) => {
      await executableFixture.write('run.sh', '#!/bin/sh\necho hi\n');
      await chmod(resolve(executableFixture.root, 'run.sh'), 0o755);
      const staged = await run(executableFixture.root, ['run.sh', '1']);
      expectExitStatus(staged, 0, 'untracked executable: rc');
      await expectMode(
        executableFixture,
        'run.sh',
        '100755',
        'untracked executable: mode preserved',
      );
    });

    await withFixture(async (intentFixture) => {
      await intentFixture.write('intent.txt', numberedLines(5));
      await intentFixture.git(['add', '-N', 'intent.txt']);
      const list = await run(intentFixture.root, ['--list', 'intent.txt']);
      expectExitStatus(list, 0, 'intent-to-add: list rc');
      expectStderrLacks(list, 'untracked file', 'intent-to-add: no untracked warning');

      const staged = await run(intentFixture.root, ['intent.txt', '1']);
      expectExitStatus(staged, 0, 'intent-to-add: stage rc');
      await expectStagedDiff(intentFixture, '+line 1', 'intent-to-add: content staged');
    });

    await withFixture(async (subdirFixture) => {
      await subdirFixture.write('src/new.txt', numberedLines(5));
      const staged = await run(subdirFixture.root, ['src/new.txt', '1']);
      expectExitStatus(staged, 0, 'untracked subdir: rc');
      await expectGitStatusHas(subdirFixture, 'A  src/new.txt', 'untracked subdir: added');
    });
  });

  it('test_index_state', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\nc\nd\ne\nf\n');
      await fixture.commit();
      await fixture.write('f.txt', 'a\nB\nc\nd\ne\nf\n');
      await fixture.git(['add', 'f.txt']);
      await fixture.write('f.txt', 'a\nB\nc\nd\nE\nf\n');

      const list = await run(fixture.root, ['--list', 'f.txt']);
      expect(list.status, 'partial: list rc').toBe(0);
      expectStdoutHas(list, 'hunks: 1', 'partial: only unstaged hunk listed');
      expectStdoutLacks(list, 'B', 'partial: staged hunk not listed');

      const staged = await run(fixture.root, ['f.txt', '1']);
      expectExitStatus(staged, 0, 'partial: stage rc');
      await expectStagedDiff(fixture, '+B', 'partial: earlier staged change retained');
      await expectStagedDiff(fixture, '+E', 'partial: new change staged');
      await expectUnstagedEmpty(fixture, 'partial: nothing unstaged');
    });

    await withFixture(async (noChangesFixture) => {
      await noChangesFixture.write('f.txt', 'a\nb\n');
      await noChangesFixture.commit();
      const list = await run(noChangesFixture.root, ['--list', 'f.txt']);
      expectExitStatus(list, 1, 'no changes: rc');
      expectStderrHas(list, 'no unstaged changes', 'no changes: message');

      await noChangesFixture.write('f.txt', 'a\nB\n');
      await noChangesFixture.git(['add', 'f.txt']);
      const onlyStaged = await run(noChangesFixture.root, ['--list', 'f.txt']);
      expectExitStatus(onlyStaged, 1, 'only staged: rc');
      expectStderrHas(onlyStaged, 'no unstaged changes', 'only staged: message');
    });
  });

  it('test_unborn_branch', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', numberedLines(5));
      const staged = await run(fixture.root, ['f.txt', '1']);
      expect(staged.status, 'unborn: stage rc').toBe(0);
      await expectStagedDiff(fixture, '+line 1', 'unborn: content staged');
      await expectGitStatusHas(fixture, 'A  f.txt', 'unborn: file added');
    });

    await withFixture(async (intentFixture) => {
      await intentFixture.write('f.txt', numberedLines(5));
      await intentFixture.git(['add', '-N', 'f.txt']);
      const staged = await run(intentFixture.root, ['f.txt', '1']);
      expectExitStatus(staged, 0, 'unborn intent: stage rc');
      await expectStagedDiff(intentFixture, '+line 1', 'unborn intent: content staged');
    });
  });

  it('test_repo_state', async () => {
    await withFixture(async (outsideFixture) => {
      await rm(resolve(outsideFixture.root, '.git'), { recursive: true, force: true });
      await outsideFixture.write('f.txt', 'a\n');
      const list = await run(outsideFixture.root, ['--list', 'f.txt']);
      expectExitStatus(list, 1, 'not a repo: rc');
      expectStderrHas(list, 'not a git repository', 'not a repo: message');
    });

    await withFixture(async (bareFixture) => {
      await bareFixture.git(['init', '-q', '--bare', 'bare.git']);
      const list = await run(resolve(bareFixture.root, 'bare.git'), ['--list', 'f.txt']);
      expectExitStatus(list, 1, 'bare repo: rc');
    });

    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'base\n');
      await fixture.commit();
      const baseBranch = (await fixture.git(['branch', '--show-current'])).stdout.trim();
      await fixture.git(['checkout', '-q', '-b', 'other']);
      await fixture.write('f.txt', 'other\n');
      await fixture.commit('other');
      await fixture.git(['checkout', '-q', baseBranch]);
      await fixture.write('f.txt', 'main\n');
      await fixture.commit('main');
      await fixture.git(['merge', 'other']);

      const list = await run(fixture.root, ['--list', 'f.txt']);
      expectExitStatus(list, 1, 'conflict: rc');
      expectStderrHas(list, 'unresolved conflicts', 'conflict: message');
      const unmerged = await fixture.git(['ls-files', '-u', '--', 'f.txt']);
      expect(unmerged.stdout, 'conflict: unmerged entry remains').not.toBe('');
    });

    await withFixture(async (detachedFixture) => {
      await detachedFixture.write('f.txt', 'a\nb\n');
      await detachedFixture.commit();
      await detachedFixture.write('f.txt', 'a\nB\n');
      await detachedFixture.git(['checkout', '-q', '--detach', 'HEAD']);
      const staged = await run(detachedFixture.root, ['f.txt', '1']);
      expectExitStatus(staged, 0, 'detached HEAD: stage rc');
      await expectStagedDiff(detachedFixture, '+B', 'detached HEAD: staged');
    });

    await withFixture(async (lockedFixture) => {
      await lockedFixture.write('f.txt', 'a\nb\n');
      await lockedFixture.commit();
      await lockedFixture.write('f.txt', 'a\nB\n');
      await lockedFixture.write('.git/index.lock', '');
      const staged = await run(lockedFixture.root, ['f.txt', '1']);
      expectExitStatus(staged, 1, 'index lock: rc');
      await expectStagedEmpty(lockedFixture, 'index lock: index unchanged');
      await rm(resolve(lockedFixture.root, '.git/index.lock'), { force: true });
    });

    await withFixture(async (readOnlyFixture) => {
      await readOnlyFixture.write('f.txt', 'a\nb\n');
      await readOnlyFixture.commit();
      await readOnlyFixture.write('f.txt', 'a\nB\n');
      await chmod(resolve(readOnlyFixture.root, 'f.txt'), 0o444);
      const staged = await run(readOnlyFixture.root, ['f.txt', '1']);
      expectExitStatus(staged, 0, 'read-only worktree: stage rc');
      await chmod(resolve(readOnlyFixture.root, 'f.txt'), 0o644);
    });
  });
});
