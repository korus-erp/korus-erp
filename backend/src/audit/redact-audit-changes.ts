import { ApplicationError } from '../common/errors/application-error.js';
import type { AuditValue } from './audit.repository.js';

const secretField =
  /senha|password|passwd|token|cookie|session|hash|secret|segredo|credencia|credential|authorization|apikey|privatekey|chaveprivada/;

/** Defense in depth after the caller's explicit projection of relevant fields. */
export function redactAuditChanges(value: AuditValue, depth = 0): AuditValue {
  if (depth > 30) {
    throw new ApplicationError('INTERNAL', 'Estrutura de auditoria inválida.');
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditChanges(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            !secretField.test(key.toLowerCase().replace(/[^a-z]/g, '')),
        )
        .map(([key, item]) => [key, redactAuditChanges(item, depth + 1)]),
    );
  }
  return value;
}
