// @node: F17.4
// Which files the Security window also covers, by name (requirements R5.5): auth, login, env and configuration
// files. Plain values and one pure function; imports nothing but a type.
import type { FileClassification } from '../types/contracts';

/** Path parts (split on / . - _) that mark a security-sensitive file, compared in lower case. */
export const SECURITY_PATH_PARTS: readonly string[] = [
  'auth', 'login', 'logout', 'session', 'token', 'password', 'secret', 'credential', 'jwt', 'oauth', 'permission',
  // whole-word forms of "auth" (a prefix match would also catch "author")
  'authentication', 'authorization', 'authorize',
];

/** `.env`, `.env.local`, `config/.env.production`, ... */
export const ENV_FILE = /(^|\/)\.env(\.[^/]+)?$/i;

/** Files with this label are covered by Security too. */
export const SECURITY_LABEL: FileClassification = 'configuration';

/** Plurals and verb forms of the same word count too (tokens, passwords, permissions, credentials). */
const PART_FORMS = new Set(SECURITY_PATH_PARTS.flatMap((p) => [p, `${p}s`]));

export function isSecurityFile(path: string, labels: readonly FileClassification[] = []): boolean {
  if (ENV_FILE.test(path)) return true;
  if (labels.includes(SECURITY_LABEL)) return true;
  return path.toLowerCase().split(/[/._-]+/).some((part) => PART_FORMS.has(part));
}
