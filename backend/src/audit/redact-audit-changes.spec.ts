import { redactAuditChanges } from './redact-audit-changes.js';
import type { AuditValue } from './audit.repository.js';

describe('redactAuditChanges', () => {
  it('minimiza PII e pagamento aninhados, preservando IDs e indicadores de alteração', () => {
    expect(
      redactAuditChanges({
        usuarioId: 'interno',
        emailAlterado: true,
        nomeAlterado: true,
        quantidadeImeis: 2,
        custo: '100.00',
        nested: [
          {
            cpf: '52998224725',
            'e-mail': 'pessoa@empresa.test',
            telefoneCliente: '11999999999',
            endereco: { rua: 'Rua privada' },
            cardNumber: '4111111111111111',
            cvv: '123',
            identificadores: [{ tipo: 'IMEI', valor: 490154203237518 }],
            imeis: ['490154203237518'],
            usuarioId: 'interno',
          },
        ],
      }),
    ).toEqual({
      usuarioId: 'interno',
      emailAlterado: true,
      nomeAlterado: true,
      quantidadeImeis: 2,
      custo: '100.00',
      nested: [{ identificadores: [{ tipo: 'IMEI' }], usuarioId: 'interno' }],
    });
  });

  it('minimiza dados pessoais incidentais em justificativas sem alterar a origem', () => {
    const changes = {
      justificativa:
        'Correção pessoa@empresa.test CPF 529.982.247-25 IMEI 490154203237518 telefone (11) 99999-9999 token=privado',
    };
    const serialized = JSON.stringify(redactAuditChanges(changes));
    for (const value of [
      'pessoa@empresa.test',
      '529.982.247-25',
      '490154203237518',
      '99999-9999',
      'privado',
    ])
      expect(serialized).not.toContain(value);
    expect(serialized).toContain('Correção');
    expect(changes.justificativa).toContain('privado');
  });

  it.each([
    'session',
    'sessionId',
    'session_id',
    'SessionId',
    'SESSION_ID',
    'sessionToken',
    'sessionHash',
    'senha',
    'senhaHash',
    'password',
    'passwordHash',
    'passwds',
    'token',
    'accessToken',
    'refreshToken',
    'cookie',
    'cookies',
    'hash',
    'secret',
    'clientSecret',
    'apiSecret',
    'credential',
    'authorization',
    'authorizations',
    'authorizationHeaders',
    'api_key',
    'privateKey',
    'apiKey',
    'secretKey',
    'integrationKey',
    'sessão',
    'autorização',
    'autorizações',
    'autorizacaoHeaders',
    'chave_api',
    'chaveApi',
    'chavePrivada',
    'chave-secreta',
    'access_key',
    'chave_acesso',
    'client_key',
    'signing_key',
    'otp',
    'otps',
    'pin',
    'pins',
    'passphrase',
    'passphrases',
    'recoveryCode',
    'recoveryCodes',
    'codigoRecuperacao',
    'codigosRecuperacao',
    'mfaCode',
    'mfaCodes',
    'totp',
    'totps',
    'hotp',
    'hotps',
    'sessionIds',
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
      credentials: {},
    });
    expect(changes.senha).toBe('secret');
  });

  it('preserva chaves genéricas legítimas e nomes semelhantes', () => {
    const changes = {
      primaryKeyDescription: 'PK da tabela',
      roomKey: 'sala-1',
      keyboardLayout: 'ABNT2',
      monkeyCount: 2,
      chaveiroResponsavel: 'Fornecedor A',
      clientKeyboardLayout: 'ABNT2',
      accessKeyboardMode: 'atalhos',
      signingKeyboardLayout: 'ABNT2',
      apiKeyboardLayout: 'ABNT2',
      authorizationStatus: 'REVOGADA',
      autorizacaoStatus: 'REVOGADA',
      sessionExpiredAt: '2026-09-29T12:00:00.000Z',
      sessaoExpiradaEm: '29/09/2026',
    };

    expect(redactAuditChanges(changes)).toEqual(changes);
  });

  it('preserva campos legítimos e remove credenciais em objetos aninhados', () => {
    expect(
      redactAuditChanges({
        metadata: {
          primaryKeyDescription: 'PK da tabela',
          credentials: { apiKey: 'SEGREDO' },
        },
      }),
    ).toEqual({
      metadata: {
        primaryKeyDescription: 'PK da tabela',
        credentials: {},
      },
    });
  });

  it('preserva campos legítimos e remove credenciais em arrays', () => {
    expect(
      redactAuditChanges({
        integrations: [{ roomKey: 'sala-1', apiKey: 'SEGREDO' }],
      }),
    ).toEqual({ integrations: [{ roomKey: 'sala-1' }] });
  });

  it('rejeita estruturas cíclicas antes de persistir', () => {
    const cyclic: Record<string, AuditValue> = {};
    cyclic.nested = cyclic;
    expect(() => redactAuditChanges(cyclic)).toThrow(
      'Estrutura de auditoria inválida.',
    );
  });
});
