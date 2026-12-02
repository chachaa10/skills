import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  expectExitStatus,
  expectStagedEmpty,
  expectStderrHas,
  expectStdoutHas,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type Fixture = Parameters<Parameters<typeof withFixture>[0]>[0];
type CliResult = Awaited<ReturnType<typeof runCli>>;

function run(fixture: Fixture, args: readonly string[]): Promise<CliResult> {
  return runCli(args, { cwd: fixture.root });
}

async function seedCliFixture(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await fixture.write('f.txt', 'a\nB\nc\n');
}

async function checkHelpAndUnknownOption(fixture: Fixture): Promise<void> {
  const help = await run(fixture, ['--help']);
  expectExitStatus(help, 0, 'cli: help rc');
  expectStdoutHas(help, 'Usage:', 'cli: help output');

  const noArgs = await run(fixture, []);
  expectExitStatus(noArgs, 1, 'cli: no args rc');
  expectStderrHas(noArgs, 'missing path', 'cli: no args message');

  const unknownOption = await run(fixture, ['--nope', 'f.txt']);
  expectExitStatus(unknownOption, 1, 'cli: unknown option rc');
  expectStderrHas(unknownOption, 'unknown option', 'cli: unknown option message');
}

async function checkInvalidCombinations(fixture: Fixture): Promise<void> {
  const listWithHunks = await run(fixture, ['--list', 'f.txt', '1']);
  expectExitStatus(listWithHunks, 1, 'cli: list with hunks rc');
  expectStderrHas(listWithHunks, 'cannot combine', 'cli: list with hunks message');

  const allWithHunks = await run(fixture, ['--all', 'f.txt', '1']);
  expectExitStatus(allWithHunks, 1, 'cli: all with hunks rc');
  expectStderrHas(allWithHunks, 'cannot combine', 'cli: all with hunks message');

  const listPlusAll = await run(fixture, ['--list', '--all', 'f.txt']);
  expectExitStatus(listPlusAll, 0, 'cli: list plus all rc');
  expectStdoutHas(listPlusAll, 'hunks:', 'cli: list plus all output');
}

async function checkDryRun(fixture: Fixture): Promise<void> {
  const dryRun = await run(fixture, ['--dry-run', 'f.txt', '1']);
  expectExitStatus(dryRun, 0, 'cli: dry-run rc');
  expectStdoutHas(dryRun, 'diff --git', 'cli: dry-run patch');
  await expectStagedEmpty(fixture, 'cli: dry-run does not stage');

  const dryRunInvalid = await run(fixture, ['--dry-run', 'f.txt', '99']);
  expectExitStatus(dryRunInvalid, 1, 'cli: dry-run invalid hunk rc');

  const dryRunAll = await run(fixture, ['-n', '--all', 'f.txt']);
  expectExitStatus(dryRunAll, 0, 'cli: dry-run all rc');
  await expectStagedEmpty(fixture, 'cli: dry-run all does not stage');
}

async function checkStagedAndReviewPaths(fixture: Fixture): Promise<void> {
  const listMissingFile = await run(fixture, ['--list']);
  expectExitStatus(listMissingFile, 1, 'cli: list missing file rc');

  const stagedWithoutReview = await run(fixture, ['--staged']);
  expectExitStatus(stagedWithoutReview, 1, 'cli: staged without review rc');
  expectStderrHas(stagedWithoutReview, 'requires --review', 'cli: staged without review message');

  const reviewWithPath = await run(fixture, ['--review', 'f.txt']);
  expectExitStatus(reviewWithPath, 1, 'cli: review with path rc');
  expectStderrHas(reviewWithPath, 'takes no paths', 'cli: review with path message');
}

async function checkReview(fixture: Fixture): Promise<void> {
  const reviewWithDryRun = await run(fixture, ['--review', '--dry-run']);
  expectExitStatus(reviewWithDryRun, 1, 'cli: review with dry-run rc');
  expectStderrHas(reviewWithDryRun, 'cannot combine', 'cli: review with dry-run message');

  const review = await run(fixture, ['--review']);
  expectExitStatus(review, 0, 'cli: review rc');
  await expectStagedEmpty(fixture, 'cli: review leaves index unchanged');
}

async function checkTempCleanup(fixture: Fixture): Promise<void> {
  const clean = await mkdtemp(join(tmpdir(), 'git-add-hunks-clean-'));
  try {
    const failure = await runCli(['f.txt', '99'], { cwd: fixture.root, env: { TMPDIR: clean } });
    expectExitStatus(failure, 1, 'cleanup: failure rc');
    await expect(
      readdir(clean),
      'cleanup: temp directory empty after failure',
    ).resolves.toStrictEqual([]);
  } finally {
    await rm(clean, { recursive: true, force: true });
  }
}

async function checkCli(fixture: Fixture): Promise<void> {
  await seedCliFixture(fixture);
  await checkHelpAndUnknownOption(fixture);
  await checkInvalidCombinations(fixture);
  await checkDryRun(fixture);
  await checkStagedAndReviewPaths(fixture);
  await checkReview(fixture);
  await checkTempCleanup(fixture);
}

describe('cli', () => {
  it('test_cli', async () => {
    expect.hasAssertions();
    await withFixture(checkCli);
  });
});
