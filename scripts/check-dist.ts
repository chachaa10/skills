import { execFile } from 'node:child_process';
import { error, log, warn } from 'node:console';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import process from 'node:process';

const distRoot = 'git-commit/dist';
const builtFiles: string[] = [];

function git(args: string[]): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    execFile('git', args, { cwd: process.cwd(), encoding: 'utf8' }, (failure, stdout) => {
      if (failure === null) {
        resolve(stdout);
      } else {
        reject(new Error(failure instanceof Error ? failure.message : 'git command failed'));
      }
    });
  });
}

async function walk(directory: string): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(full);
    } else if (entry.isFile()) {
      builtFiles.push(relative(process.cwd(), full).replaceAll('\\', '/'));
    }
  }
}

await walk(distRoot);
builtFiles.sort();

const trackedOutput = await git(['ls-tree', '-r', '--name-only', 'HEAD', '--', distRoot]);
const tracked = trackedOutput.split('\n').filter((file) => file.length > 0);

if (tracked.length === 0 && process.env.CI !== 'true') {
  warn('dist is not committed yet; local freshness check skipped');
  process.exit(0);
}

const failures: string[] = [];
for (const file of builtFiles) {
  let committed = '';
  let present = true;
  try {
    committed = await git(['show', `HEAD:${file}`]);
  } catch {
    present = false;
  }
  if (present) {
    const current = await readFile(file, 'utf8');
    if (committed !== current) {
      failures.push(`${file}: stale build output`);
    }
  } else {
    failures.push(`${file}: missing from HEAD`);
  }
}

for (const file of tracked) {
  if (!builtFiles.includes(file)) {
    failures.push(`${file}: missing from build`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) error(failure);
  process.exitCode = 1;
} else {
  log('dist matches HEAD');
}
