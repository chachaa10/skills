import { die, out } from './output.ts';

export const SUBJECT_LIMIT = 72;
const AND_RE = /\band\b/i;

export function checkSubject(subject: string): number {
  const trimmed = subject.trim();
  if (trimmed === '') die('subject is empty');
  if (AND_RE.test(trimmed)) die("subject contains 'and'; split into one reason per commit");
  if (trimmed.length > SUBJECT_LIMIT) {
    die(`subject exceeds ${SUBJECT_LIMIT} characters (${trimmed.length}); shorten or split`);
  }
  out('subject ok');
  return 0;
}
