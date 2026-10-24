import { AuthService } from './auth.service.js';
import type { AuthRepository } from './auth.repository.js';
import { criarHashDeSenha } from '../identidades/domain/senha.js';

describe('autenticação: proteção de falhas', () => {
  const repository = {
    apresentacaoEmpresa: vi.fn(),
    credencial: vi.fn(),
    criarSessao: vi.fn(),
    validarSessao: vi.fn(),
  } satisfies AuthRepository;
  const service = new AuthService(repository);
  beforeEach(() => vi.resetAllMocks());

  it('mantém a sessão do Super Admin sem consultar apresentação de tenants', async () => {
    const identity = {
      usuarioId: 'super',
      perfil: 'SUPER_ADMIN' as const,
      empresaId: null,
      filialId: null,
    };
    await expect(service.consultarSessao(identity)).resolves.toEqual(identity);
    expect(repository.apresentacaoEmpresa).not.toHaveBeenCalled();
  });

  it('não inclui detalhes de banco ou credenciais em falhas', async () => {
    repository.credencial.mockRejectedValue(
      new Error('senha=segredo token=segredo SQL senha_hash'),
    );
    await expect(service.login('a@test', 'segredo')).rejects.toThrow(
      'Autenticação indisponível. Tente novamente.',
    );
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
      await expect(service.login('a@test', senha)).rejects.toThrow(
        'E-mail ou senha inválidos.',
      );
    }
    expect(repository.criarSessao).toHaveBeenCalledTimes(1);
    expect(repository.criarSessao).toHaveBeenCalledWith(
      { usuarioId: 'id', versao: 'versao' },
      expect.any(String),
    );
  });
});
