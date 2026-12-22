import { describe, expect, it } from 'vitest';
import { WhiteLabelService } from './white-label.service.js';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import type { WhiteLabelRepository, WhiteLabelTransaction } from './white-label.repository.js';
import type { WhiteLabelStorage } from './white-label.storage.js';

const empresa = '98e75c99-f994-490f-93d0-fe3b5f590ac8';
const admin: GlobalAuthorizationContext = {
  scope: 'GLOBAL', usuarioId: 'b334e823-2486-4d91-b20a-9ceda1d021cd',
  perfil: 'SUPER_ADMIN', state: { usuario: 'ATIVA', empresa: null, filial: null },
};

describe('edição administrativa de marca', () => {
  it('permite editar a identidade sem depender da configuração modular', async () => {
    const tx = {
      nomeEmpresa: 'Loja Central',
      tema: async () => null,
      salvar: async () => {},
      midia: async () => null,
      reservar: async () => {},
      confirmar: async () => {},
      auditoria: { append: async () => {} },
    } satisfies WhiteLabelTransaction;
    const repository: WhiteLabelRepository = {
      transacao: async (_contexto, _empresa, _bloquear, operacao) =>
        operacao(tx),
    };
    const service = new WhiteLabelService(repository, {} as WhiteLabelStorage);
    await expect(service.consultar(admin, empresa)).resolves.toMatchObject({
      revisao: 0,
      publicada: null,
    });
    await expect(service.editar(admin, empresa, { revisao: 0, nome: 'Loja Central' }))
      .resolves.toMatchObject({ revisao: 1, rascunho: { nome: 'Loja Central' } });
  });
});
