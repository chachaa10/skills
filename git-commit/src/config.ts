export const PROG = 'git-add-hunks.js';

export type SecretSignature = string;

export const SECRET_RE =
  /BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|(?<credential>token|secret|password|api[_-]?key)[ \t\n\r\f\v]*[=:]/i;

export const CONTENT_MAX_BYTES = 1_048_576;

export const CONTENT_SIGNATURES: readonly SecretSignature[] = [
  'private key|-----BEGIN (RSA |DSA |EC |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----',
  'AWS access key|AKIA[0-9A-Z]{16}',
  'AWS temporary key|ASIA[0-9A-Z]{16}',
  'GitHub token|gh[pousr]_[A-Za-z0-9]{36,}',
  'GitHub fine-grained token|github_pat_[A-Za-z0-9_]{20,}',
  'Slack token|xox[baprs]-[A-Za-z0-9-]{10,}',
  'Stripe live key|(sk|rk)_live_[A-Za-z0-9]{16,}',
  'Google API key|AIza[0-9A-Za-z_-]{35}',
  'OpenAI key|sk-[A-Za-z0-9]{40,}',
  'OpenAI project key|sk-proj-[A-Za-z0-9_-]{20,}',
  'Anthropic key|sk-ant-[A-Za-z0-9_-]{20,}',
  'Google OAuth secret|GOCSPX-[A-Za-z0-9_-]{20,}',
  'GitLab token|glpat-[A-Za-z0-9_-]{20,}',
  'npm token|npm_[A-Za-z0-9]{36,}',
  'PyPI token|pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{20,}',
  'Docker Hub token|dckr_pat_[A-Za-z0-9_-]{20,}',
  'DigitalOcean token|dop_v1_[a-f0-9]{40,}',
  String.raw`SendGrid key|SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}`,
  'Shopify token|shpat_[a-fA-F0-9]{32}',
  'Telegram bot token|[0-9]{8,10}:[A-Za-z0-9_-]{35}',
  String.raw`Slack webhook|https:\/\/hooks\.slack\.com/services/T[A-Za-z0-9]{8,}/B[A-Za-z0-9]{8,}/[A-Za-z0-9]{16,}`,
  String.raw`Discord webhook|https:\/\/(canary\.|ptb\.)?discord\.com/api/webhooks/[0-9]{15,}/[A-Za-z0-9_-]{50,}`,
  'Azure storage key|DefaultEndpointsProtocol=https;AccountName=[A-Za-z0-9]+;AccountKey=[A-Za-z0-9+/=]{40,}',
  'PGP private key|-----BEGIN PGP PRIVATE KEY BLOCK-----',
  String.raw`JWT|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}`,
  String.raw`database credential URL|(postgres|postgresql|mysql|mongodb|mongodb\+srv|redis|rediss|amqp|amqps|mssql|cockroachdb):\/\/[^:/@ \t\n\r\f\v]+:[^/@ \t\n\r\f\v]{8,}@`,
  String.raw`JDBC credential URL|jdbc:[a-z]+:\/\/[^ \t\n\r\f\v]*[?&](password|pwd)=[^& \t\n\r\f\v]{12,}`,
  String.raw`Snowflake connection|snowflake:\/\/[^ \t\n\r\f\v]+[?&](password|pwd)=[^& \t\n\r\f\v]{12,}`,
  'Firebase server key|AAAA[A-Za-z0-9_-]{7}:APA91[A-Za-z0-9_-]{100,}',
  String.raw`Cloudflare token|CLOUDFLARE[_-]?(API[_-]?)?TOKEN[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[A-Za-z0-9_-]{30,}`,
  String.raw`Vercel token|VERCEL[_-]?TOKEN[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[A-Za-z0-9_-]{20,}`,
  String.raw`Netlify token|NETLIFY[_-]?(AUTH[_-]?)?TOKEN[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[A-Za-z0-9_-]{30,}`,
  String.raw`Datadog key|(DD|DATADOG)[_-]?(API|APP)[_-]?KEY[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[a-fA-F0-9]{32}`,
  'Sentry token|sntrys_[A-Za-z0-9]{20,}',
  'Square token|(sq0atp|sq0csp)-[A-Za-z0-9_-]{22,}',
  String.raw`Plaid secret|PLAID[_-]?SECRET[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[a-z0-9]{20,}`,
  'Hugging Face token|hf_[A-Za-z0-9]{30,}',
  String.raw`Mistral key|MISTRAL[_-]?API[_-]?KEY[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[A-Za-z0-9]{32,}`,
  'Groq key|gsk_[A-Za-z0-9]{20,}',
  'Resend key|re_[A-Za-z0-9]{20,}',
  String.raw`Algolia key|(ALGOLIA|ALGOLIADATA)[_-]?(ADMIN[_-]?)?(SEARCH[_-]?)?API[_-]?KEY[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[a-fA-F0-9]{32}`,
  'Stripe webhook secret|whsec_[A-Za-z0-9]{16,}',
  String.raw`Postmark token|POSTMARK[_-]?API[_-]?TOKEN[ \t\n\r\f\v]*[=:][ \t\n\r\f\v]*[^ \t\n\r\f\v]*[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`,
  'Mailgun key|key-[0-9a-zA-Z]{32}',
];

export const SECRET_LABELS: readonly string[] = [
  'database credential URL',
  'JDBC credential URL',
  'Snowflake connection',
];

export function splitSignature(entry: SecretSignature): { label: string; pattern: string } {
  const separator = entry.indexOf('|');
  if (separator === -1) return { label: entry, pattern: '' };
  return { label: entry.slice(0, separator), pattern: entry.slice(separator + 1) };
}

export function signaturePattern(entry: SecretSignature, flags = ''): RegExp {
  return new RegExp(splitSignature(entry).pattern, flags);
}

export const REDACT_RE = new RegExp(
  [SECRET_RE.source, ...CONTENT_SIGNATURES.map((entry) => splitSignature(entry).pattern)].join('|'),
  'i',
);
