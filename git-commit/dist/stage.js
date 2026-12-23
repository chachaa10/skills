import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PROG } from './config.js';
import { checkDiffShape, listHunks, makeDiff, pathDiffToFile, warnBinary, warnModeChange, } from './diff.js';
import { gitStatus } from './git.js';
import { die, out, warn } from './output.js';
import { refuseLineSymlink, resolvePath } from './paths.js';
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
    if (diffText.length > 0)
        await warnBinary(checkDiff, rel);
    return diffText;
}
function reportDryRunPath(rel, diffText) {
    out(`path: ${rel}`);
    if (diffText.length > 0)
        process.stdout.write(diffText);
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
async function writeListing(diffFile, listFile) {
    await writeFile(listFile, withNewline(await readText(diffFile)), 'utf8');
}
async function listHunkSelection(inputRel, diffFile, hunkCount, tracked) {
    if (!tracked) {
        warn('untracked file: one hunk covers every added line; use the patch method to stage part of it');
    }
    out(`file: ${inputRel}`);
    out(`hunks: ${hunkCount}`);
    const listFile = join(dirname(diffFile), 'list.txt');
    await writeListing(diffFile, listFile);
    await listHunks(listFile);
}
async function applyHunkSelection(ctx, inputRel, selectors, opts, diffFile, patchFile) {
    const selection = await buildSelection(diffFile, selectors, opts.selectAll);
    await buildPatch(diffFile, selection, patchFile);
    if (opts.dryRun) {
        await checkPatch(patchFile, ctx);
        process.stdout.write(await readText(patchFile));
        return;
    }
    await applyPatch(patchFile, ctx);
    out(`staged ${await countHunks(patchFile)} hunk(s) from ${inputRel}`);
}
export async function stageHunks(ctx, rel, selectors, opts) {
    const inputRel = await resolveHunkPath(ctx, rel);
    const diffFile = join(ctx.tmpDir, 'diff.patch');
    const patchFile = join(ctx.tmpDir, 'selected.patch');
    const { tracked, hunkCount } = await prepareHunkDiff(ctx, inputRel, diffFile);
    if (opts.listOnly) {
        await listHunkSelection(inputRel, diffFile, hunkCount, tracked);
        return;
    }
    await applyHunkSelection(ctx, inputRel, selectors, opts, diffFile, patchFile);
}
async function resolveLinePath(ctx, rel) {
    const inputRel = await resolvePath(process.cwd(), ctx.repoRoot, rel);
    refuseLineSymlink(ctx.repoRoot, inputRel);
    return inputRel;
}
async function prepareLineDiff(ctx, inputRel, diffFile) {
    await makeDiff(ctx, inputRel, diffFile);
    await checkDiffShape(diffFile, inputRel);
    await warnModeChange(diffFile, inputRel);
    await warnBinary(diffFile, inputRel);
}
async function applyLineSelection(lineCtx, inputRel, lines, diffFile, patchFile) {
    const selection = await buildLineSelection(diffFile, lines);
    await buildLinePatch(lineCtx, selection, diffFile);
    if (lineCtx.dryRun) {
        await checkPatch(patchFile, lineCtx);
        process.stdout.write(await readText(patchFile));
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
    await applyLineSelection(lineCtx, inputRel, lines, diffFile, patchFile);
}
