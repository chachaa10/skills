import { lstatSync as inspectEntry } from 'node:fs';
import { access, lstat, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { PROG } from './config.ts';
import { runGit } from './git.ts';
import { die } from './output.ts';

async function exists(abs: string): Promise<boolean> {
  try {
    await access(abs);
    return true;
  } catch {
    return false;
  }
}

async function isSymlink(abs: string): Promise<boolean> {
  try {
    const entry = await lstat(abs);
    return entry.isSymbolicLink();
  } catch {
    return false;
  }
}

async function isDirectory(abs: string): Promise<boolean> {
  try {
    const entry = await stat(abs);
    return entry.isDirectory();
  } catch {
    return false;
  }
}

async function isRegularFile(abs: string): Promise<boolean> {
  try {
    const entry = await stat(abs);
    return entry.isFile();
  } catch {
    return false;
  }
}

export async function isTracked(repoRoot: string, rel: string): Promise<boolean> {
  const result = await runGit(['ls-files', '--error-unmatch', '--', rel], repoRoot);
  return result.status === 0;
}

export function refuseLineSymlink(repoRoot: string, rel: string): void {
  const entry = inspectEntry(join(repoRoot, rel), { throwIfNoEntry: false });
  if (entry?.isSymbolicLink() === true) {
    die(`symlink; stage it whole with: ${PROG} -- '${rel}'`);
  }
}

async function absoluteInput(cwd: string, input: string): Promise<string> {
  const dir = dirname(input);
  const base = basename(input);
  let resolvedDir = '';
  try {
    resolvedDir = await realpath(resolve(cwd, dir));
  } catch {
    die(`cannot resolve directory of '${input}'`);
  }
  return `${resolvedDir.endsWith('/') ? resolvedDir.slice(0, -1) : resolvedDir}/${base}`;
}

async function checkNestedRepo(input: string, repoRoot: string, rel: string): Promise<void> {
  let parent = dirname(rel);
  while (parent !== '.') {
    if (await exists(join(repoRoot, parent, '.git'))) {
      die(`'${input}' is inside a nested repository; stage it there or add it as a submodule`);
    }
    parent = dirname(parent);
  }
}

async function withinRepo(input: string, repoRoot: string, abs: string): Promise<string> {
  if (!abs.startsWith(`${repoRoot}/`)) {
    die(`'${input}' is outside the repository (${repoRoot})`);
  }
  const rel = abs.slice(repoRoot.length + 1);
  if (`/${rel}/`.includes('/.git/')) {
    die(`'${input}' is inside a .git directory; refusing to stage it`);
  }
  await checkNestedRepo(input, repoRoot, rel);
  return rel;
}

async function checkIndexState(input: string, repoRoot: string, rel: string): Promise<void> {
  const unmerged = await runGit(['ls-files', '-u', '--', rel], repoRoot);
  if (unmerged.stdout !== '') die(`'${input}' has unresolved conflicts; resolve them first`);
  const ignored = await runGit(['check-ignore', '-q', '--', rel], repoRoot);
  if (ignored.status === 0) die(`'${input}' is ignored; stage it only if you mean to`);
}

async function validateFile(
  input: string,
  repoRoot: string,
  rel: string,
  abs: string,
): Promise<void> {
  const linked = await isSymlink(abs);
  if ((await isDirectory(abs)) && !linked) die(`'${input}' is a directory; pass files`);
  const present = await exists(abs);
  if (!present && !linked && !(await isTracked(repoRoot, rel))) {
    die(`'${input}' does not exist and is not tracked`);
  }
  if (present && !(await isRegularFile(abs)) && !linked) {
    die(`'${input}' is not a regular file or symlink`);
  }
  await checkIndexState(input, repoRoot, rel);
}

export async function resolvePath(cwd: string, repoRoot: string, input: string): Promise<string> {
  if (input === '') die('empty file path');
  if (input.includes('\n')) die('filenames with newlines are not supported');
  const abs = await absoluteInput(cwd, input);
  const rel = await withinRepo(input, repoRoot, abs);
  await validateFile(input, repoRoot, rel, abs);
  return rel;
}
