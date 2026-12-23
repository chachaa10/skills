import { describe, expect, it } from 'vitest';

import { expectExitStatus, expectStderrHas, expectStdoutHas } from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type Fixture = Parameters<Parameters<typeof withFixture>[0]>[0];

function run(fixture: Fixture, args: readonly string[]): ReturnType<typeof runCli> {
  return runCli(args, { cwd: fixture.root });
}

describe('subject check', () => {
  it('accepts a single-reason subject under 72 characters', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      const result = await run(fixture, [
        '--check-message',
        'fix(api): return 404 for missing user',
      ]);
      expectExitStatus(result, 0, 'subject ok: rc');
      expectStdoutHas(result, 'subject ok', 'subject ok: message');
    });
  });

  it('rejects subjects containing and', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      const result = await run(fixture, ['--check-message', 'fix(auth): add login and logout']);
      expectExitStatus(result, 1, 'subject and: rc');
      expectStderrHas(result, "contains 'and'", 'subject and: message');
    });
  });

  it('rejects subjects over 72 characters', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      const long = `feat(core): ${'a'.repeat(70)}`;
      const result = await run(fixture, ['--check-message', long]);
      expectExitStatus(result, 1, 'subject length: rc');
      expectStderrHas(result, 'exceeds 72 characters', 'subject length: message');
    });
  });

  it('rejects missing or empty subjects', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      const missing = await run(fixture, ['--check-message']);
      expectExitStatus(missing, 1, 'subject missing: rc');
      expectStderrHas(missing, 'requires a subject', 'subject missing: message');

      const empty = await run(fixture, ['--check-message', '   ']);
      expectExitStatus(empty, 1, 'subject empty: rc');
      expectStderrHas(empty, 'subject is empty', 'subject empty: message');
    });
  });
});
