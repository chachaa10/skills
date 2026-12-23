import { createHash } from 'node:crypto';
import { LINE_ID_LENGTH } from './config.js';
import { die } from './output.js';
const ID_PATTERN = /^[0-9a-f]{8}(?:#[0-9]+)?$/;
export function isChangedDiffLine(line) {
    return ((line.startsWith('+') || line.startsWith('-')) &&
        !line.startsWith('+++ ') &&
        !line.startsWith('--- '));
}
export function isLineId(selector) {
    return ID_PATTERN.test(selector);
}
export function assignLineIds(lines) {
    const counts = new Map();
    return lines.map((line) => {
        if (!isChangedDiffLine(line))
            return '';
        const base = createHash('sha256').update(line).digest('hex').slice(0, LINE_ID_LENGTH);
        const count = (counts.get(base) ?? 0) + 1;
        counts.set(base, count);
        return count === 1 ? base : `${base}#${count}`;
    });
}
export function resolveLineIds(lines, selectors) {
    const ids = assignLineIds(lines);
    const positions = [];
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
