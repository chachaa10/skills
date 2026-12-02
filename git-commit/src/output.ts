import { PROG } from './config.ts';

export class DieError extends Error {
  readonly details: string;

  constructor(message: string) {
    super(`${PROG}: error: ${message}`);
    this.name = 'DieError';
    this.details = message;
  }
}

export function die(message: string): never {
  throw new DieError(message);
}

export function warn(message: string): void {
  process.stderr.write(`${PROG}: warning: ${message}\n`);
}

export function out(message: string): void {
  process.stdout.write(`${message}\n`);
}

export function emit(lines: readonly string[]): void {
  if (lines.length > 0) process.stdout.write(`${lines.join('\n')}\n`);
}
