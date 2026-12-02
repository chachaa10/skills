import { execFile } from 'node:child_process';
import { mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import {
  expectExitStatus,
  expectGitStatusHas,
  expectMode,
  expectStderrHas,
  expectStagedDiff,
  expectStagedEmpty,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type Fixture = Parameters<Parameters<typeof withFixture>[0]>[0];

const execFileAsync = promisify(execFile);

function run(fixture: Fixture, args: readonly string[]): ReturnType<typeof runCli> {
  return runCli(args, { cwd: fixture.root });
}

async function commitPath(
  fixture: Fixture,
  rel: string,
  content: string,
  message: string,
): Promise<void> {
  await fixture.write(rel, content);
  await fixture.git(['add', '--', rel]);
  await fixture.git(['commit', '-qm', message]);
}

describe('paths', () => {
  it('test_special_files', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await execFileAsync('mkfifo', [resolve(fixture.root, 'pipe.fifo')]);

      const result = await run(fixture, ['--list', 'pipe.fifo']);
      expect(result.status, 'special file: FIFO rc').toBe(1);
      expectStderrHas(result, 'not a regular file', 'special file: FIFO message');
      await expectStagedEmpty(fixture, 'special file: FIFO index unchanged');
    });
  });

  it('test_symlinks', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await fixture.write('target', 'target\n');
      await symlink('target', join(fixture.root, 'link'));
      await fixture.commit();
      await rm(join(fixture.root, 'link'));
      await symlink('target2', join(fixture.root, 'link'));

      const listing = await run(fixture, ['--list', 'link']);
      expect(listing.status, 'symlink: list refuses').toBe(1);
      expectStderrHas(listing, 'stage it whole', 'symlink: list message');

      const staged = await run(fixture, ['link']);
      expectExitStatus(staged, 0, 'symlink: whole rc');
      await expectStagedDiff(fixture, '+target2', 'symlink: target staged');
      await expectMode(fixture, 'link', '120000', 'symlink: mode preserved');
    });

    await withFixture(async (newFixture) => {
      await newFixture.write('target', 'target\n');
      await symlink('target', join(newFixture.root, 'newlink'));

      const staged = await run(newFixture, ['newlink']);
      expectExitStatus(staged, 0, 'symlink new: whole rc');
      await expectMode(newFixture, 'newlink', '120000', 'symlink new: mode preserved');
    });
  });

  it('test_whole_symlink_edges', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await mkdir(join(fixture.root, 'targetdir'));
      await symlink('targetdir', join(fixture.root, 'dirlink'));
      await symlink('missing', join(fixture.root, 'broken'));

      const dirLink = await run(fixture, ['dirlink']);
      expect(dirLink.status, 'whole symlink: dir link rc').toBe(0);
      await expectGitStatusHas(fixture, 'A  dirlink', 'whole symlink: dir link staged');
      await expectMode(fixture, 'dirlink', '120000', 'whole symlink: dir link mode');

      const broken = await run(fixture, ['broken']);
      expectExitStatus(broken, 0, 'whole symlink: broken rc');
      await expectGitStatusHas(fixture, 'A  broken', 'whole symlink: broken staged');
      await expectMode(fixture, 'broken', '120000', 'whole symlink: broken mode');
    });
  });

  it('test_deletion_and_rename', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\nc\n');
      await fixture.commit();
      await rm(join(fixture.root, 'f.txt'));

      const listing = await run(fixture, ['--list', 'f.txt']);
      expect(listing.status, 'deletion: rc').toBe(1);
      expectStderrHas(listing, 'deleted file', 'deletion: message');
      await expectStagedEmpty(fixture, 'deletion: index unchanged');
    });

    await withFixture(async (renameFixture) => {
      await renameFixture.write('old.txt', 'a\nb\nc\n');
      await renameFixture.commit();
      await renameFixture.git(['mv', 'old.txt', 'new.txt']);
      await renameFixture.write('new.txt', 'a\nB\nc\n');

      const staged = await run(renameFixture, ['new.txt', '1']);
      expectExitStatus(staged, 0, 'staged rename: stage rc');
      await expectStagedDiff(renameFixture, '+B', 'staged rename: content staged');
      await expectStagedDiff(
        renameFixture,
        'rename from old.txt',
        'staged rename: rename retained',
      );
    });
  });

  it('test_known_limitation_unstaged_rename', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await fixture.write('old.txt', 'a\nb\nc\n');
      await fixture.commit();
      await rename(join(fixture.root, 'old.txt'), join(fixture.root, 'new.txt'));

      const staged = await run(fixture, ['new.txt', '1']);
      expect(staged.status, 'unstaged rename: new file stage rc').toBe(0);
      await expectGitStatusHas(fixture, 'A  new.txt', 'unstaged rename: new file added');
      await expectGitStatusHas(
        fixture,
        ' D old.txt',
        'unstaged rename: deletion remains (known limitation)',
      );
    });
  });

  it('test_paths', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await commitPath(fixture, 'a b.txt', 'a\nb\nc\n', 'seed');
      await fixture.write('a b.txt', 'a\nB\nc\n');
      const space = await run(fixture, ['a b.txt', '1']);
      expect(space.status, 'path: space rc').toBe(0);
      await expectStagedDiff(fixture, '+B', 'path: space staged');

      const tabName = 'a\tb.txt';
      await commitPath(fixture, tabName, 'a\nb\nc\n', 'tab');
      await fixture.write(tabName, 'a\nB\nc\n');
      const tab = await run(fixture, [tabName, '1']);
      expectExitStatus(tab, 0, 'path: tab rc');
      await expectStagedDiff(fixture, '+B', 'path: tab staged');

      const globName = 'a[1]*.txt';
      await commitPath(fixture, globName, 'a\nb\nc\n', 'glob');
      await fixture.write(globName, 'a\nB\nc\n');
      const glob = await run(fixture, [globName, '1']);
      expectExitStatus(glob, 0, 'path: glob chars rc');
      await expectStagedDiff(fixture, '+B', 'path: glob chars staged');

      await commitPath(fixture, 'héllo.txt', 'a\nb\nc\n', 'unicode');
      await fixture.write('héllo.txt', 'a\nB\nc\n');
      const unicode = await run(fixture, ['héllo.txt', '1']);
      expectExitStatus(unicode, 0, 'path: unicode rc');
      await expectStagedDiff(fixture, '+B', 'path: unicode staged');

      await commitPath(fixture, '-dash.txt', 'a\nb\nc\n', 'dash');
      await fixture.write('-dash.txt', 'a\nB\nc\n');
      const dash = await run(fixture, ['--', '-dash.txt', '1']);
      expectExitStatus(dash, 0, 'path: dash rc');
      await expectStagedDiff(fixture, '+B', 'path: dash staged');

      await mkdir(join(fixture.root, 'sub'));
      await fixture.write('sub/f.txt', 'a\nb\nc\n');
      await fixture.git(['add', 'sub/f.txt']);
      await fixture.git(['commit', '-qm', 'sub']);
      await fixture.write('sub/f.txt', 'a\nB\nc\n');
      const dotSegments = await run(fixture, ['./sub/../sub/f.txt', '1']);
      expectExitStatus(dotSegments, 0, 'path: dot segments rc');
      await expectStagedDiff(fixture, '+B', 'path: dot segments staged');
      await fixture.git(['reset', '-q']);

      const absolute = await run(fixture, [join(fixture.root, 'sub/f.txt'), '1']);
      expectExitStatus(absolute, 0, 'path: absolute rc');
      await expectStagedDiff(fixture, '+B', 'path: absolute staged');

      const outside = await run(fixture, ['--list', '../outside.txt']);
      expectExitStatus(outside, 1, 'path: outside rc');
      expectStderrHas(outside, 'outside the repository', 'path: outside message');

      const directory = await run(fixture, ['--list', 'sub']);
      expectExitStatus(directory, 1, 'path: directory rc');
      expectStderrHas(directory, 'directory', 'path: directory message');

      const missing = await run(fixture, ['--list', 'nope.txt']);
      expectExitStatus(missing, 1, 'path: missing rc');
      expectStderrHas(missing, 'does not exist', 'path: missing message');

      const newlineName = 'bad\nname.txt';
      await fixture.write(newlineName, 'a\n');
      const newline = await run(fixture, ['--list', newlineName]);
      expectExitStatus(newline, 1, 'path: newline rc');
      expectStderrHas(newline, 'newlines', 'path: newline message');

      const emptyPath = await run(fixture, ['--list', '']);
      expectExitStatus(emptyPath, 1, 'path: empty rc');
      expectStderrHas(emptyPath, 'empty file path', 'path: empty message');

      const gitPath = await run(fixture, ['--list', '.git/config']);
      expectExitStatus(gitPath, 1, 'path: .git rc');
      expectStderrHas(gitPath, '.git', 'path: .git message');
    });

    await withFixture(async (ignoreFixture) => {
      await ignoreFixture.write('.gitignore', 'node_modules/\n');
      await ignoreFixture.commit();
      await ignoreFixture.write('.gitignore', 'node_modules/\ndist/\n');

      const ignore = await run(ignoreFixture, ['.gitignore', '1']);
      expectExitStatus(ignore, 0, 'path: .gitignore allowed');
      await expectStagedDiff(ignoreFixture, '+dist/', 'path: .gitignore staged');
    });

    await withFixture(async (nestedGitFixture) => {
      await mkdir(join(nestedGitFixture.root, 'sub'));
      await nestedGitFixture.write('sub/.git', 'gitdir: /nowhere\n');

      const nestedGit = await run(nestedGitFixture, ['--list', 'sub/.git']);
      expectExitStatus(nestedGit, 1, 'path: nested .git rc');
      expectStderrHas(nestedGit, '.git', 'path: nested .git message');
    });

    await withFixture(async (symlinkFixture) => {
      const outsideDir = join(
        dirname(symlinkFixture.root),
        `outside-dir ${basename(symlinkFixture.root)}`,
      );
      await mkdir(outsideDir);
      try {
        await symlink(outsideDir, join(symlinkFixture.root, 'linkdir'));
        const outsideLink = await run(symlinkFixture, ['--list', 'linkdir/f.txt']);
        expectExitStatus(outsideLink, 1, 'path: symlink outside rc');
        expectStderrHas(outsideLink, 'outside', 'path: symlink outside message');
      } finally {
        await rm(outsideDir, { recursive: true, force: true });
      }
    });

    await withFixture(async (ignoredFixture) => {
      await ignoredFixture.write('.gitignore', 'ignored/\n');
      await mkdir(join(ignoredFixture.root, 'ignored'));
      await ignoredFixture.write('ignored/f.txt', 'a\n');

      const ignored = await run(ignoredFixture, ['--list', 'ignored/f.txt']);
      expectExitStatus(ignored, 1, 'path: ignored rc');
      expectStderrHas(ignored, 'ignored', 'path: ignored message');
    });

    await withFixture(async (specialFixture) => {
      const names = [String.raw`a\b.txt`, 'a"b.txt', 'a$b.txt'];
      for (const name of names) {
        await commitPath(specialFixture, name, 'a\nb\n', `seed ${name}`);
        await specialFixture.write(name, 'a\nB\n');

        const staged = await run(specialFixture, ['--', name, '1']);
        expectExitStatus(staged, 0, `path: special chars [${name}] rc`);
        await expectStagedDiff(specialFixture, '+B', `path: special chars [${name}] staged`);
        await specialFixture.git(['commit', '-qm', `stage ${name}`]);
      }
    });
  });

  it('test_paths_environment', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\n');
      await fixture.commit();
      await fixture.write('f.txt', 'a\nB\n');

      const spaced = await run(fixture, ['f.txt', '1']);
      expectExitStatus(spaced, 0, 'repo path with space: rc');
      await expectStagedDiff(fixture, '+B', 'repo path with space: staged');
      await fixture.git(['reset', '-q']);

      const linkRepo = join(dirname(fixture.root), `linked repo ${basename(fixture.root)}`);
      await symlink(fixture.root, linkRepo);
      try {
        const linked = await runCli(['f.txt', '1'], { cwd: linkRepo });
        expectExitStatus(linked, 0, 'symlinked repo: rc');
        await expectStagedDiff(fixture, '+B', 'symlinked repo: staged');
      } finally {
        await rm(linkRepo, { force: true });
      }
    }, 'repo with space-');

    await withFixture(async (fixture) => {
      const worktree = join(dirname(fixture.root), `worktree ${basename(fixture.root)}`);
      try {
        await fixture.write('f.txt', 'a\nb\n');
        await fixture.commit();
        await fixture.git(['worktree', 'add', '-q', '-b', 'wtbranch', worktree]);
        await writeFile(join(worktree, 'f.txt'), 'a\nB\n');

        const result = await runCli(['f.txt', '1'], { cwd: worktree });
        expectExitStatus(result, 0, 'linked worktree: rc');
        const staged = await fixture.git(
          ['-c', 'color.ui=false', 'diff', '--no-ext-diff', '--no-textconv', '--staged'],
          { cwd: worktree },
        );
        expect(staged.stdout, 'linked worktree: staged').toContain('+B');
      } finally {
        await fixture.git(['worktree', 'remove', '--force', worktree]);
        await rm(worktree, { recursive: true, force: true });
      }
    });
  });

  it('test_nested_repo', async () => {
    expect.hasAssertions();
    await withFixture(async (fixture) => {
      const inner = join(fixture.root, 'sub');
      await mkdir(inner);
      await fixture.git(['init', '-q'], { cwd: inner });
      await fixture.git(['config', 'user.email', 'test@example.com'], { cwd: inner });
      await fixture.git(['config', 'user.name', 'Test'], { cwd: inner });
      await fixture.write('sub/f.txt', 'a\nb\n');
      await fixture.git(['add', '-A'], { cwd: inner });
      const committed = await fixture.git(['commit', '-qm', 'seed'], { cwd: inner });
      expectExitStatus(committed, 0, 'nested repo: inner commit');
      await fixture.write('sub/f.txt', 'a\nB\n');

      const result = await run(fixture, ['--list', 'sub/f.txt']);
      expect(result.status, 'nested repo: rc').toBe(1);
      expectStderrHas(result, 'nested repository', 'nested repo: message');
      await expectStagedEmpty(fixture, 'nested repo: index unchanged');
    });
  });

  it('test_parser_content_lines', async () => {
    expect.hasAssertions();
    const cases = [
      {
        name: '@@ content',
        original: 'before\n@@ -1 +1 @@\nafter\n',
        updated: 'before\n@@ -2 +2 @@\nafter\n',
        stagedNeedle: '+@@ -2 +2 @@',
      },
      {
        name: 'old mode content',
        original: 'old mode 100644\nb\n',
        updated: 'old mode 100600\nb\n',
        stagedNeedle: '+old mode 100600',
      },
      {
        name: 'deleted file mode content',
        original: 'deleted file mode 100644\nb\n',
        updated: 'deleted file mode 100755\nb\n',
        stagedNeedle: '+deleted file mode 100755',
      },
      {
        name: 'rename from content',
        original: 'rename from foo\nb\n',
        updated: 'rename from bar\nb\n',
        stagedNeedle: '+rename from bar',
      },
      {
        name: 'new mode content',
        original: 'new mode 100644\nb\n',
        updated: 'new mode 100755\nb\n',
        stagedNeedle: '+new mode 100755',
      },
    ];

    for (const testCase of cases) {
      await withFixture(async (fixture) => {
        await fixture.write('f.txt', testCase.original);
        await fixture.commit();
        await fixture.write('f.txt', testCase.updated);

        const result = await run(fixture, ['f.txt', '1']);
        expect(result.status, `parser: ${testCase.name} rc`).toBe(0);
        await expectStagedDiff(fixture, testCase.stagedNeedle, `parser: ${testCase.name} staged`);
      });
    }
  });
});
