import { lstat, readFile, readlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROG } from './config.js';
import { runGit } from './git.js';
import { die, emit, warn } from './output.js';
import { isTracked, refuseLineSymlink, resolvePath } from './paths.js';
import { isSensitivePath, redactDiff, reportSecretFiles } from './secrets.js';
function linesOf(text) {
    const lines = text.split('\n');
    if (lines.at(-1) === '')
        lines.pop();
    return lines;
}
function diffOptions(ctx) {
    return [
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        `--unified=${ctx.context}`,
        '--inter-hunk-context=0',
    ];
}
function labelFromDiff(lines) {
    const prefix = 'diff --git a/';
    const header = lines.find((line) => line.startsWith(prefix));
    if (header !== undefined) {
        const raw = header.slice(prefix.length);
        const marker = ' b/';
        const index = raw.lastIndexOf(marker);
        if (index > 0 && raw.slice(index + marker.length) === raw.slice(0, index)) {
            return raw.slice(0, index);
        }
    }
    const added = lines.find((line) => line.startsWith('+++ b/'));
    return added === undefined ? '' : added.slice('+++ b/'.length);
}
function labelOrInferred(lines, label) {
    return label === '' ? labelFromDiff(lines) : label;
}
async function isLink(repoRoot, rel) {
    try {
        const entry = await lstat(join(repoRoot, rel));
        return entry.isSymbolicLink();
    }
    catch {
        return false;
    }
}
async function writeSymlinkDiff(repoRoot, rel, diffFile) {
    const target = await readlink(join(repoRoot, rel));
    const lines = [
        `diff --git a/${rel} b/${rel}`,
        'new file mode 120000',
        '--- /dev/null',
        `+++ b/${rel}`,
        '@@ -0,0 +1 @@',
        `+${target}`,
        String.raw `\ No newline at end of file`,
    ];
    await writeFile(diffFile, `${lines.join('\n')}\n`);
}
async function writeGitDiff(ctx, rel, diffFile, tracked) {
    const options = diffOptions(ctx);
    const args = tracked
        ? ['diff', ...options, '--', rel]
        : ['diff', ...options, '--no-index', '--', '/dev/null', rel];
    const result = await runGit(args, ctx.repoRoot);
    if (tracked ? result.status !== 0 : result.status > 1)
        die(`git diff failed for '${rel}'`);
    await writeFile(diffFile, result.stdout);
}
export async function pathDiffToFile(ctx, rel, diffFile) {
    const tracked = await isTracked(ctx.repoRoot, rel);
    if (!tracked && (await isLink(ctx.repoRoot, rel))) {
        await writeSymlinkDiff(ctx.repoRoot, rel, diffFile);
        return false;
    }
    await writeGitDiff(ctx, rel, diffFile, tracked);
    return tracked;
}
export async function makeDiff(ctx, rel, diffFile) {
    const tracked = await pathDiffToFile(ctx, rel, diffFile);
    const text = await readFile(diffFile, 'utf8');
    if (text.length === 0)
        die(`no unstaged changes in '${rel}'`);
    return tracked;
}
export async function checkDiffShape(diffFile, rel = '') {
    const lines = linesOf(await readFile(diffFile, 'utf8'));
    const label = labelOrInferred(lines, rel);
    if (lines.some((line) => line.startsWith('deleted file mode '))) {
        die(`deleted file; stage it whole with: ${PROG} -- '${label}'`);
    }
    if (lines.some((line) => /^(?<kind>rename|copy) (?<direction>from|to) /.test(line))) {
        die(`rename or copy detected; stage the old and new paths together with ${PROG}`);
    }
}
export async function warnModeChange(diffFile, rel = '') {
    const lines = linesOf(await readFile(diffFile, 'utf8'));
    if (lines.some((line) => /^(?<kind>old mode|new mode) /.test(line))) {
        const label = labelOrInferred(lines, rel);
        warn(`mode change in '${label}' is left unstaged; stage it separately`);
    }
}
export async function warnBinary(diffFile, label = '') {
    const lines = linesOf(await readFile(diffFile, 'utf8'));
    if (lines.some((line) => /^(?<kind>Binary files |GIT binary patch)/.test(line))) {
        const inferred = labelOrInferred(lines, label);
        warn(`binary file '${inferred}'; stage it in its own commit`);
    }
}
export async function listHunks(diffFile) {
    const lines = linesOf(await readFile(diffFile, 'utf8'));
    const numbered = [];
    let count = 0;
    for (const line of lines) {
        if (line.startsWith('@@')) {
            count += 1;
            numbered.push(`hunk ${count}: ${line}`);
        }
        else if (count > 0) {
            numbered.push(`  ${line}`);
        }
    }
    emit(numbered);
}
export async function listNumberedLines(ctx, rel, diffFile) {
    emit([`file: ${rel}`]);
    if (isSensitivePath(rel)) {
        emit(['lines: withheld (secret-bearing path)']);
        return;
    }
    const text = await readFile(diffFile, 'utf8');
    const count = text.split('\n').length - 1;
    emit([`lines: ${count}`]);
    const redacted = redactDiff(text);
    const numbered = linesOf(redacted).map((line, index) => `${String(index + 1).padStart(3, ' ')}  ${line}`);
    emit(numbered);
}
export async function listLines(ctx, input, diffFile, cwd = process.cwd()) {
    const rel = await resolvePath(cwd, ctx.repoRoot, input);
    refuseLineSymlink(ctx.repoRoot, rel);
    reportSecretFiles(ctx.repoRoot, [rel]);
    await pathDiffToFile(ctx, rel, diffFile);
    const text = await readFile(diffFile, 'utf8');
    if (text.length === 0)
        die(`no unstaged changes in '${rel}'`);
    await listNumberedLines(ctx, rel, diffFile);
}
