import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gitStatus, repoRoot } from './git.js';
import { isLineId, resolveLineIds } from './line-ids.js';
import { die } from './output.js';
const HUNK_HEADER = '@@';
const MODE_PREFIXES = ['old mode ', 'new mode '];
const RANGE_RE = /^(?<start>[0-9]+)-(?<end>[0-9]+)$/;
const NUMBER_RE = /^(?<value>[0-9]+)$/;
function splitLines(text) {
    if (text.length === 0)
        return [];
    const lines = text.split('\n');
    if (lines.at(-1) === '')
        lines.pop();
    return lines;
}
function applyOptions(context) {
    const options = ['--cached', '--recount'];
    if (context === 0)
        options.push('--unidiff-zero');
    return options;
}
function rangeParts(selector) {
    const match = RANGE_RE.exec(selector);
    if (match === null)
        return undefined;
    const { start = '', end = '' } = match.groups ?? {};
    return { start: Number(start), end: Number(end) };
}
function numberValue(selector) {
    const match = NUMBER_RE.exec(selector);
    if (match === null)
        return undefined;
    return Number(match.groups?.value ?? '');
}
function allSelection(hunkCount) {
    const selection = [];
    for (let hunk = 1; hunk <= hunkCount; hunk += 1)
        selection.push(hunk);
    return selection;
}
function addHunk(selection, seen, hunk, hunkCount) {
    if (hunk > hunkCount)
        die(`hunk ${hunk} is out of range (1-${hunkCount})`);
    if (seen.has(hunk))
        return;
    seen.add(hunk);
    selection.push(hunk);
}
function addSelector(selection, seen, selector, hunkCount) {
    const range = rangeParts(selector);
    if (range !== undefined) {
        if (range.start < 1 || range.end < range.start)
            die(`invalid hunk range '${selector}'`);
        for (let hunk = range.start; hunk <= range.end; hunk += 1) {
            addHunk(selection, seen, hunk, hunkCount);
        }
        return;
    }
    const value = numberValue(selector);
    if (value === undefined)
        die(`invalid hunk selector '${selector}'; use N or N-M`);
    if (value < 1 || value > hunkCount)
        die(`hunk ${selector} is out of range (1-${hunkCount})`);
    addHunk(selection, seen, value, hunkCount);
}
function parseLineRange(selector, total) {
    const range = rangeParts(selector);
    const value = range === undefined ? numberValue(selector) : undefined;
    if (range === undefined && value === undefined) {
        die(`invalid line selector '${selector}'; use N or N-M`);
    }
    const start = range?.start ?? value ?? 0;
    const end = range?.end ?? start;
    if (start < 1 || end < start || end > total) {
        die(`line range '${selector}' is out of range (1-${total})`);
    }
    return { start, end };
}
function wantedLine(lines, nr) {
    return lines.some((range) => nr >= range.start && nr <= range.end);
}
function appendHeader(state, patchLines, line, nr, lines) {
    state.inHunk = true;
    state.header = line;
    state.headerShown = wantedLine(lines, nr);
    if (state.headerShown)
        patchLines.push(line);
}
function appendSelected(state, patchLines, line) {
    if (!state.headerShown) {
        patchLines.push(state.header);
        state.headerShown = true;
    }
    patchLines.push(line);
}
function updateLinePatchState(state, patchLines, line, nr, lines) {
    if (!state.inHunk && !line.startsWith(HUNK_HEADER)) {
        patchLines.push(line);
        return;
    }
    if (line.startsWith(HUNK_HEADER)) {
        appendHeader(state, patchLines, line, nr, lines);
        return;
    }
    if (wantedLine(lines, nr))
        appendSelected(state, patchLines, line);
}
function linePatchLines(rawLines, lines) {
    const patchLines = [];
    const state = { header: '', headerShown: false, inHunk: false };
    rawLines.forEach((line, index) => {
        updateLinePatchState(state, patchLines, line, index + 1, lines);
    });
    return patchLines;
}
function isChangedLine(line) {
    return ((line.startsWith('+') || line.startsWith('-')) &&
        !line.startsWith('--- ') &&
        !line.startsWith('+++ '));
}
function hasChangedLine(patchLines) {
    let inHunk = false;
    let changed = false;
    patchLines.forEach((line) => {
        if (line.startsWith(HUNK_HEADER)) {
            inHunk = true;
            return;
        }
        if (inHunk && isChangedLine(line))
            changed = true;
    });
    return changed;
}
function validateLinePatch(patchLines) {
    if (!patchLines.some((line) => line.startsWith(HUNK_HEADER))) {
        die('no hunk lines selected; use the numbers printed by --list --lines');
    }
    if (!hasChangedLine(patchLines)) {
        die('no changed lines selected; use the numbers printed by --list --lines');
    }
}
function hunkPatchLines(rawLines, hunks) {
    const wanted = new Set(hunks);
    const patchLines = [];
    let hunk = 0;
    rawLines.forEach((line) => {
        if (hunk === 0 && MODE_PREFIXES.some((prefix) => line.startsWith(prefix)))
            return;
        if (line.startsWith(HUNK_HEADER))
            hunk += 1;
        if (hunk === 0) {
            patchLines.push(line);
            return;
        }
        if (wanted.has(hunk))
            patchLines.push(line);
    });
    return patchLines;
}
async function readLines(file) {
    return splitLines(await readFile(file, 'utf8'));
}
function countHunks(lines) {
    return lines.filter((line) => line.startsWith(HUNK_HEADER)).length;
}
export async function buildSelection(diffFile, selectors, selectAll = selectors.length === 0) {
    const hunkCount = countHunks(await readLines(diffFile));
    if (selectAll)
        return allSelection(hunkCount);
    if (selectors.length === 0) {
        die('no hunks selected; pass hunk numbers or --all (use --list to see them)');
    }
    const selection = [];
    const seen = new Set();
    selectors.forEach((selector) => {
        addSelector(selection, seen, selector, hunkCount);
    });
    return selection;
}
export async function buildLineSelection(diffFile, selectors) {
    if (selectors.length === 0) {
        die('no line ranges selected; pass patch line numbers or use --list --lines');
    }
    const rawLines = splitLines(await readFile(diffFile, 'utf8'));
    const total = rawLines.length;
    const selection = [];
    selectors.forEach((selector) => {
        if (!isLineId(selector))
            selection.push(parseLineRange(selector, total));
    });
    for (const position of resolveLineIds(rawLines, selectors)) {
        selection.push({ start: position, end: position });
    }
    return selection;
}
export async function buildLinePatch(ctx, lines, diffFile) {
    const patchLines = linePatchLines(await readLines(diffFile), lines);
    const patchText = patchLines.length > 0 ? `${patchLines.join('\n')}\n` : '';
    await writeFile(join(ctx.tmpDir, 'selected.patch'), patchText, 'utf8');
    validateLinePatch(patchLines);
}
export async function buildPatch(diffFile, hunks, patchFile = join(dirname(diffFile), 'selected.patch')) {
    const patchLines = hunkPatchLines(await readLines(diffFile), hunks);
    const patchText = patchLines.length > 0 ? `${patchLines.join('\n')}\n` : '';
    await writeFile(patchFile, patchText, 'utf8');
    if (patchText.length === 0 || !patchLines.some((line) => line.startsWith(HUNK_HEADER))) {
        die('internal error: selected patch is empty');
    }
}
export async function checkPatch(patchFile, ctx) {
    const root = ctx?.repoRoot ?? (await repoRoot(process.cwd()));
    const options = ctx ? applyOptions(ctx.context) : ['--cached', '--recount', '--unidiff-zero'];
    const result = await gitStatus(['apply', ...options, '--check', patchFile], root);
    if (result.status !== 0)
        die('the selected hunks do not apply cleanly to the index');
}
export async function applyPatch(patchFile, ctx) {
    await checkPatch(patchFile, ctx);
    const result = await gitStatus(['apply', ...applyOptions(ctx.context), patchFile], ctx.repoRoot);
    if (result.status !== 0)
        die('git apply failed');
}
