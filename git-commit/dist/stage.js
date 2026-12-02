import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROG } from './config.js';
import { checkDiffShape, listHunks, makeDiff, pathDiffToFile, warnBinary, warnModeChange, } from './diff.js';
import { gitStatus } from './git.js';
import { die, out, warn } from './output.js';
import { refuseLineSymlink, resolvePath } from './paths.js';
import { gateLineSecrets, isSensitivePath, printRedactedDiff, redactDiff, reportSecretFiles, scanSecretsFile, } from './secrets.js';
import { applyPatch, buildLinePatch, buildLineSelection, buildPatch, buildSelection, checkPatch, } from './selectors.js';
function readText(file) {
    return readFile(file, 'utf8');
}
function splitLines(text) {
    const lines = text.split('\n');
    if (lines.at(-1) === '')
        lines.pop();
    return lines;
}
async function countHunks(file) {
    return splitLines(await readText(file)).filter((line) => line.startsWith('@@')).length;
}
function withNewline(text) {
    return text.endsWith('\n') ? text : `${text}\n`;
}
async function resolvePaths(ctx, paths) {
    if (paths.length === 0)
        die('missing path');
    const rels = [];
    for (const input of paths) {
        rels.push(await resolvePath(process.cwd(), ctx.repoRoot, input));
    }
    return rels;
}
async function checkPathDiff(ctx, rel, checkDiff) {
    await pathDiffToFile(ctx, rel, checkDiff);
    const diffText = await readText(checkDiff);
    if (diffText.length > 0) {
        scanSecretsFile(checkDiff, rel);
        await warnBinary(checkDiff, rel);
    }
    return diffText;
}
function reportDryRunPath(rel, diffText) {
    out(`path: ${rel}`);
    if (diffText.length > 0)
        printRedactedDiff(diffText, rel);
    else
        out('  (no changes)');
}
async function addPaths(ctx, rels, changed) {
    if (changed === 0) {
        out('nothing to stage');
        return;
    }
    const result = await gitStatus(['add', '--', ...rels], ctx.repoRoot);
    if (result.status !== 0)
        die('git add failed');
    out(`staged ${rels.length} path(s): ${rels.join(' ')}`);
}
export async function stagePaths(ctx, paths) {
    const rels = await resolvePaths(ctx, paths);
    const checkDiff = join(ctx.tmpDir, 'check.patch');
    reportSecretFiles(ctx.repoRoot, rels);
    let changed = 0;
    for (const rel of rels) {
        const diffText = await checkPathDiff(ctx, rel, checkDiff);
        if (diffText.length > 0)
            changed += 1;
        if (ctx.dryRun)
            reportDryRunPath(rel, diffText);
    }
    if (ctx.dryRun)
        return;
    await addPaths(ctx, rels, changed);
}
async function resolveHunkPath(ctx, rel) {
    const inputRel = await resolvePath(process.cwd(), ctx.repoRoot, rel);
    reportSecretFiles(ctx.repoRoot, [inputRel]);
    refuseLineSymlink(ctx.repoRoot, inputRel);
    return inputRel;
}
async function prepareHunkDiff(ctx, inputRel, diffFile) {
    const tracked = await makeDiff(ctx, inputRel, diffFile);
    await checkDiffShape(diffFile, inputRel);
    const hunkCount = await countHunks(diffFile);
    if (hunkCount === 0) {
        die(`no textual hunks in '${inputRel}'; stage it whole with: ${PROG} -- '${inputRel}'`);
    }
    await warnModeChange(diffFile, inputRel);
    return { tracked, hunkCount };
}
async function writeRedactedListing(ctx, rel, diffFile, listFile) {
    const text = await readText(diffFile);
    const redacted = isSensitivePath(rel, ctx.repoRoot)
        ? '[content withheld from secret-bearing file]\n'
        : redactDiff(text);
    await writeFile(listFile, withNewline(redacted), 'utf8');
}
async function listHunkSelection(ctx, inputRel, diffFile, hunkCount, tracked) {
    if (!tracked) {
        warn('untracked file: one hunk covers every added line; use the patch method to stage part of it');
    }
    out(`file: ${inputRel}`);
    out(`hunks: ${hunkCount}`);
    const listFile = join(ctx.tmpDir, 'list.redacted');
    await writeRedactedListing(ctx, inputRel, diffFile, listFile);
    await listHunks(listFile);
}
async function applyHunkSelection(ctx, inputRel, selectors, opts, diffFile, patchFile) {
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
async function writeHunkPatch(selection, diffFile, patchFile, inputRel) {
    await buildPatch(diffFile, selection, patchFile);
    scanSecretsFile(patchFile, inputRel);
}
export async function stageHunks(ctx, rel, selectors, opts) {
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
async function resolveLinePath(ctx, rel) {
    const inputRel = await resolvePath(process.cwd(), ctx.repoRoot, rel);
    refuseLineSymlink(ctx.repoRoot, inputRel);
    reportSecretFiles(ctx.repoRoot, [inputRel]);
    return inputRel;
}
async function prepareLineDiff(ctx, inputRel, diffFile) {
    await makeDiff(ctx, inputRel, diffFile);
    await checkDiffShape(diffFile, inputRel);
    await warnModeChange(diffFile, inputRel);
    await warnBinary(diffFile, inputRel);
}
async function applyLineSelection(ctx, lineCtx, inputRel, lines, diffFile, patchFile) {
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
export async function stageLines(ctx, rel, lines) {
    const inputRel = await resolveLinePath(ctx, rel);
    const diffFile = join(ctx.tmpDir, 'diff.patch');
    const patchFile = join(ctx.tmpDir, 'selected.patch');
    const lineCtx = { ...ctx, context: 0 };
    await prepareLineDiff(lineCtx, inputRel, diffFile);
    await applyLineSelection(ctx, lineCtx, inputRel, lines, diffFile, patchFile);
}
