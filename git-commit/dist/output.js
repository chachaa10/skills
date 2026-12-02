import { PROG } from './config.js';
export class DieError extends Error {
    details;
    constructor(message) {
        super(`${PROG}: error: ${message}`);
        this.name = 'DieError';
        this.details = message;
    }
}
export function die(message) {
    throw new DieError(message);
}
export function warn(message) {
    process.stderr.write(`${PROG}: warning: ${message}\n`);
}
export function out(message) {
    process.stdout.write(`${message}\n`);
}
export function emit(lines) {
    if (lines.length > 0)
        process.stdout.write(`${lines.join('\n')}\n`);
}
