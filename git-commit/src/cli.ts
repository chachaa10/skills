import { join } from 'node:path';

import { PROG } from './config.ts';
import { listLines } from './diff.ts';
import { repoRoot } from './git.ts';
import { checkSubject } from './message.ts';
import { die } from './output.ts';
import { reviewChanges, showReviewDiff } from './review.ts';
import { stageHunks, stageLines, stagePaths } from './stage.ts';
import { makeTempDir } from './temp.ts';
import type { RunContext } from './types.ts';

interface Flags {
  contextText: string;
  list: boolean;
  all: boolean;
  hunks: boolean;
  paths: boolean;
  lines: boolean;
  dryRun: boolean;
  review: boolean;
  staged: boolean;
  checkMessage?: string;
  positional: string[];
}

interface ParseResult {
  flags: Flags;
  help: boolean;
}

type BooleanFlag = 'list' | 'all' | 'hunks' | 'paths' | 'lines' | 'dryRun' | 'review' | 'staged';

type ConsumeResult = number | 'end' | 'help';

const BOOLEAN_FLAGS = new Map<string, BooleanFlag>([
  ['-l', 'list'],
  ['--list', 'list'],
  ['-a', 'all'],
  ['--all', 'all'],
  ['-H', 'hunks'],
  ['--hunks', 'hunks'],
  ['-P', 'paths'],
  ['--paths', 'paths'],
  ['--lines', 'lines'],
  ['-n', 'dryRun'],
  ['--dry-run', 'dryRun'],
  ['-r', 'review'],
  ['--review', 'review'],
  ['--staged', 'staged'],
]);

function writeStream(stream: NodeJS.WriteStream, text: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    stream.write(text, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function writeStdout(text: string): Promise<void> {
  return writeStream(process.stdout, text);
}

function writeStderr(text: string): Promise<void> {
  return writeStream(process.stderr, text);
}

const USAGE_TEXT = `Usage: ${PROG} [options] <path>...\n       ${PROG} --list <file>\n       ${PROG} --hunks <file> [hunk...]\n       ${PROG} --list --lines <file>\n       ${PROG} --lines <file> ID...\n       ${PROG} --check-message <subject>\n\nStage paths whole, like git add, selected hunks of one file, or selected\npatch-file line ranges of one file. Check a proposed commit subject before\ncommitting it.\n\nWithout selectors, each path is staged whole, including content, mode,\ndeletion, rename, binary, and symlink changes. With numeric selectors after\none file, only those hunks are staged; with --lines and stable line IDs or\nnumeric patch-line selectors, only those lines are staged. Stage other whole\npaths in a separate call. Mode changes stay unstaged. Symlinks are always\nstaged whole. Directories and submodule paths are refused; pass files or use\nplain git add.\n\nOptions:\n  -l, --list          List hunks of one file and exit.\n  -a, --all           Stage every hunk of one file (content only).\n  -H, --hunks         Force hunk mode: <file> [hunk...].\n      --lines         Line mode: with --list, show numbered patch lines with\n                      stable IDs; otherwise stage lines by ID or N-M. Uses a\n                      zero-context diff and applies to the index only.\n  -P, --paths         Force whole-path mode: <path>...\n  -c, --context N     Context lines per hunk (default: 0).\n  -n, --dry-run       Print what would be staged; change nothing.\n  -r, --review        Read-only: print status and diffs; stage nothing.\n      --staged        With --review, show only the index diff.\n      --check-message Check one commit subject: 72 characters or fewer, no\n                      'and'; exits non-zero with a reason on failure.\n  -h, --help          Show this help.\n\nExamples:\n  ${PROG} src/cart.js                 stage the whole file\n  ${PROG} src/a.js src/b.js           stage both whole\n  ${PROG} src/cart.js 1 3             stage hunks 1 and 3\n  ${PROG} --list src/cart.js          show hunks\n  ${PROG} --review                    inspect all changes\n  ${PROG} --review --staged           inspect only the index\n  ${PROG} --all src/cart.js           all hunks, content only\n  ${PROG} old.js new.js               stage a move\n  ${PROG} --list --lines src/cart.js  show patch lines and stable IDs\n  ${PROG} --lines src/cart.js 7 10    stage patch lines 7 and 10\n  ${PROG} --lines src/cart.js 3f9a1c02 stage lines by stable ID\n  ${PROG} --check-message 'fix(api): return 404 for missing users'\n\nStable IDs are 8-character hashes of changed diff lines, printed by\n'--list --lines' beside their current patch position. Unlike position\nnumbers, they stay valid after other lines or hunks are staged, so you do\nnot have to re-list before each commit. Numeric positions still refer to the\ncurrent zero-context patch and shift after every staging change; re-run\n--list --lines when using numbers. --lines cannot be combined with --context,\n--hunks, --all, --paths, or --review. Identical duplicate lines get #2, #3\nsuffixes in patch order.\n`;

export function usageText(): string {
  return USAGE_TEXT;
}
function createFlags(): Flags {
  return {
    contextText: '0',
    list: false,
    all: false,
    hunks: false,
    paths: false,
    lines: false,
    dryRun: false,
    review: false,
    staged: false,
    positional: [],
  };
}
function appendAllPositionals(argv: readonly string[], index: number, flags: Flags): ConsumeResult {
  flags.positional.push(...argv.slice(index + 1));
  return 'end';
}
function consumeContext(argv: readonly string[], index: number, flags: Flags, arg: string): number {
  if (index + 1 >= argv.length) die(`${arg} requires a value`);
  flags.contextText = argv[index + 1];
  return index + 1;
}
function setContext(flags: Flags, text: string, index: number): number {
  flags.contextText = text;
  return index;
}
function setBooleanFlag(flags: Flags, flag: BooleanFlag, index: number): number {
  flags[flag] = true;
  return index;
}
function appendPositional(flags: Flags, arg: string, index: number): number {
  if (arg.startsWith('-')) die(`unknown option '${arg}' (see --help)`);
  flags.positional.push(arg);
  return index;
}
function consumeCheckMessage(argv: readonly string[], index: number, flags: Flags): number {
  if (index + 1 >= argv.length) die('--check-message requires a subject');
  flags.checkMessage = argv[index + 1];
  return index + 1;
}
function consumeArg(argv: readonly string[], index: number, flags: Flags): ConsumeResult {
  const arg = argv[index];
  if (arg === '--') return appendAllPositionals(argv, index, flags);
  if (arg === '-h' || arg === '--help') return 'help';
  if (arg === '-c' || arg === '--context') return consumeContext(argv, index, flags, arg);
  if (arg === '--check-message') return consumeCheckMessage(argv, index, flags);
  if (arg.startsWith('--context=')) return setContext(flags, arg.slice('--context='.length), index);
  const flag = BOOLEAN_FLAGS.get(arg);
  if (flag !== undefined) return setBooleanFlag(flags, flag, index);
  return appendPositional(flags, arg, index);
}
function parseArgs(argv: readonly string[]): ParseResult {
  const flags = createFlags();
  for (let index = 0; index < argv.length; index += 1) {
    const next = consumeArg(argv, index, flags);
    if (next === 'help') return { flags, help: true };
    if (next === 'end') break;
    index = next;
  }
  return { flags, help: false };
}
function parseContext(text: string): number {
  if (!/^[0-9]+$/.test(text)) die('context must be a non-negative integer');
  return Number(text);
}
function isNumericSelector(arg: string): boolean {
  return /^[0-9]+(?:-[0-9]+)?$/.test(arg);
}

async function listMode(ctx: RunContext, flags: Flags, input: string): Promise<void> {
  if (flags.positional.length !== 1) {
    die('cannot combine --list --lines with extra paths or numbers');
  }
  if (flags.hunks || flags.all || flags.paths) {
    die('cannot combine --list --lines with --hunks, --all, or --paths');
  }
  if (ctx.context !== 0) die('cannot combine --lines with --context');
  await listLines(ctx, input, join(ctx.tmpDir, 'diff.patch'));
}

async function listHunksMode(ctx: RunContext, flags: Flags, input: string): Promise<void> {
  if (flags.positional.length !== 1) {
    die('cannot combine --list with extra paths or hunk numbers');
  }
  await stageHunks(ctx, input, [], { listOnly: true, selectAll: false, dryRun: flags.dryRun });
}

async function allHunksMode(ctx: RunContext, flags: Flags, input: string): Promise<void> {
  if (flags.positional.length !== 1) {
    die('cannot combine --all with extra paths; pass bare paths to stage whole files');
  }
  await stageHunks(ctx, input, [], { listOnly: false, selectAll: true, dryRun: flags.dryRun });
}

async function stageLinesMode(
  ctx: RunContext,
  input: string,
  rest: readonly string[],
): Promise<void> {
  if (rest.length === 0) {
    die('no line ranges selected; pass patch line numbers (use --list --lines to see them)');
  }
  await stageLines(ctx, input, rest);
}

async function stageHunksMode(
  ctx: RunContext,
  flags: Flags,
  input: string,
  rest: readonly string[],
): Promise<void> {
  if (rest.length === 0) {
    die('no hunks selected; pass hunk numbers or --all (use --list to see them)');
  }
  await stageHunks(ctx, input, rest, { listOnly: false, selectAll: false, dryRun: flags.dryRun });
}

async function remainingModes(
  ctx: RunContext,
  flags: Flags,
  input: string,
  rest: readonly string[],
): Promise<void> {
  const hunkMode = flags.hunks || (rest.length > 0 && rest.every((arg) => isNumericSelector(arg)));
  if (flags.lines) return stageLinesMode(ctx, input, rest);
  if (hunkMode) return stageHunksMode(ctx, flags, input, rest);
  await stagePaths(ctx, flags.positional);
}

async function dispatch(ctx: RunContext, flags: Flags): Promise<void> {
  const [input, ...rest] = flags.positional;
  if (flags.list && flags.lines) return listMode(ctx, flags, input);
  if (flags.list) return listHunksMode(ctx, flags, input);
  if (flags.all) return allHunksMode(ctx, flags, input);
  if (flags.paths) return stagePaths(ctx, flags.positional);
  await remainingModes(ctx, flags, input, rest);
}

function validateReview(flags: Flags): void {
  if (flags.positional.length > 0) die('--review takes no paths');
  if (flags.dryRun || flags.list || flags.all) {
    die('cannot combine --review with staging options');
  }
  if (flags.hunks || flags.paths || flags.contextText !== '0' || flags.lines) {
    die('cannot combine --review with staging options');
  }
}

async function withTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const temp = await makeTempDir();
  try {
    return await fn(temp.dir);
  } finally {
    await temp.cleanup();
  }
}

async function runReview(flags: Flags, cwd: string): Promise<number> {
  validateReview(flags);
  await repoRoot(cwd);
  await withTemp(async () => {
    await (flags.staged ? showReviewDiff(cwd) : reviewChanges(cwd));
  });
  return 0;
}

function validateLineMode(flags: Flags, context: number): void {
  if (context !== 0) die('cannot combine --lines with --context');
  if (flags.hunks || flags.all || flags.paths) {
    die('cannot combine --lines with --hunks, --all, or --paths');
  }
}

function validateModes(flags: Flags, context: number): void {
  if (flags.lines && !flags.list) validateLineMode(flags, context);
  if (flags.paths && (flags.list || flags.all || flags.hunks)) {
    die('cannot combine --paths with --list, --all, or --hunks');
  }
}

function createContext(root: string, dir: string, flags: Flags, context: number): RunContext {
  return {
    repoRoot: root,
    tmpDir: dir,
    context,
    dryRun: flags.dryRun,
    list: flags.list,
    staged: flags.staged,
  };
}

async function requirePath(flags: Flags): Promise<void> {
  if (flags.positional.length > 0) return;
  await writeStderr(usageText());
  die('missing path');
}

async function showHelp(): Promise<number> {
  await writeStdout(usageText());
  return 0;
}

async function runNormal(flags: Flags, cwd: string): Promise<number> {
  if (flags.staged) die('--staged requires --review');
  await requirePath(flags);
  const context = parseContext(flags.contextText);
  validateModes(flags, context);
  const root = await repoRoot(cwd);
  await withTemp(async (dir) => {
    await dispatch(createContext(root, dir, flags, context), flags);
  });
  return 0;
}

function execute(argv: readonly string[], cwd: string): Promise<number> {
  const { flags, help } = parseArgs(argv);
  if (help) return showHelp();
  if (flags.checkMessage !== undefined) {
    return Promise.resolve(checkSubject(flags.checkMessage));
  }
  if (flags.review) return runReview(flags, cwd);
  return runNormal(flags, cwd);
}

function formatError(error: unknown): string {
  const prefix = `${PROG}: error: `;
  const raw =
    typeof error === 'object' && error !== null && 'message' in error
      ? String(error.message)
      : String(error);
  const message = raw.startsWith(prefix) ? raw : `${prefix}${raw}`;
  return message.endsWith('\n') ? message : `${message}\n`;
}

export async function run(argv: readonly string[], cwd: string): Promise<number> {
  try {
    return await execute(argv, cwd);
  } catch (error) {
    await writeStderr(formatError(error));
    return 1;
  }
}
