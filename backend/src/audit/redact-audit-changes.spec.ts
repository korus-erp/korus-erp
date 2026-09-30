import { redactAuditChanges } from './redact-audit-changes.js';
import type { AuditValue } from './audit.repository.js';

describe('redactAuditChanges', () => {
  it.each([
    'session',
    'sessionId',
    'session_id',
    'SessionId',
    'SESSION_ID',
    'sessionToken',
    'senha',
    'password',
    'token',
    'cookie',
    'hash',
    'secret',
    'credential',
    'authorization',
    'api_key',
    'privateKey',
    'sessão',
    'autorização',
    'chave_api',
    'chave-secreta',
    'access_key',
    'chave_acesso',
    'client_key',
    'signing_key',
  ])('exclui %s na raiz, em objetos e em arrays aninhados', (field) => {
    const changes = {
      [field]: 'sensitive-value',
      status: 'ATIVA',
      nested: {
        [field]: 'sensitive-value',
        items: [
          { [field]: 'sensitive-value', count: 0, enabled: false, value: null },
        ],
      },
    };
    expect(redactAuditChanges(changes)).toEqual({
      status: 'ATIVA',
      nested: { items: [{ count: 0, enabled: false, value: null }] },
    });
    expect(changes[field]).toBe('sensitive-value');
    expect(changes.nested[field]).toBe('sensitive-value');
  });

  it('exclui segredos em objetos aninhados e arrays sem modificar a origem', () => {
    const changes = {
      status: 'ATIVA',
      senha: 'secret',
      nested: [{ nome: 'Loja', tokenHash: 'secret', api_key: 'secret' }],
      credentials: { password: 'secret' },
      cookie: 'secret',
      privateKey: 'secret',
      authorization: 'secret',
    };
    expect(redactAuditChanges(changes)).toEqual({
      status: 'ATIVA',
      nested: [{ nome: 'Loja' }],
    });
    expect(changes.senha).toBe('secret');
  });

  it('preserva campos cujo nome apenas contém key ou chave sem representar segredo', () => {
    const changes = {
      keyboardLayout: 'ABNT2',
      monkeyCount: 2,
      chaveiroResponsavel: 'Fornecedor A',
    };

    expect(redactAuditChanges(changes)).toEqual(changes);
  });

  it('rejeita estruturas cíclicas antes de persistir', () => {
    const cyclic: Record<string, AuditValue> = {};
    cyclic.nested = cyclic;
    expect(() => redactAuditChanges(cyclic)).toThrow(
      'Estrutura de auditoria inválida.',
    );
  });
});
