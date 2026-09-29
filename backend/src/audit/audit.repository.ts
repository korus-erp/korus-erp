export type AuditValue =
  | string
  | number
  | boolean
  | null
  | AuditValue[]
  | { [field: string]: AuditValue };

export type AuditActor = { usuarioId: string };

/** Internal contract, never a request DTO. Select relevant fields explicitly. */
export type AuditEvent = {
  atorId: string;
  acao: string;
  entidade: string;
  entidadeId: string;
  resultado: string;
  escopo: 'ADMINISTRATIVO' | 'OPERACIONAL' | 'COMERCIAL';
  empresaId: string | null;
  filialId: string | null;
  antes: AuditValue;
  depois: AuditValue;
};

/** Bound to an existing business transaction; no independent transaction. */
export abstract class AuditRepository {
  abstract append(event: AuditEvent): Promise<void>;
}
