import { chmod, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  expectExitStatus,
  expectMode,
  expectStagedDiff,
  expectStagedEmpty,
  expectStderrHas,
  expectStderrLacks,
  expectStdoutHas,
  expectStdoutLacks,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type Fixture = Parameters<Parameters<typeof withFixture>[0]>[0];

const OPAQUE_AUTH = '7f3a9c2e5b1d4f6082ad6e7c3b9f1428';
const OPAQUE_BEARER = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
const OPAQUE_PEM = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ';

function run(fixture: Fixture, args: readonly string[]): ReturnType<typeof runCli> {
  return runCli(args, { cwd: fixture.root });
}

async function checkModeOnly(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await chmod(resolve(fixture.root, 'f.txt'), 0o755);

  const modeOnly = await run(fixture, ['--list', 'f.txt']);
  expectExitStatus(modeOnly, 1, 'mode only: rc');
  expectStderrHas(modeOnly, 'no textual hunks', 'mode only: message');
  await expectStagedEmpty(fixture, 'mode only: index unchanged');
}

async function seedModeAndContent(fixture: Fixture): Promise<void> {
  await fixture.write('f.txt', 'a\nb\nc\n');
  await fixture.commit();
  await chmod(resolve(fixture.root, 'f.txt'), 0o755);
  await fixture.write('f.txt', 'a\nB\nc\n');
}

async function checkModeAndContent(fixture: Fixture): Promise<void> {
  await seedModeAndContent(fixture);

  const listing = await run(fixture, ['--list', 'f.txt']);
  expectExitStatus(listing, 0, 'mode+content: list rc');
  expectStderrHas(listing, 'mode change', 'mode+content: warns');

  const staged = await run(fixture, ['f.txt', '1']);
  expectExitStatus(staged, 0, 'mode+content: stage rc');
  await expectStagedDiff(fixture, '+B', 'mode+content: content staged');
  await expectMode(fixture, 'f.txt', '100644', 'mode+content: index mode unchanged');
  const worktreeFile = await stat(resolve(fixture.root, 'f.txt'));
  expect(worktreeFile.mode & 0o111, 'mode+content: worktree mode unchanged').not.toBe(0);
}

async function checkExecutableContent(fixture: Fixture): Promise<void> {
  await fixture.write('run.sh', '#!/bin/sh\necho one\n');
  await chmod(resolve(fixture.root, 'run.sh'), 0o755);
  await fixture.commit();
  await fixture.write('run.sh', '#!/bin/sh\necho two\n');

  const staged = await run(fixture, ['run.sh', '1']);
  expectExitStatus(staged, 0, 'executable content: rc');
  await expectStagedDiff(fixture, '+echo two', 'executable content: staged');
  await expectMode(fixture, 'run.sh', '100755', 'executable content: mode preserved');
}

async function checkTrackedBinary(fixture: Fixture): Promise<void> {
  await fixture.write('b.bin', new Uint8Array([0, 1, 2]));
  await fixture.commit();
  await fixture.write('b.bin', new Uint8Array([0, 1, 3]));

  const tracked = await run(fixture, ['--list', 'b.bin']);
  expectExitStatus(tracked, 1, 'binary tracked: rc');
  expectStderrHas(tracked, 'no textual hunks', 'binary tracked: message');
  await expectStagedEmpty(fixture, 'binary tracked: index unchanged');
}

async function checkUntrackedBinary(fixture: Fixture): Promise<void> {
  await fixture.write('new.bin', new Uint8Array([0, 1, 2]));

  const untracked = await run(fixture, ['--list', 'new.bin']);
  expectExitStatus(untracked, 1, 'binary untracked: rc');
  expectStderrHas(untracked, 'no textual hunks', 'binary untracked: message');
}

async function checkNoEol(fixture: Fixture): Promise<void> {
  await fixture.write('noeol.txt', 'a\nb\nc');
  await fixture.commit();
  await fixture.write('noeol.txt', 'a\nB\nc');

  const result = await run(fixture, ['noeol.txt', '1']);
  expectExitStatus(result, 0, 'content: no EOF newline rc');
  await expectStagedDiff(fixture, '+B', 'content: no EOF newline staged');
}

async function checkCrlf(fixture: Fixture): Promise<void> {
  await fixture.write('crlf.txt', 'a\r\nb\r\nc\r\n');
  await fixture.commit();
  await fixture.write('crlf.txt', 'a\r\nB\r\nc\r\n');

  const result = await run(fixture, ['crlf.txt', '1']);
  expectExitStatus(result, 0, 'content: CRLF rc');
  await expectStagedDiff(fixture, '+B', 'content: CRLF staged');
}

async function checkWhitespaceOnly(fixture: Fixture): Promise<void> {
  await fixture.write('ws.txt', 'a\n   \nc\n');
  await fixture.commit();
  await fixture.write('ws.txt', 'a\n\nc\n');

  const result = await run(fixture, ['ws.txt', '1']);
  expectExitStatus(result, 0, 'content: whitespace-only rc');
}

async function checkBom(fixture: Fixture): Promise<void> {
  await fixture.write('bom.txt', '\uFEFFa\nb\n');
  await fixture.commit();
  await fixture.write('bom.txt', '\uFEFFa\nB\n');

  const result = await run(fixture, ['bom.txt', '1']);
  expectExitStatus(result, 0, 'content: BOM rc');
  await expectStagedDiff(fixture, '+B', 'content: BOM staged');
}

async function checkLongLine(fixture: Fixture): Promise<void> {
  const longLine = 'a'.repeat(100_000);
  await fixture.write('long.txt', `${longLine}\n`);
  await fixture.commit();
  await fixture.write('long.txt', `${longLine}b\n`);

  const result = await run(fixture, ['long.txt', '1']);
  expectExitStatus(result, 0, 'content: long line rc');
  const indexContent = await fixture.git(['show', ':long.txt']);
  expect(indexContent.stdout.slice(-2), 'content: long line staged').toBe('b\n');
}

async function checkNewFileNoEol(fixture: Fixture): Promise<void> {
  await fixture.write('new.txt', 'a\nb');

  const result = await run(fixture, ['new.txt', '1']);
  expectExitStatus(result, 0, 'content: new file no EOF rc');
  const indexContent = await fixture.git(['show', ':new.txt']);
  expect(indexContent.stdout, 'content: new file no EOF staged').toBe('a\nb');
}

async function seedReviewFixture(fixture: Fixture): Promise<void> {
  await fixture.write('app.conf', 'visible context\n');
  await fixture.commit();
  await fixture.write(
    'app.conf',
    `visible context\nSERVICE_AUTH = ${OPAQUE_AUTH}\nAuthorization: Bearer ${OPAQUE_BEARER}\n${OPAQUE_PEM}\n`,
  );
}

async function checkReviewUnknown(fixture: Fixture): Promise<void> {
  await seedReviewFixture(fixture);

  const reviewed = await run(fixture, ['--review']);
  expectExitStatus(reviewed, 0, 'review unknown: rc');
  expectStdoutLacks(reviewed, OPAQUE_AUTH, 'review unknown: assignment value absent');
  expectStdoutLacks(reviewed, OPAQUE_BEARER, 'review unknown: bearer value absent');
  expectStdoutLacks(reviewed, OPAQUE_PEM, 'review unknown: bare token absent');
  expectStdoutHas(reviewed, '[REDACTED]', 'review unknown: suspicious lines redacted');
  expectStdoutHas(reviewed, 'visible context', 'review unknown: benign line kept');
  expectStderrHas(reviewed, 'possible secret', 'review unknown: warns without values');
  expectStderrLacks(reviewed, OPAQUE_AUTH, 'review unknown: warning has no value');
}

async function checkStagedReviewUnknown(fixture: Fixture): Promise<void> {
  await fixture.write('staged.conf', `visible context\nSERVICE_AUTH = ${OPAQUE_AUTH}\n`);
  await fixture.git(['add', '--', 'staged.conf']);

  const stagedReview = await run(fixture, ['--review', '--staged']);
  expectExitStatus(stagedReview, 0, 'review staged unknown: rc');
  expectStdoutLacks(stagedReview, OPAQUE_AUTH, 'review staged unknown: value absent');
  expectStdoutHas(stagedReview, '[REDACTED]', 'review staged unknown: line redacted');
  expectStdoutHas(stagedReview, 'visible context', 'review staged unknown: benign line kept');
  expectStderrHas(stagedReview, 'possible secret', 'review staged unknown: warns without values');
  expectStderrLacks(stagedReview, OPAQUE_AUTH, 'review staged unknown: warning has no value');
  await expectStagedDiff(
    fixture,
    `+SERVICE_AUTH = ${OPAQUE_AUTH}`,
    'review staged unknown: index untouched',
  );
}

async function checkReviewUnknownFormats(fixture: Fixture): Promise<void> {
  await checkReviewUnknown(fixture);
  await checkStagedReviewUnknown(fixture);
}

describe('review', () => {
  it('test_modes', async () => {
    expect.hasAssertions();
    await withFixture(checkModeOnly);
    await withFixture(checkModeAndContent);
    await withFixture(checkExecutableContent);
  });

  it('test_binary', async () => {
    expect.hasAssertions();
    await withFixture(checkTrackedBinary);
    await withFixture(checkUntrackedBinary);
  });

  it('test_content_types', async () => {
    expect.hasAssertions();
    await withFixture(checkNoEol);
    await withFixture(checkCrlf);
    await withFixture(checkWhitespaceOnly);
    await withFixture(checkBom);
    await withFixture(checkLongLine);
    await withFixture(checkNewFileNoEol);
  });

  it('test_review_unknown_formats', async () => {
    expect.hasAssertions();
    await withFixture(checkReviewUnknownFormats);
  });
});
