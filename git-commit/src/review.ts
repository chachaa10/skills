import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { pathDiffToFile } from './diff.ts';
import { repoRoot, runGit } from './git.ts';
import { out } from './output.ts';
import { isSensitivePath, redactDiff, reportSecretFiles, scanSecretsFile } from './secrets.ts';
import { makeTempDir } from './temp.ts';
import type { RunContext } from './types.ts';

const DIFF_OPTIONS = [
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

function splitNames(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.filter((line) => line.length > 0);
}

async function sortedUnique(groups: readonly (readonly string[])[]): Promise<string[]> {
  const input = groups
    .flat()
    .filter((line) => line.length > 0)
    .join('\n');
  if (input === '') return [];
  const child = spawn('sort', ['-u'], { stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdin.end(input);
  const chunks: string[] = [];
  child.stdout.setEncoding('utf8');
  for await (const chunk of child.stdout) chunks.push(String(chunk));
  await once(child, 'close');
  return splitNames(chunks.join(''));
}

function exclusionPathspecs(paths: readonly string[]): string[] {
  return paths.map((rel) => `:(exclude,literal)${rel}`);
}

function reviewContext(root: string, tmpDir: string): RunContext {
  return { repoRoot: root, tmpDir, context: 0, dryRun: false, list: false, staged: false };
}

async function readNames(root: string, args: readonly string[]): Promise<string[]> {
  const result = await runGit(args, root);
  return splitNames(result.stdout);
}

async function readReviewPaths(root: string): Promise<{ paths: string[]; untracked: string[] }> {
  const [cached, unstaged, untracked] = await Promise.all([
    readNames(root, ['diff', '--cached', '--name-only']),
    readNames(root, ['diff', '--name-only']),
    readNames(root, ['ls-files', '--others', '--exclude-standard']),
  ]);
  return { paths: await sortedUnique([cached, unstaged, untracked]), untracked };
}

function sensitivePaths(root: string, paths: readonly string[]): string[] {
  return paths.filter((rel) => isSensitivePath(rel, root));
}

async function writeReviewDiff(
  root: string,
  file: string,
  stagedOnly: boolean,
  excludes: readonly string[],
): Promise<void> {
  const args = ['diff', ...(stagedOnly ? ['--cached'] : []), ...DIFF_OPTIONS, '--', ...excludes];
  const result = await runGit(args, root);
  await writeFile(file, result.stdout);
}

async function showReviewDiffFile(file: string, title: string, noun: string): Promise<void> {
  out(title);
  const text = await readFile(file, 'utf8');
  if (text.length === 0) {
    out(`no ${noun}`);
    return;
  }
  scanSecretsFile(file, 'all paths');
  process.stdout.write(redactDiff(text));
}

function reportReview(
  root: string,
  paths: readonly string[],
  secretPaths: readonly string[],
): void {
  reportSecretFiles(root, paths);
  if (secretPaths.length > 0) out(`withheld paths: ${secretPaths.join(' ')}`);
}

async function reviewStatus(root: string): Promise<void> {
  out('status:');
  const result = await runGit(['status', '--short', '--untracked-files=all'], root);
  process.stdout.write(result.stdout);
  out('');
}

async function showUntrackedFile(
  root: string,
  ctx: RunContext,
  diffFile: string,
  rel: string,
): Promise<void> {
  if (isSensitivePath(rel, root)) {
    out(`${rel}: content withheld`);
    return;
  }
  out(`${rel}:`);
  await pathDiffToFile(ctx, rel, diffFile);
  const text = await readFile(diffFile, 'utf8');
  if (text.length > 0) {
    scanSecretsFile(diffFile, rel);
    process.stdout.write(redactDiff(text));
  }
}

async function showUntrackedFiles(
  root: string,
  tmpDir: string,
  paths: readonly string[],
): Promise<void> {
  out('');
  out('untracked files:');
  if (paths.length === 0) {
    out('no untracked files');
    return;
  }
  const diffFile = join(tmpDir, 'untracked.patch');
  const ctx = reviewContext(root, tmpDir);
  for (const rel of paths) await showUntrackedFile(root, ctx, diffFile, rel);
}

async function showStagedAndUnstagedDiffs(
  root: string,
  diffFile: string,
  excludes: readonly string[],
): Promise<void> {
  await writeReviewDiff(root, diffFile, true, excludes);
  await showReviewDiffFile(diffFile, 'staged diff:', 'staged changes');
  out('');
  await writeReviewDiff(root, diffFile, false, excludes);
  await showReviewDiffFile(diffFile, 'unstaged diff:', 'unstaged changes');
}

async function showStagedReview(root: string, tmpDir: string): Promise<void> {
  const paths = await readNames(root, ['diff', '--cached', '--name-only']);
  const secretPaths = sensitivePaths(root, paths);
  reportReview(root, paths, secretPaths);
  const diffFile = join(tmpDir, 'review.patch');
  await writeReviewDiff(root, diffFile, true, exclusionPathspecs(secretPaths));
  await showReviewDiffFile(diffFile, 'staged diff:', 'staged changes');
}

async function showFullReview(root: string, tmpDir: string): Promise<void> {
  const { paths, untracked } = await readReviewPaths(root);
  const secretPaths = sensitivePaths(root, paths);
  const excludes = exclusionPathspecs(secretPaths);
  reportReview(root, paths, secretPaths);
  await reviewStatus(root);
  const diffFile = join(tmpDir, 'review.patch');
  await showStagedAndUnstagedDiffs(root, diffFile, excludes);
  await showUntrackedFiles(root, tmpDir, untracked);
}

export async function showReviewDiff(cwd: string): Promise<void> {
  const root = await repoRoot(cwd);
  const temp = await makeTempDir();
  try {
    await showStagedReview(root, temp.dir);
  } finally {
    await temp.cleanup();
  }
}

export async function reviewChanges(cwd: string): Promise<void> {
  const root = await repoRoot(cwd);
  const temp = await makeTempDir();
  try {
    await showFullReview(root, temp.dir);
  } finally {
    await temp.cleanup();
  }
}
