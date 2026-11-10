import { randomUUID } from 'node:crypto';
import type {
  TenantAuthorizationContext,
  FilialAuthorizationContext,
} from '../authorization/authorization-context.js';
import type {
  TrustedEmpresaId,
  TrustedFilialId,
} from '../database/transaction-executors.js';
import { ProcessarConvitesService } from '../administradores/processar-convites.service.js';
import { Test } from '@nestjs/testing';
import { OperacionaisRepository } from './operacionais.repository.js';
import { OperacionaisService } from './operacionais.service.js';

describe('política de administração de operacionais', () => {
  const context: FilialAuthorizationContext = {
    scope: 'FILIAL',
    access: 'READ_WRITE',
    perfil: 'ADMINISTRADOR',
    usuarioId: randomUUID(),
    empresaId: randomUUID() as TrustedEmpresaId,
    filialId: randomUUID() as TrustedFilialId,
    state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
  };
  let service: OperacionaisService;
  let repository: {
    [K in keyof OperacionaisRepository]: ReturnType<typeof vi.fn>;
  };
  let despertar: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    // Resolve real DI boundaries with no database or SMTP used by this unit suite.
    despertar = vi.fn();
    const module = await Test.createTestingModule({
      providers: [
        OperacionaisService,
        {
          provide: OperacionaisRepository,
          useValue: {
            criar: vi.fn(),
            editar: vi.fn(),
            listar: vi.fn(),
            consultar: vi.fn(),
            transferir: vi.fn(),
            solicitarConvite: vi.fn(),
            alterarEstado: vi.fn(),
            historico: vi.fn(),
          },
        },
        { provide: ProcessarConvitesService, useValue: { despertar } },
      ],
    }).compile();
    service = module.get(OperacionaisService);
    repository = module.get(OperacionaisRepository);
  });
  it('histórico de bloqueios usa paginação validada e exige administrador', async () => {
    const id = randomUUID();
    await service.historico(context, id, { pagina: '2', limite: '10' });
    expect(repository.historico).toHaveBeenCalledWith(context, id, 2, 10);
    expect(() => service.historico(context, id, { limite: '101' })).toThrow(
      expect.objectContaining({ category: 'VALIDATION' }),
    );
    expect(() =>
      service.historico({ ...context, perfil: 'OPERACIONAL' }, id, {}),
    ).toThrow(expect.objectContaining({ category: 'AUTHORIZATION' }));
  });
  it('admin bloqueia com justificativa normalizada e operacional não pode alterar acesso', async () => {
    const id = randomUUID();
    await service.bloquear(context, id, {
      justificativa: '  Acesso suspenso  ',
    });
    expect(repository.alterarEstado).toHaveBeenCalledWith(
      context,
      id,
      'BLOQUEADA',
      'Acesso suspenso',
    );
    expect(() =>
      service.desbloquear({ ...context, perfil: 'OPERACIONAL' }, id, {
        justificativa: 'Acesso liberado',
      }),
    ).toThrow(expect.objectContaining({ category: 'AUTHORIZATION' }));
    expect(() => service.bloquear(context, id, { justificativa: ' ' })).toThrow(
      expect.objectContaining({ category: 'VALIDATION' }),
    );
  });
  it('não permite ao operacional administrar nem consultar outras identidades', () => {
    const operacional: TenantAuthorizationContext = {
      ...context,
      perfil: 'OPERACIONAL',
    };
    expect(() => service.listar(operacional, {})).toThrow(
      expect.objectContaining({ category: 'AUTHORIZATION' }),
    );
    expect(() =>
      service.criar(operacional, { nome: 'Ana', email: 'ana@empresa.test' }),
    ).toThrow(expect.objectContaining({ category: 'AUTHORIZATION' }));
    expect(repository.criar).not.toHaveBeenCalled();
  });
  it('contexto consolidado não permite escrita', () => {
    const consolidado: TenantAuthorizationContext = {
      ...context,
      scope: 'CONSOLIDATED',
      access: 'READ_ONLY',
      perfil: 'ADMINISTRADOR',
      filialId: null,
      activeFilialIds: [],
      state: { ...context.state, filial: 'SOMENTE_ATIVAS' },
    };
    expect(() =>
      service.transferir(consolidado, randomUUID(), {
        filialDestinoId: randomUUID(),
      }),
    ).toThrow(expect.objectContaining({ category: 'AUTHORIZATION' }));
    expect(repository.transferir).not.toHaveBeenCalled();
  });
  it('não desperta envio se a intenção transacional falha', async () => {
    vi.mocked(repository.solicitarConvite).mockRejectedValue(
      new Error('Falha transacional'),
    );
    await expect(
      service.solicitarConvite(context, randomUUID()),
    ).rejects.toThrow('Falha transacional');
    expect(despertar).not.toHaveBeenCalled();
  });
  it('solicitação confirmada desperta processamento sem afirmar aceite SMTP', async () => {
    await expect(
      service.solicitarConvite(context, randomUUID()),
    ).resolves.toEqual({ estado: 'SOLICITADO' });
    expect(despertar).toHaveBeenCalledOnce();
  });
  it.each(['0', '-1', '1.5', '101', 'Infinity'])(
    'rejeita limite inválido %s',
    (limite) => {
      expect(() => service.listar(context, { limite })).toThrow(
        expect.objectContaining({ category: 'VALIDATION' }),
      );
      expect(repository.listar).not.toHaveBeenCalled();
    },
  );
  it('normaliza a busca e aplica a situação antes da paginação', async () => {
    await service.listar(context, {
      busca: '  Ana@Empresa.test  ',
      estado: 'BLOQUEADA',
      pagina: '2',
      limite: '10',
    });
    expect(repository.listar).toHaveBeenCalledWith(context, 2, 10, {
      busca: 'Ana@Empresa.test',
      estado: 'BLOQUEADA',
    });
  });
  it.each([
    { estado: 'ADMINISTRADOR' },
    { estado: ['ATIVA', 'BLOQUEADA'] },
    { busca: ['Ana', 'Bruno'] },
    { busca: 'a'.repeat(255) },
  ])('rejeita filtros inválidos %j', (query) => {
    expect(() => service.listar(context, query)).toThrow(
      expect.objectContaining({ category: 'VALIDATION' }),
    );
    expect(repository.listar).not.toHaveBeenCalled();
  });
});
