import { AuthService } from './auth.service.js';
import type { AuthRepository } from './auth.repository.js';
import { criarHashDeSenha } from '../identidades/domain/senha.js';
import {
  InvalidAuthorizationContextError,
  sessaoInterna,
} from '../database/transaction-executors.js';
import type { TrustedEmpresaId } from '../database/transaction-executors.js';
import { LoginRateLimitService } from './login-rate-limit.service.js';
import { LoginRateLimitConfig } from './login-rate-limit.config.js';
import { LoginTelemetry } from './login-telemetry.js';
import { LoginUnavailableException } from '../common/errors/login-error.js';

describe('autenticação: proteção de falhas', () => {
  const repository = {
    apresentacaoEmpresa: vi.fn(),
    credencial: vi.fn(),
    criarSessao: vi.fn(),
    validarSessao: vi.fn(),
  } satisfies AuthRepository;
  const limiterRepository = {
    admit: vi.fn(),
    purge: vi.fn(),
    metrics: vi.fn(),
  };
  const telemetry = new LoginTelemetry(limiterRepository);
  const service = new AuthService(
    repository,
    new LoginRateLimitService(
      new LoginRateLimitConfig(),
      limiterRepository,
      telemetry,
    ),
    telemetry,
  );
  beforeEach(() => {
    vi.resetAllMocks();
    limiterRepository.admit.mockResolvedValue({
      receipt: 'recibo',
      retryAfter: 0,
    });
  });

  it('mantém a sessão do Super Admin sem consultar apresentação de tenants', async () => {
    const identity = {
      usuarioId: 'super',
      perfil: 'SUPER_ADMIN' as const,
      empresaId: null,
      filialId: null,
      capacidades: [],
    };
    await expect(
      service.consultarSessao({ ...identity, [sessaoInterna]: 'sessao' }),
    ).resolves.toEqual(identity);
    expect(repository.apresentacaoEmpresa).not.toHaveBeenCalled();
  });

  it('trata perda de acesso entre validação e apresentação como sessão inválida', async () => {
    const identity = {
      usuarioId: 'usuario',
      perfil: 'ADMINISTRADOR' as const,
      empresaId: 'empresa' as TrustedEmpresaId,
      filialId: null,
      capacidades: [],
      [sessaoInterna]: 'sessao',
    };
    repository.apresentacaoEmpresa
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new InvalidAuthorizationContextError());
    await expect(service.consultarSessao(identity)).rejects.toThrow(
      'Sessão inválida ou expirada.',
    );
    await expect(service.consultarSessao(identity)).rejects.toThrow(
      'Sessão inválida ou expirada.',
    );
  });

  it('mantém erro de persistência na apresentação como indisponibilidade', async () => {
    const identity = {
      usuarioId: 'usuario',
      perfil: 'ADMINISTRADOR' as const,
      empresaId: 'empresa' as TrustedEmpresaId,
      filialId: null,
      capacidades: [],
      [sessaoInterna]: 'sessao',
    };
    repository.apresentacaoEmpresa.mockRejectedValueOnce(
      new Error('erro interno'),
    );
    await expect(service.consultarSessao(identity)).rejects.toThrow(
      'Autenticação indisponível. Tente novamente.',
    );
  });

  it('não inclui detalhes de banco ou credenciais em falhas', async () => {
    repository.credencial.mockRejectedValue(
      new Error('senha=segredo token=segredo SQL senha_hash'),
    );
    await expect(
      service.login('a@test', 'segredo', '127.0.0.1'),
    ).rejects.toBeInstanceOf(LoginUnavailableException);
  });
  it('não consulta banco com token ausente ou malformado', async () => {
    for (const token of [undefined, '', 'invalid', 'a'.repeat(44)]) {
      await expect(service.validar(token)).rejects.toThrow(
        'Sessão inválida ou expirada.',
      );
    }
    expect(repository.validarSessao).not.toHaveBeenCalled();
  });
  it('usa a mesma mensagem para credencial ausente, senha inválida e estado recusado', async () => {
    const senhaHash = await criarHashDeSenha('senha');
    repository.credencial.mockResolvedValueOnce(null).mockResolvedValue({
      usuarioId: 'id',
      algoritmo: 'scrypt',
      senhaHash,
      versao: 'versao',
    });
    repository.criarSessao.mockResolvedValue(null);
    for (const senha of ['senha', 'errada', 'senha']) {
      await expect(service.login('a@test', senha, '127.0.0.1')).rejects.toThrow(
        'E-mail ou senha inválidos.',
      );
    }
    expect(repository.criarSessao).toHaveBeenCalledTimes(1);
    expect(repository.criarSessao).toHaveBeenCalledWith(
      { usuarioId: 'id', versao: 'versao' },
      expect.any(String),
      'recibo',
    );
  });
});
