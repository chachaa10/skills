import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  expectExitStatus,
  expectIndexDiff,
  expectIndexEmpty,
  expectNoIndexDiff,
  expectStderrHas,
  expectStderrLacks,
  expectStdoutHas,
  expectStdoutLacks,
  expectUnstagedDiff,
  expectUnstagedEmpty,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type Fixture = Parameters<Parameters<typeof withFixture>[0]>[0];
type CliResult = Awaited<ReturnType<typeof runCli>>;

function run(fixture: Fixture, args: readonly string[]): Promise<CliResult> {
  return runCli(args, { cwd: fixture.root });
}

async function seedLinesListing(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\nc\n');
}

async function checkLinesListingOutput(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--list', '--lines', 'f.txt']);
  expectExitStatus(result, 0, 'lines list: rc');
  expectStdoutHas(result, 'file: f.txt', 'lines list: path');
  expectStdoutHas(result, 'lines: 7', 'lines list: count');
  expectStdoutHas(result, '  1  diff --git a/f.txt b/f.txt', 'lines list: numbered preamble');
  expectStdoutHas(result, '  5  @@', 'lines list: numbered hunk header');
  expectStdoutHas(result, '  6  -b', 'lines list: numbered removal');
  expectStdoutHas(result, '  7  +B', 'lines list: numbered addition');
}

async function seedLinesStage(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\nd\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\nc\nD\n');
}

async function checkLineAdditionStage(fixture: Fixture): Promise<void> {
  const addition = await run(fixture, ['--lines', 'f.txt', '7']);
  expectExitStatus(addition, 0, 'lines stage: addition rc');
  await expectIndexDiff(fixture, '+B', 'lines stage: addition staged');
  await expectNoIndexDiff(fixture, '-b', 'lines stage: paired removal not staged');
  await expectNoIndexDiff(fixture, '+D', 'lines stage: other hunk not staged');
  await expectUnstagedDiff(fixture, '+D', 'lines stage: other hunk still unstaged');
}

async function checkLineRemovalStage(fixture: Fixture): Promise<void> {
  await fixture.git(['reset', '-q']);
  const removal = await run(fixture, ['--lines', 'f.txt', '9']);
  expectExitStatus(removal, 0, 'lines stage: removal rc');
  await expectIndexDiff(fixture, '-d', 'lines stage: removal staged');
  await expectNoIndexDiff(fixture, '+D', 'lines stage: paired addition not staged');
  expectStdoutHas(removal, 'staged 1 line range(s) from f.txt', 'lines stage: report');
}

async function seedLinesSecretGate(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nAPI_KEY=fixtureOnlyValue123\nc\n');
}

async function checkHeuristicSecretGate(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--lines', 'f.txt', '7']);
  expectExitStatus(result, 1, 'lines secret: heuristic gate rc');
  expectStderrHas(result, 'no part staged', 'lines secret: heuristic warning');
  expectStderrLacks(result, 'fixtureOnlyValue123', 'lines secret: heuristic value withheld');
  expectStdoutLacks(result, 'fixtureOnlyValue123', 'lines secret: heuristic value not printed');
  await expectIndexEmpty(fixture, 'lines secret: heuristic leaves index empty');
}

async function checkSignatureSecretGate(fixture: Fixture): Promise<void> {
  await fixture.write('aws.txt', 'prefix AKIA1234567890ABCDEF suffix\n');
  const result = await run(fixture, ['--lines', 'aws.txt', '7']);
  expectExitStatus(result, 1, 'lines secret: signature gate rc');
  expectStderrHas(result, 'no part staged', 'lines secret: signature warning');
  expectStderrLacks(result, 'AKIA1234567890ABCDEF', 'lines secret: signature value withheld');
  await expectIndexEmpty(fixture, 'lines secret: signature leaves index empty');
}

async function checkNamedSecretGate(fixture: Fixture): Promise<void> {
  await fixture.write('.env', 'plain line\n');
  const listing = await run(fixture, ['--list', '--lines', '.env']);
  expectStdoutHas(listing, 'lines: withheld', 'lines secret: named file withheld from listing');
  expectStdoutLacks(listing, 'plain line', 'lines secret: named file content withheld');

  const named = await run(fixture, ['--lines', '.env', '7']);
  expectExitStatus(named, 1, 'lines secret: named file gate rc');
  expectStderrHas(named, 'no part staged', 'lines secret: named file warning');
  await expectIndexEmpty(fixture, 'lines secret: named file leaves index empty');
}

async function seedLinesCli(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\nc\n');
}

async function checkLinesDryRun(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--dry-run', '--lines', 'f.txt', '7']);
  expectExitStatus(result, 0, 'lines cli: dry-run rc');
  expectStdoutHas(result, 'diff --git', 'lines cli: dry-run patch');
  await expectIndexEmpty(fixture, 'lines cli: dry-run leaves index empty');
}

async function checkMissingAndInvalidSelectors(fixture: Fixture): Promise<void> {
  const missing = await run(fixture, ['--lines', 'f.txt']);
  expectExitStatus(missing, 1, 'lines cli: missing selectors rc');
  expectStderrHas(missing, 'no line ranges selected', 'lines cli: missing selectors message');

  const invalid = await run(fixture, ['--lines', 'f.txt', 'x']);
  expectExitStatus(invalid, 1, 'lines cli: invalid selector rc');
  expectStderrHas(invalid, 'invalid line selector', 'lines cli: invalid selector message');
}

async function checkOutOfRangeSelectors(fixture: Fixture): Promise<void> {
  const zero = await run(fixture, ['--lines', 'f.txt', '0']);
  expectExitStatus(zero, 1, 'lines cli: zero selector rc');
  expectStderrHas(zero, 'out of range', 'lines cli: zero selector message');

  const large = await run(fixture, ['--lines', 'f.txt', '99']);
  expectExitStatus(large, 1, 'lines cli: large selector rc');
  expectStderrHas(large, 'out of range', 'lines cli: large selector message');
}

async function checkReversedAndHeaderSelectors(fixture: Fixture): Promise<void> {
  const reversed = await run(fixture, ['--lines', 'f.txt', '3-2']);
  expectExitStatus(reversed, 1, 'lines cli: reversed range rc');
  expectStderrHas(reversed, 'out of range', 'lines cli: reversed range message');

  const preamble = await run(fixture, ['--lines', 'f.txt', '1']);
  expectExitStatus(preamble, 1, 'lines cli: preamble selector rc');
  await expectIndexEmpty(fixture, 'lines cli: preamble selector stages nothing');

  const headerOnly = await run(fixture, ['--lines', 'f.txt', '5']);
  expectExitStatus(headerOnly, 1, 'lines cli: header-only selector rc');
  expectStderrHas(headerOnly, 'no changed lines', 'lines cli: header-only selector message');
}

async function checkContextAndHunksConflicts(fixture: Fixture): Promise<void> {
  const context = await run(fixture, ['-c', '2', '--lines', 'f.txt', '7']);
  expectExitStatus(context, 1, 'lines cli: context rc');
  expectStderrHas(context, 'cannot combine --lines with --context', 'lines cli: context message');

  const hunks = await run(fixture, ['--lines', 'f.txt', '7', '--hunks']);
  expectExitStatus(hunks, 1, 'lines cli: hunks mode rc');
  expectStderrHas(hunks, 'cannot combine', 'lines cli: hunks mode message');
}

async function checkListAndAllConflicts(fixture: Fixture): Promise<void> {
  const listAll = await run(fixture, ['--list', '--lines', '--all', 'f.txt']);
  expectExitStatus(listAll, 1, 'lines cli: list with all rc');
  expectStderrHas(listAll, 'cannot combine', 'lines cli: list with all message');

  const all = await run(fixture, ['--lines', 'f.txt', '7', '--all']);
  expectExitStatus(all, 1, 'lines cli: all mode rc');
  expectStderrHas(all, 'cannot combine', 'lines cli: all mode message');
}

async function checkPathsAndReviewConflicts(fixture: Fixture): Promise<void> {
  const paths = await run(fixture, ['--lines', 'f.txt', '7', '--paths']);
  expectExitStatus(paths, 1, 'lines cli: paths mode rc');
  expectStderrHas(paths, 'cannot combine', 'lines cli: paths mode message');

  const review = await run(fixture, ['--review', '--lines']);
  expectExitStatus(review, 1, 'lines cli: review rc');
  expectStderrHas(review, 'cannot combine', 'lines cli: review message');
}

async function checkValidLineStage(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--lines', 'f.txt', '7']);
  expectExitStatus(result, 0, 'lines cli: valid rc');
  const worktree = await readFile(join(fixture.root, 'f.txt'), 'utf8');
  expect(worktree, 'lines cli: worktree untouched').toMatch(/^B$/m);
}

async function checkLinesTempCleanup(fixture: Fixture): Promise<void> {
  const clean = await mkdtemp(join(tmpdir(), 'lines-clean-'));
  try {
    const failure = await runCli(['--lines', 'f.txt', '99'], {
      cwd: fixture.root,
      env: { TMPDIR: clean },
    });
    expectExitStatus(failure, 1, 'lines cli: cleanup failure rc');
    await expect(readdir(clean), 'lines cli: cleanup leaves temp dir empty').resolves.toStrictEqual(
      [],
    );
  } finally {
    await rm(clean, { recursive: true, force: true });
  }
}

async function checkLinesCliSelectors(fixture: Fixture): Promise<void> {
  await checkLinesDryRun(fixture);
  await checkMissingAndInvalidSelectors(fixture);
  await checkOutOfRangeSelectors(fixture);
  await checkReversedAndHeaderSelectors(fixture);
}

async function checkLinesCliConflicts(fixture: Fixture): Promise<void> {
  await checkContextAndHunksConflicts(fixture);
  await checkListAndAllConflicts(fixture);
  await checkPathsAndReviewConflicts(fixture);
  await checkValidLineStage(fixture);
  await checkLinesTempCleanup(fixture);
}

async function seedUntrackedLines(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\nd\n');
  await fixture.commit();
  await fixture.write('new.txt', 'feature line\ntest line\n');
}

async function checkFirstUntrackedStage(fixture: Fixture): Promise<void> {
  const listing = await run(fixture, ['--list', '--lines', 'new.txt']);
  expectExitStatus(listing, 0, 'lines untracked: list rc');
  expectStdoutHas(listing, 'lines: 8', 'lines untracked: line count');

  const first = await run(fixture, ['--lines', 'new.txt', '7']);
  expectExitStatus(first, 0, 'lines untracked: first reason rc');
  await expectIndexDiff(fixture, '+feature line', 'lines untracked: first reason staged');
  await expectNoIndexDiff(fixture, '+test line', 'lines untracked: second reason not staged');
  await expectUnstagedDiff(fixture, '+test line', 'lines untracked: second reason left unstaged');
}

async function checkSecondUntrackedStage(fixture: Fixture): Promise<void> {
  const relist = await run(fixture, ['--list', '--lines', 'new.txt']);
  expectExitStatus(relist, 0, 'lines untracked: re-list rc');
  expectStdoutHas(relist, '  6  +test line', 'lines untracked: numbers reflect current diff');

  const second = await run(fixture, ['--lines', 'new.txt', '6']);
  expectExitStatus(second, 0, 'lines untracked: second reason rc');
  await expectIndexDiff(fixture, '+test line', 'lines untracked: second reason staged');
  await expectUnstagedEmpty(fixture, 'lines untracked: nothing left unstaged');
}

async function checkMultipleLineRanges(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nB\nc\nD\n');
  await fixture.git(['reset', '-q']);
  const result = await run(fixture, ['--lines', 'f.txt', '7', '10']);
  expectExitStatus(result, 0, 'lines ranges: multiple rc');
  await expectIndexDiff(fixture, '+B', 'lines ranges: first range staged');
  await expectIndexDiff(fixture, '+D', 'lines ranges: second range staged');
  expectStdoutHas(result, 'staged 2 line range(s) from f.txt', 'lines ranges: report');
}

async function seedLinesRedaction(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nAPI_KEY=fixtureOnlyValue123\nc\n');
  await fixture.write('token.txt', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789\n');
}

async function checkRedactedListing(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--list', '--lines', 'f.txt']);
  expectExitStatus(result, 0, 'lines redaction: list rc');
  expectStdoutHas(result, '  7  +[REDACTED]', 'lines redaction: numbered redacted line');
  expectStdoutLacks(result, 'fixtureOnlyValue123', 'lines redaction: value withheld');
}

async function checkWithheldSignedPath(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--list', '--lines', 'token.txt']);
  expectExitStatus(result, 0, 'lines redaction: signed file list rc');
  expectStdoutHas(
    result,
    'lines: withheld (secret-bearing path)',
    'lines redaction: signed file withheld',
  );
  expectStdoutLacks(
    result,
    'abcdefghijklmnopqrstuvwxyz0123456789',
    'lines redaction: signed value withheld',
  );
}

async function seedLinesFileTypes(fixture: Fixture): Promise<void> {
  await fixture.write('target', 'target\n');
  await symlink('target', join(fixture.root, 'link'));
  await fixture.commit();
  await rm(join(fixture.root, 'link'));
  await symlink('target2', join(fixture.root, 'link'));
}

async function checkSymlinkListing(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--list', '--lines', 'link']);
  expectExitStatus(result, 1, 'lines types: symlink list rc');
  expectStderrHas(result, 'stage it whole', 'lines types: symlink list message');
}

async function checkSymlinkStaging(fixture: Fixture): Promise<void> {
  const result = await run(fixture, ['--lines', 'link', '6']);
  expectExitStatus(result, 1, 'lines types: symlink stage rc');
  expectStderrHas(result, 'stage it whole', 'lines types: symlink stage message');
  await expectIndexEmpty(fixture, 'lines types: symlink leaves index empty');
}

async function checkBinaryStaging(fixture: Fixture): Promise<void> {
  await fixture.write('blob.bin', new Uint8Array([0, 1, 98, 105, 110, 97, 114, 121, 0]));
  const result = await run(fixture, ['--lines', 'blob.bin', '6']);
  expectExitStatus(result, 1, 'lines types: binary rc');
  expectStderrHas(result, 'binary file', 'lines types: binary warning');
  await expectIndexEmpty(fixture, 'lines types: binary leaves index empty');
}

describe('lines mode', () => {
  it('lists numbered lines', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedLinesListing(fixture);
      await checkLinesListingOutput(fixture);
    });
  });

  it('stages selected additions and removals', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedLinesStage(fixture);
      await checkLineAdditionStage(fixture);
      await checkLineRemovalStage(fixture);
    });
  });

  it('gates secret content and secret-bearing paths', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedLinesSecretGate(fixture);
      await checkHeuristicSecretGate(fixture);
      await checkSignatureSecretGate(fixture);
      await checkNamedSecretGate(fixture);
    });
  });

  it('parses flags and selectors', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedLinesCli(fixture);
      await checkLinesCliSelectors(fixture);
      await checkLinesCliConflicts(fixture);
    });
  });

  it('numbers current diff lines for untracked files and multiple ranges', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedUntrackedLines(fixture);
      await checkFirstUntrackedStage(fixture);
      await checkSecondUntrackedStage(fixture);
      await checkMultipleLineRanges(fixture);
    });
  });

  it('redacts detected secrets and withholds secret-bearing paths', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedLinesRedaction(fixture);
      await checkRedactedListing(fixture);
      await checkWithheldSignedPath(fixture);
    });
  });

  it('refuses symlinks and binary files in line mode', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await seedLinesFileTypes(fixture);
      await checkSymlinkListing(fixture);
      await checkSymlinkStaging(fixture);
      await checkBinaryStaging(fixture);
    });
  });
});
