import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, relative, resolve as resolvePath } from 'node:path';

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export interface GitRunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export interface GitResult {
  stdout: string;
  stderr: string;
  status: number;
}

export interface Fixture {
  readonly root: string;
  git(args: readonly string[], options?: GitRunOptions): Promise<GitResult>;
  write(rel: string, content: string | Uint8Array): Promise<string>;
  commit(message?: string): Promise<GitResult>;
  cleanup(): Promise<void>;
}

function execute(
  command: string,
  args: readonly string[],
  options: GitRunOptions,
): Promise<GitResult> {
  return new Promise<GitResult>((resolve) => {
    execFile(
      command,
      [...args],
      {
        cwd: options.cwd,
        encoding: 'utf8',
        env: { ...process.env, ...options.env },
        maxBuffer: MAX_OUTPUT_BYTES,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ stdout, stderr, status: 0 });
          return;
        }
        const status = 'code' in error && typeof error.code === 'number' ? error.code : 1;
        let output = stdout;
        if ('stdout' in error && typeof error.stdout === 'string') output = error.stdout;
        let errorOutput = stderr;
        if ('stderr' in error && typeof error.stderr === 'string') errorOutput = error.stderr;
        else if (typeof error.message === 'string') errorOutput = error.message;
        resolve({ stdout: output, stderr: errorOutput, status });
      },
    );
  });
}

function gitIn(
  repo: string,
  args: readonly string[],
  options: GitRunOptions = {},
): Promise<GitResult> {
  return execute('git', ['-C', options.cwd ?? repo, ...args], { cwd: repo, env: options.env });
}

export async function createFixture(prefix = 'git-add-hunks-'): Promise<Fixture> {
  const root = await mkdtemp(resolvePath(tmpdir(), prefix));
  const fixture: Fixture = {
    root,
    git: (args, options) => gitIn(root, args, options),
    async write(rel, content) {
      const absolute = resolvePath(root, rel);
      const inside = relative(root, absolute);
      if (inside.startsWith('..') || isAbsolute(inside)) {
        throw new Error(`fixture write path escapes repository: ${rel}`);
      }
      await mkdir(dirname(absolute), { recursive: true });
      await writeFile(absolute, content);
      return absolute;
    },
    async commit(message = 'seed') {
      const added = await gitIn(root, ['add', '-A']);
      if (added.status !== 0) throw new Error(`git add failed: ${added.stderr}`);
      const committed = await gitIn(root, ['commit', '-qm', message]);
      if (committed.status !== 0) throw new Error(`git commit failed: ${committed.stderr}`);
      return committed;
    },
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };

  const setup: readonly (readonly string[])[] = [
    ['init', '-q'],
    ['config', 'user.email', 'test@example.com'],
    ['config', 'user.name', 'Test'],
    ['config', 'commit.gpgsign', 'false'],
  ];
  for (const args of setup) {
    const result = await fixture.git(args);
    if (result.status !== 0) {
      await fixture.cleanup();
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
  }
  return fixture;
}

export async function withFixture<T>(
  fn: (fixture: Fixture) => Promise<T>,
  prefix?: string,
): Promise<T> {
  const fixture = await createFixture(prefix);
  try {
    return await fn(fixture);
  } finally {
    await fixture.cleanup();
  }
}
