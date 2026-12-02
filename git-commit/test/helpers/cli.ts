import { execFile } from 'node:child_process';
import { resolve as resolvePath } from 'node:path';

import type { CliRunner, CommandResult, RunOptions } from '../../src/types.ts';

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const projectRoot = resolvePath(import.meta.dirname, '..', '..', '..');
const defaultBin = resolvePath(import.meta.dirname, '..', '..', 'bin', 'git-add-hunks.js');

interface Subject {
  command: string;
  prefixArgs: string[];
  bin: string;
}

function subject(): Subject {
  const configured = process.env.GIT_ADD_HUNKS_BIN;
  if (configured === undefined || configured === '') {
    return { command: defaultBin, prefixArgs: [], bin: defaultBin };
  }

  const bin = resolvePath(projectRoot, configured);
  if (/\.[cm]?js$/.test(bin)) return { command: process.execPath, prefixArgs: [bin], bin };
  return { command: bin, prefixArgs: [], bin };
}

export function cliPath(): string {
  return subject().bin;
}

function invoke(
  command: string,
  args: readonly string[],
  options: RunOptions,
): Promise<CommandResult> {
  return new Promise<CommandResult>((resolve) => {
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

export const runCli: CliRunner = (args, options) => {
  const { command, prefixArgs } = subject();
  return invoke(command, [...prefixArgs, ...args], options);
};
