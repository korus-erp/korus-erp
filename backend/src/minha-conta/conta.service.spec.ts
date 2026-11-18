import { ContaService } from './conta.service.js';
import type { ContaRepository } from './conta.repository.js';
import type { AuthRepository } from '../auth/auth.repository.js';

describe('validação de Minha conta', () => {
  const service = new ContaService({} as ContaRepository, {} as AuthRepository);
  const titular = { id: 'titular', ip: 'local', sessao: 'sessao' };
  it.each([
    'usuarioId',
    'perfil',
    'empresaId',
    'filialId',
    'estado',
    'permissoes',
  ])('recusa %s antes da persistência', async (campo) => {
    await expect(
      service.nome('sessao', { nome: 'Ana', [campo]: 'outro' }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it.each(['atual123', 'curta', '12345678'])(
    'recusa senha igual ou fora da política',
    async (novaSenha) => {
      await expect(
        service.senha(titular, { senhaAtual: 'atual123', novaSenha }),
      ).rejects.toMatchObject({ status: 400 });
    },
  );
});
