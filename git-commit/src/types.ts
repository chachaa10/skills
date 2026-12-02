export interface CommandResult {
  stdout: string;
  stderr: string;
  status: number;
}

export interface RunOptions {
  cwd: string;
  env?: Record<string, string | undefined>;
}

export type CliRunner = (args: readonly string[], options: RunOptions) => Promise<CommandResult>;

export interface RunContext {
  repoRoot: string;
  tmpDir: string;
  context: number;
  dryRun: boolean;
  list: boolean;
  staged: boolean;
}

export type Selection = number[];

export interface LineRange {
  start: number;
  end: number;
}

export type LineSelection = LineRange[];

export interface SecretPatterns {
  secretRe: RegExp;
  redactRe: RegExp;
}
