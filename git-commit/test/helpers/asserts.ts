import { expect } from 'vitest';

import type { CommandResult } from '../../src/types.ts';
import type { Fixture, GitResult } from './fixture.ts';

type Result = CommandResult | GitResult;

export function expectExitStatus(result: Result, status: number, message?: string): void {
  expect(result.status, message ?? 'exit status').toBe(status);
}

export function expectStdoutHas(result: Result, needle: string, message?: string): void {
  expect(result.stdout, message ?? 'stdout').toContain(needle);
}

export function expectStdoutLacks(result: Result, needle: string, message?: string): void {
  expect(result.stdout, message ?? 'stdout').not.toContain(needle);
}

export function expectStdoutMatch(result: Result, pattern: RegExp, message?: string): void {
  expect(result.stdout, message ?? 'stdout').toMatch(pattern);
}

export function expectStderrHas(result: Result, needle: string, message?: string): void {
  expect(result.stderr, message ?? 'stderr').toContain(needle);
}

export function expectStderrLacks(result: Result, needle: string, message?: string): void {
  expect(result.stderr, message ?? 'stderr').not.toContain(needle);
}

export async function gitDiff(fixture: Fixture, staged = false): Promise<GitResult> {
  const result = await fixture.git([
    '-c',
    'color.ui=false',
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    ...(staged ? ['--staged'] : []),
  ]);
  expect(result.status, 'git diff should succeed').toBe(0);
  return result;
}

export async function expectIndexDiff(
  fixture: Fixture,
  needle: string,
  message?: string,
): Promise<void> {
  const diff = await gitDiff(fixture, true);
  expect(diff.stdout, message ?? 'staged diff').toContain(needle);
}

export async function expectNoIndexDiff(
  fixture: Fixture,
  needle: string,
  message?: string,
): Promise<void> {
  const diff = await gitDiff(fixture, true);
  expect(diff.stdout, message ?? 'staged diff').not.toContain(needle);
}

export const expectStagedDiff = expectIndexDiff;
export const expectNoStagedDiff = expectNoIndexDiff;

export async function expectUnstagedDiff(
  fixture: Fixture,
  needle: string,
  message?: string,
): Promise<void> {
  const diff = await gitDiff(fixture, false);
  expect(diff.stdout, message ?? 'unstaged diff').toContain(needle);
}

export async function expectUnstagedEmpty(fixture: Fixture, message?: string): Promise<void> {
  const diff = await gitDiff(fixture, false);
  expect(diff.stdout, message ?? 'unstaged diff').toBe('');
}

export async function expectIndexEmpty(fixture: Fixture, message?: string): Promise<void> {
  const diff = await gitDiff(fixture, true);
  expect(diff.stdout, message ?? 'staged diff').toBe('');
}

export const expectStagedEmpty = expectIndexEmpty;

export async function expectStagedPaths(
  fixture: Fixture,
  expected: readonly string[],
  message?: string,
): Promise<void> {
  const result = await fixture.git(['diff', '--cached', '--name-only', '-z']);
  expect(result.status, 'git diff --cached should succeed').toBe(0);
  const actual = result.stdout.split('\0').filter(Boolean).sort();
  expect(actual, message ?? 'staged paths').toStrictEqual([...expected].sort());
}

export async function expectGitStatusHas(
  fixture: Fixture,
  needle: string,
  message?: string,
): Promise<void> {
  const result = await fixture.git(['status', '--short', '--untracked-files=all']);
  expect(result.status, 'git status should succeed').toBe(0);
  expect(result.stdout, message ?? 'git status').toContain(needle);
}

export async function expectMode(
  fixture: Fixture,
  rel: string,
  mode: string,
  message?: string,
): Promise<void> {
  const result = await fixture.git(['ls-files', '--stage', '--', rel]);
  expect(result.status, 'git ls-files should succeed').toBe(0);
  expect(result.stdout.trim().split(/\s+/)[0], message ?? `mode of ${rel}`).toBe(mode);
}
