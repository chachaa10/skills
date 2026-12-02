import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { realpath } from 'node:fs/promises';
import type { Readable } from 'node:stream';

import { die } from './output.ts';
import type { CommandResult, RunOptions } from './types.ts';

const GIT_CONFIG_ARGS = ['-c', 'color.ui=false', '-c', 'diff.external=', '-c', 'diff.textconv='];

interface SpawnOptions {
  cwd: string;
  env: Record<string, string | undefined>;
}

function failureStatus(error: unknown): number {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    const { code } = error;
    if (typeof code === 'number') return code;
  }
  return 1;
}

function failureResult(error: unknown): CommandResult {
  if (error !== null && typeof error === 'object') {
    return {
      stdout: '',
      stderr: 'stderr' in error ? text(error.stderr) : '',
      status: failureStatus(error),
    };
  }
  return { stdout: '', stderr: '', status: 1 };
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return '';
}

async function readStream(stream: Readable | null, chunks: string[]): Promise<void> {
  if (!stream) return;
  stream.setEncoding('utf8');
  for await (const chunk of stream) chunks.push(String(chunk));
}

async function executeGit(args: readonly string[], options: SpawnOptions): Promise<CommandResult> {
  const child = spawn('git', [...GIT_CONFIG_ARGS, ...args], {
    cwd: options.cwd,
    env: options.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  try {
    await Promise.all([
      once(child, 'close'),
      readStream(child.stdout, stdoutChunks),
      readStream(child.stderr, stderrChunks),
    ]);
    return {
      stdout: stdoutChunks.join(''),
      stderr: stderrChunks.join(''),
      status: child.exitCode ?? 1,
    };
  } catch (error) {
    return failureResult(error);
  }
}

export function runGit(
  args: readonly string[],
  cwd: string,
  env?: RunOptions['env'],
): Promise<CommandResult> {
  const inherited: Record<string, string | undefined> = env
    ? { ...process.env, ...env }
    : { ...process.env };
  return executeGit(args, { cwd, env: inherited });
}

export function gitStatus(args: readonly string[], cwd: string): Promise<CommandResult> {
  return runGit(args, cwd);
}

export async function gitOutput(args: readonly string[], cwd: string): Promise<string> {
  const result = await runGit(args, cwd);
  if (result.status !== 0) {
    die(result.stderr.trim() || `git ${args[0] ?? 'command'} failed`);
  }
  return result.stdout;
}

export async function repoRoot(cwd: string): Promise<string> {
  const result = await gitStatus(['rev-parse', '--show-toplevel'], cwd);
  if (result.status !== 0) die('not a git repository');
  const raw = result.stdout.replace(/(?:\r?\n)+$/, '');
  return realpath(raw).catch(() => die('cannot resolve repository root'));
}
