import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PROG } from './config.ts';
import {
  checkDiffShape,
  listHunks,
  makeDiff,
  pathDiffToFile,
  warnBinary,
  warnModeChange,
} from './diff.ts';
import { gitStatus } from './git.ts';
import { die, out, warn } from './output.ts';
import { refuseLineSymlink, resolvePath } from './paths.ts';
import {
  gateLineSecrets,
  isSensitivePath,
  printRedactedDiff,
  redactDiff,
  reportSecretFiles,
  scanSecretsFile,
} from './secrets.ts';
import {
  applyPatch,
  buildLinePatch,
  buildLineSelection,
  buildPatch,
  buildSelection,
  checkPatch,
} from './selectors.ts';
import type { RunContext, Selection } from './types.ts';

interface HunkOptions {
  listOnly: boolean;
  selectAll: boolean;
  dryRun: boolean;
}

function readText(file: string): Promise<string> {
  return readFile(file, 'utf8');
}

function splitLines(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

async function countHunks(file: string): Promise<number> {
  return splitLines(await readText(file)).filter((line) => line.startsWith('@@')).length;
}

function withNewline(text: string): string {
  return text.endsWith('\n') ? text : `${text}\n`;
}

async function resolvePaths(ctx: RunContext, paths: readonly string[]): Promise<string[]> {
  if (paths.length === 0) die('missing path');
  const rels: string[] = [];
  for (const input of paths) {
    rels.push(await resolvePath(process.cwd(), ctx.repoRoot, input));
  }
  return rels;
}

async function checkPathDiff(ctx: RunContext, rel: string, checkDiff: string): Promise<string> {
  await pathDiffToFile(ctx, rel, checkDiff);
  const diffText = await readText(checkDiff);
  if (diffText.length > 0) {
    scanSecretsFile(checkDiff, rel);
    await warnBinary(checkDiff, rel);
  }
  return diffText;
}

function reportDryRunPath(rel: string, diffText: string): void {
  out(`path: ${rel}`);
  if (diffText.length > 0) printRedactedDiff(diffText, rel);
  else out('  (no changes)');
}

async function addPaths(ctx: RunContext, rels: readonly string[], changed: number): Promise<void> {
  if (changed === 0) {
    out('nothing to stage');
    return;
  }
  const result = await gitStatus(['add', '--', ...rels], ctx.repoRoot);
  if (result.status !== 0) die('git add failed');
  out(`staged ${rels.length} path(s): ${rels.join(' ')}`);
}

export async function stagePaths(ctx: RunContext, paths: readonly string[]): Promise<void> {
  const rels = await resolvePaths(ctx, paths);
  const checkDiff = join(ctx.tmpDir, 'check.patch');
  reportSecretFiles(ctx.repoRoot, rels);
  let changed = 0;
  for (const rel of rels) {
    const diffText = await checkPathDiff(ctx, rel, checkDiff);
    if (diffText.length > 0) changed += 1;
    if (ctx.dryRun) reportDryRunPath(rel, diffText);
  }
  if (ctx.dryRun) return;
  await addPaths(ctx, rels, changed);
}

async function resolveHunkPath(ctx: RunContext, rel: string): Promise<string> {
  const inputRel = await resolvePath(process.cwd(), ctx.repoRoot, rel);
  reportSecretFiles(ctx.repoRoot, [inputRel]);
  refuseLineSymlink(ctx.repoRoot, inputRel);
  return inputRel;
}

async function prepareHunkDiff(
  ctx: RunContext,
  inputRel: string,
  diffFile: string,
): Promise<{ tracked: boolean; hunkCount: number }> {
  const tracked = await makeDiff(ctx, inputRel, diffFile);
  await checkDiffShape(diffFile, inputRel);
  const hunkCount = await countHunks(diffFile);
  if (hunkCount === 0) {
    die(`no textual hunks in '${inputRel}'; stage it whole with: ${PROG} -- '${inputRel}'`);
  }
  await warnModeChange(diffFile, inputRel);
  return { tracked, hunkCount };
}

async function writeRedactedListing(
  ctx: RunContext,
  rel: string,
  diffFile: string,
  listFile: string,
): Promise<void> {
  const text = await readText(diffFile);
  const redacted = isSensitivePath(rel, ctx.repoRoot)
    ? '[content withheld from secret-bearing file]\n'
    : redactDiff(text);
  await writeFile(listFile, withNewline(redacted), 'utf8');
}

async function listHunkSelection(
  ctx: RunContext,
  inputRel: string,
  diffFile: string,
  hunkCount: number,
  tracked: boolean,
): Promise<void> {
  if (!tracked) {
    warn(
      'untracked file: one hunk covers every added line; use the patch method to stage part of it',
    );
  }
  out(`file: ${inputRel}`);
  out(`hunks: ${hunkCount}`);
  const listFile = join(ctx.tmpDir, 'list.redacted');
  await writeRedactedListing(ctx, inputRel, diffFile, listFile);
  await listHunks(listFile);
}

async function applyHunkSelection(
  ctx: RunContext,
  inputRel: string,
  selectors: readonly string[],
  opts: HunkOptions,
  diffFile: string,
  patchFile: string,
): Promise<void> {
  const selection = await buildSelection(diffFile, selectors, opts.selectAll);
  await writeHunkPatch(selection, diffFile, patchFile, inputRel);
  if (opts.dryRun) {
    await checkPatch(patchFile, ctx);
    printRedactedDiff(await readText(patchFile), inputRel);
    return;
  }
  await applyPatch(patchFile, ctx);
  out(`staged ${await countHunks(patchFile)} hunk(s) from ${inputRel}`);
}

async function writeHunkPatch(
  selection: Selection,
  diffFile: string,
  patchFile: string,
  inputRel: string,
): Promise<void> {
  await buildPatch(diffFile, selection, patchFile);
  scanSecretsFile(patchFile, inputRel);
}

export async function stageHunks(
  ctx: RunContext,
  rel: string,
  selectors: readonly string[],
  opts: HunkOptions,
): Promise<void> {
  const inputRel = await resolveHunkPath(ctx, rel);
  const diffFile = join(ctx.tmpDir, 'diff.patch');
  const patchFile = join(ctx.tmpDir, 'selected.patch');
  const { tracked, hunkCount } = await prepareHunkDiff(ctx, inputRel, diffFile);
  if (opts.listOnly) {
    await listHunkSelection(ctx, inputRel, diffFile, hunkCount, tracked);
    return;
  }
  await applyHunkSelection(ctx, inputRel, selectors, opts, diffFile, patchFile);
}

async function resolveLinePath(ctx: RunContext, rel: string): Promise<string> {
  const inputRel = await resolvePath(process.cwd(), ctx.repoRoot, rel);
  refuseLineSymlink(ctx.repoRoot, inputRel);
  reportSecretFiles(ctx.repoRoot, [inputRel]);
  return inputRel;
}

async function prepareLineDiff(ctx: RunContext, inputRel: string, diffFile: string): Promise<void> {
  await makeDiff(ctx, inputRel, diffFile);
  await checkDiffShape(diffFile, inputRel);
  await warnModeChange(diffFile, inputRel);
  await warnBinary(diffFile, inputRel);
}

async function applyLineSelection(
  ctx: RunContext,
  lineCtx: RunContext,
  inputRel: string,
  lines: readonly string[],
  diffFile: string,
  patchFile: string,
): Promise<void> {
  const selection = await buildLineSelection(diffFile, lines);
  await buildLinePatch(lineCtx, inputRel, selection, diffFile);
  gateLineSecrets(inputRel, patchFile, ctx.repoRoot);
  scanSecretsFile(patchFile, inputRel);
  if (ctx.dryRun) {
    await checkPatch(patchFile, lineCtx);
    printRedactedDiff(await readText(patchFile), inputRel);
    return;
  }
  await applyPatch(patchFile, lineCtx);
  out(`staged ${lines.length} line range(s) from ${inputRel}`);
}

export async function stageLines(
  ctx: RunContext,
  rel: string,
  lines: readonly string[],
): Promise<void> {
  const inputRel = await resolveLinePath(ctx, rel);
  const diffFile = join(ctx.tmpDir, 'diff.patch');
  const patchFile = join(ctx.tmpDir, 'selected.patch');
  const lineCtx: RunContext = { ...ctx, context: 0 };
  await prepareLineDiff(lineCtx, inputRel, diffFile);
  await applyLineSelection(ctx, lineCtx, inputRel, lines, diffFile, patchFile);
}
