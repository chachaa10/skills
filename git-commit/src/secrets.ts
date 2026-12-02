import { execFileSync as execGit } from 'node:child_process';
import { lstatSync as stat, readFileSync as read, realpathSync as real } from 'node:fs';
import { join } from 'node:path';

import {
  CONTENT_MAX_BYTES,
  CONTENT_SIGNATURES,
  SECRET_LABELS,
  SECRET_RE,
  splitSignature,
} from './config.ts';
import { die, out, warn } from './output.ts';

const POSIX_CLASSES = new Map(
  String.raw`alnum=A-Za-z0-9|alpha=A-Za-z|blank= \t|digit=0-9|lower=a-z|space= \t\n\r\f\v|upper=A-Z|word=A-Za-z0-9_|xdigit=0-9A-Fa-f`
    .split('|')
    .map((pair) => {
      const separator = pair.indexOf('=');
      return [pair.slice(0, separator), pair.slice(separator + 1)] as const;
    }),
);
const SKIP_RE = /^(?:diff |index |@@|--- |\+\+\+ |Binary files )/;
const HINT_RE = /(?:auth|credential|token|secret|password|passwd|pwd|api[_-]?key|bearer)/;
const HAS_SEPARATOR_RE = /[=:]/;
const SPLIT_RE = /[^A-Za-z0-9_+/=-]+/g;
const PLACEHOLDER_RE = /example|placeholder|dummy|fake|sample|your|changeme|xxxx|\$\{|\{\{|</;
const CREDENTIAL_DSN_RE = /^.*:\/\/[^:/@ \t\n\r\f\v]*:(?<password>[^@ \t\n\r\f\v]*)@.*$/;
const CREDENTIAL_PARAM_RE = /^.*[?&](?:password|pwd)=(?<password>[^& \t\n\r\f\v]+).*$/;
const CREDENTIAL_NAMES = new Set(
  'example|sample|placeholder|changeme|password|passwd|secret|test|testing|dummy|fake|root|admin|postgres|mysql|redis|abc123|hunter2'.split(
    '|',
  ),
);
const PLACEHOLDER_WORDS =
  'example|placeholder|dummy|fake|sample|test|your|changeme|xxxx|${|{{|<'.split('|');
const SECRET_SUFFIXES = ['.example', '.sample', '.template'];
const KEY_EXTENSIONS = /\.(?:pem|key|ppk|p12|pfx|jks|keystore)$/;
const PRIVATE_KEY_NAMES = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?$/;
const PUBLIC_KEY_NAMES = /^id_(?:rsa|dsa|ecdsa|ed25519)\.pub$/;
const SERVICE_JSON = /(?:service-account|service_account)\.json$/;
const SPECIAL_NAMES = new Set(
  '.npmrc|.pypirc|.netrc|_netrc|.git-credentials|.htpasswd|.htpasswds'.split('|'),
);
interface InspectedContent {
  readonly absolute: string;
  readonly skip?: string;
  readonly lines?: readonly string[];
}
function posixClass(whole: string, name: string, bracketed: boolean): string {
  const contents = POSIX_CLASSES.get(name);
  if (contents === undefined) return whole;
  return bracketed ? `[${contents}]` : contents;
}
function translateEre(pattern: string): string {
  return pattern
    .replaceAll(/\[\[:(?<name>\w+):\]\]/g, (whole, name: string) => posixClass(whole, name, true))
    .replaceAll(/\[:(?<name>\w+):\]/g, (whole, name: string) => posixClass(whole, name, false));
}
function signatureRegex(entry: string, flags = ''): RegExp {
  return new RegExp(translateEre(splitSignature(entry).pattern), flags);
}
const REDACT_RE = new RegExp(
  [
    SECRET_RE.source,
    ...CONTENT_SIGNATURES.map((entry) => translateEre(splitSignature(entry).pattern)),
  ].join('|'),
  'i',
);
const LINE_SECRET_RE = new RegExp(SECRET_RE.source, SECRET_RE.flags);
function linesOf(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
function currentRepoRoot(): string {
  try {
    const raw = execGit('git', ['rev-parse', '--show-toplevel'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return real(raw.replace(/(?:\r?\n)+$/, ''));
  } catch {
    return die('not a git repository');
  }
}
function repeatedRun(value: string): boolean {
  let run = 0;
  let previous = '';
  for (const char of value) {
    if (char === previous) {
      run += 1;
      if (run >= 8) return true;
    } else {
      run = 1;
      previous = char;
    }
  }
  return false;
}
function heuristicPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_RE.test(lower) || repeatedRun(lower);
}
function looksSecret(token: string, inContext: boolean): boolean {
  const lower = token.toLowerCase();
  if (!/[a-z]/.test(lower) || !/[0-9]/.test(lower)) return false;
  if (heuristicPlaceholder(token)) return false;
  return lower.length >= 32 || (inContext && lower.length >= 12);
}
function firstMatch(line: string, regex: RegExp): string {
  return regex.exec(line)?.[0] ?? '';
}
function pathInfo(absolute: string): ReturnType<typeof stat> | undefined {
  try {
    return stat(absolute);
  } catch {
    return undefined;
  }
}
function readTextOrEmpty(absolute: string): string {
  try {
    return read(absolute, 'utf8');
  } catch {
    return '';
  }
}
function hasSearchableContent(bytes: Uint8Array): boolean {
  return bytes.length > 0 && !bytes.includes(0) && bytes.some((byte) => byte !== 10);
}
function inspectContent(rel: string, absolute: string): InspectedContent {
  const info = pathInfo(absolute);
  if (info === undefined || !info.isFile()) return { absolute };
  if (info.size > CONTENT_MAX_BYTES) {
    return { absolute, skip: `secret content check skipped '${rel}' (over 1 MiB)` };
  }
  const bytes = read(absolute);
  if (!hasSearchableContent(bytes)) {
    return { absolute, skip: `secret content check skipped '${rel}' (binary or empty)` };
  }
  return { absolute, lines: linesOf(bytes.toString('utf8')) };
}
function contentFinding(entry: string, rel: string, ctx: InspectedContent): string | undefined {
  const { label } = splitSignature(entry);
  const regex = signatureRegex(entry);
  const index = (ctx.lines ?? []).findIndex((line) => regex.test(line));
  if (index === -1) return undefined;
  const value = firstMatch(ctx.lines?.[index] ?? '', signatureRegex(entry, 'g'));
  if (SECRET_LABELS.includes(label)) {
    if (credentialIsPlaceholder(ctx.absolute, index + 1)) return undefined;
  } else if (value !== '' && contentValueIsPlaceholder(value)) {
    return undefined;
  }
  return `${rel}:${index + 1} (${label})`;
}
export function findHeuristicSecretLines(text: string): number[] {
  const found: number[] = [];
  linesOf(text).forEach((line, index) => {
    if (SKIP_RE.test(line)) return;
    const lower = line.toLowerCase();
    const inContext = HINT_RE.test(lower) && HAS_SEPARATOR_RE.test(lower);
    const tokens = line.replaceAll(SPLIT_RE, ' ').split(' ').filter(Boolean);
    if (tokens.some((token) => looksSecret(token, inContext))) found.push(index + 1);
  });
  return found;
}
export function redactDiff(text: string): string {
  const numbers: number[] = [];
  linesOf(text).forEach((line, index) => {
    if (REDACT_RE.test(line)) numbers.push(index + 1);
  });
  numbers.push(...findHeuristicSecretLines(text));
  if (numbers.length === 0) return text;
  const hidden = new Set(numbers);
  const redacted = linesOf(text).map((line, index) => {
    if (!hidden.has(index + 1)) return line;
    const marker = /^[ +-]/.test(line) ? line.slice(0, 1) : '';
    return `${marker}[REDACTED]`;
  });
  return `${redacted.join('\n')}\n`;
}
export function printRedactedDiff(text: string, label = ''): void {
  if (label !== '' && isSensitivePath(label)) {
    out('[content withheld from secret-bearing file]');
    return;
  }
  process.stdout.write(redactDiff(text));
}
export function isSecretFile(rel: string): boolean {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  if (rel === '.aws/credentials' || rel === '.kube/config') return true;
  if (base === '.env' || base.startsWith('.env.')) {
    return !SECRET_SUFFIXES.some((suffix) => base.endsWith(suffix));
  }
  if (PUBLIC_KEY_NAMES.test(base)) return false;
  if (PRIVATE_KEY_NAMES.test(base) || KEY_EXTENSIONS.test(base)) return true;
  if (base === 'credentials.json' || SERVICE_JSON.test(base)) return true;
  if (base === 'terraform.tfstate' || base === 'terraform.tfstate.backup') return true;
  return SPECIAL_NAMES.has(base);
}
export function contentValueIsPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_WORDS.some((word) => lower.includes(word));
}
export function credentialIsPlaceholder(value: string, lineNo?: number): boolean {
  const line = lineNo === undefined ? value : (linesOf(read(value, 'utf8'))[lineNo - 1] ?? '');
  const match = CREDENTIAL_DSN_RE.exec(line) ?? CREDENTIAL_PARAM_RE.exec(line) ?? undefined;
  if (match === undefined) return false;
  const password = match.groups?.password ?? '';
  if (password === line) return false;
  if (password.length < 8) return true;
  if (/[<>${}]/.test(password)) return true;
  const lower = password.toLowerCase();
  if (CREDENTIAL_NAMES.has(lower)) return true;
  return lower.startsWith('your') || lower.startsWith('xxx');
}
export function scanSecretContent(rel: string, repoRoot = currentRepoRoot()): string[] {
  const inspected = inspectContent(rel, join(repoRoot, rel));
  if (inspected.skip !== undefined) {
    warn(inspected.skip);
    return [];
  }
  if (inspected.lines === undefined) return [];
  return CONTENT_SIGNATURES.map((entry) => contentFinding(entry, rel, inspected)).filter(
    (finding): finding is string => finding !== undefined,
  );
}
export function loadSecretIgnores(repoRoot: string): readonly string[] {
  return linesOf(readTextOrEmpty(join(repoRoot, '.secret-ignore')))
    .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line))
    .filter((line) => line !== '' && !line.startsWith('#'));
}
export function isSecretIgnored(p: readonly string[], f: string, n?: number, l?: string): boolean {
  const finding = n === undefined && l === undefined ? f : `${f}:${n ?? ''} (${l ?? ''})`;
  return p.some((pattern) => {
    try {
      return new RegExp(translateEre(pattern)).test(finding);
    } catch {
      return false;
    }
  });
}
export function isSensitivePath(rel: string, repoRoot = currentRepoRoot()): boolean {
  if (isSecretFile(rel)) return true;
  const patterns = loadSecretIgnores(repoRoot);
  return scanSecretContent(rel, repoRoot).some((finding) => !isSecretIgnored(patterns, finding));
}
export function reportSecretFiles(repoRoot: string, rels: readonly string[]): void {
  const patterns = loadSecretIgnores(repoRoot);
  const findings: string[] = [];
  const content: string[] = [];
  let ignored = 0;
  rels.forEach((rel) => {
    if (isSecretFile(rel)) findings.push(rel);
    scanSecretContent(rel, repoRoot).forEach((finding) => {
      if (isSecretIgnored(patterns, finding)) ignored += 1;
      else content.push(finding);
    });
  });
  out(
    findings.length === 0
      ? 'secret file check: no findings'
      : `secret file check: ${findings.length} finding(s): ${findings.join(' ')}`,
  );
  if (content.length === 0 && ignored === 0) out('secret content check: no findings');
  else if (ignored === 0)
    out(`secret content check: ${content.length} finding(s): ${content.join(' ')}`);
  else if (content.length === 0) out(`secret content check: no findings (${ignored} ignored)`);
  else
    out(
      `secret content check: ${content.length} finding(s), ${ignored} ignored: ${content.join(' ')}`,
    );
}
export function secretLineCount(text: string): number {
  const signatures = linesOf(text).filter((line) => LINE_SECRET_RE.test(line)).length;
  return signatures + findHeuristicSecretLines(text).length;
}
export function scanSecretsFile(diffFile: string, label = ''): void {
  const count = secretLineCount(read(diffFile, 'utf8'));
  if (count > 0) warn(`possible secret in '${label}' on ${count} line(s); values withheld`);
}
export function gateLineSecrets(
  rel: string,
  lines: readonly string[] | string,
  root = currentRepoRoot(),
): void {
  if (isSensitivePath(rel, root)) {
    warn(`secret reported for '${rel}'; no part staged`);
    die('no part staged');
  }
  const text = typeof lines === 'string' ? read(lines, 'utf8') : lines.join('\n');
  if (secretLineCount(text) > 0) {
    warn(`possible secret in '${rel}'; no part staged`);
    die('no part staged');
  }
}
