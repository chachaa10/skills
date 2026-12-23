import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathDiffToFile } from './diff.js';
import { repoRoot, runGit } from './git.js';
import { out } from './output.js';
import { makeTempDir } from './temp.js';
const DIFF_OPTIONS = [
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--src-prefix=a/',
    '--dst-prefix=b/',
];
function splitNames(text) {
    const lines = text.split('\n');
    if (lines.at(-1) === '')
        lines.pop();
    return lines.filter((line) => line.length > 0);
}
async function sortedUnique(groups) {
    const input = groups
        .flat()
        .filter((line) => line.length > 0)
        .join('\n');
    if (input === '')
        return [];
    const child = spawn('sort', ['-u'], { stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdin.end(input);
    const chunks = [];
    child.stdout.setEncoding('utf8');
    for await (const chunk of child.stdout)
        chunks.push(String(chunk));
    await once(child, 'close');
    return splitNames(chunks.join(''));
}
function reviewContext(root, tmpDir) {
    return { repoRoot: root, tmpDir, context: 0, dryRun: false, list: false, staged: false };
}
async function readNames(root, args) {
    const result = await runGit(args, root);
    return splitNames(result.stdout);
}
async function readReviewPaths(root) {
    const [cached, unstaged, untracked] = await Promise.all([
        readNames(root, ['diff', '--cached', '--name-only']),
        readNames(root, ['diff', '--name-only']),
        readNames(root, ['ls-files', '--others', '--exclude-standard']),
    ]);
    return { paths: await sortedUnique([cached, unstaged, untracked]), untracked };
}
async function writeReviewDiff(root, file, stagedOnly) {
    const args = ['diff', ...(stagedOnly ? ['--cached'] : []), ...DIFF_OPTIONS];
    const result = await runGit(args, root);
    await writeFile(file, result.stdout);
}
async function showReviewDiffFile(file, title, noun) {
    out(title);
    const text = await readFile(file, 'utf8');
    if (text.length === 0) {
        out(`no ${noun}`);
        return;
    }
    process.stdout.write(text);
}
async function reviewStatus(root) {
    out('status:');
    const result = await runGit(['status', '--short', '--untracked-files=all'], root);
    process.stdout.write(result.stdout);
    out('');
}
async function showUntrackedFile(root, ctx, diffFile, rel) {
    out(`${rel}:`);
    await pathDiffToFile(ctx, rel, diffFile);
    const text = await readFile(diffFile, 'utf8');
    if (text.length > 0)
        process.stdout.write(text);
}
async function showUntrackedFiles(root, tmpDir, paths) {
    out('');
    out('untracked files:');
    if (paths.length === 0) {
        out('no untracked files');
        return;
    }
    const diffFile = join(tmpDir, 'untracked.patch');
    const ctx = reviewContext(root, tmpDir);
    for (const rel of paths)
        await showUntrackedFile(root, ctx, diffFile, rel);
}
async function showStagedAndUnstagedDiffs(root, diffFile) {
    await writeReviewDiff(root, diffFile, true);
    await showReviewDiffFile(diffFile, 'staged diff:', 'staged changes');
    out('');
    await writeReviewDiff(root, diffFile, false);
    await showReviewDiffFile(diffFile, 'unstaged diff:', 'unstaged changes');
}
async function showStagedReview(root, tmpDir) {
    const diffFile = join(tmpDir, 'review.patch');
    await writeReviewDiff(root, diffFile, true);
    await showReviewDiffFile(diffFile, 'staged diff:', 'staged changes');
}
async function showFullReview(root, tmpDir) {
    const { untracked } = await readReviewPaths(root);
    await reviewStatus(root);
    const diffFile = join(tmpDir, 'review.patch');
    await showStagedAndUnstagedDiffs(root, diffFile);
    await showUntrackedFiles(root, tmpDir, untracked);
}
export async function showReviewDiff(cwd) {
    const root = await repoRoot(cwd);
    const temp = await makeTempDir();
    try {
        await showStagedReview(root, temp.dir);
    }
    finally {
        await temp.cleanup();
    }
}
export async function reviewChanges(cwd) {
    const root = await repoRoot(cwd);
    const temp = await makeTempDir();
    try {
        await showFullReview(root, temp.dir);
    }
    finally {
        await temp.cleanup();
    }
}
