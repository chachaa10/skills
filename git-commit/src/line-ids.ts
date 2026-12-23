import { createHash } from 'node:crypto';

import { LINE_ID_LENGTH } from './config.ts';
import { die } from './output.ts';

const ID_PATTERN = /^[0-9a-f]{8}(?:#[0-9]+)?$/;

export function isChangedDiffLine(line: string): boolean {
  return (
    (line.startsWith('+') || line.startsWith('-')) &&
    !line.startsWith('+++ ') &&
    !line.startsWith('--- ')
  );
}

export function isLineId(selector: string): boolean {
  return ID_PATTERN.test(selector);
}

export function assignLineIds(lines: readonly string[]): string[] {
  const counts = new Map<string, number>();
  return lines.map((line) => {
    if (!isChangedDiffLine(line)) return '';
    const base = createHash('sha256').update(line).digest('hex').slice(0, LINE_ID_LENGTH);
    const count = (counts.get(base) ?? 0) + 1;
    counts.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  });
}

export function resolveLineIds(lines: readonly string[], selectors: readonly string[]): number[] {
  const ids = assignLineIds(lines);
  const positions: number[] = [];
  for (const selector of selectors) {
    if (isLineId(selector)) {
      const matches = ids.flatMap((id, index) => (id === selector ? [index + 1] : []));
      if (matches.length === 0) {
        die(`line id '${selector}' is not in the current diff; run --list --lines`);
      }
      positions.push(...matches);
    }
  }
  return positions;
}
