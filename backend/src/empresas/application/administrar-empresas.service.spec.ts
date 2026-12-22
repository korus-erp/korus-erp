import { AdministrarEmpresasService } from './administrar-empresas.service.js';
import { AdministrarContasService } from './administrar-contas.service.js';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import type { EmpresasAdministrativasTransaction } from '../domain/empresas-administrativas.repository.js';

const context: GlobalAuthorizationContext = {
  scope: 'GLOBAL',
  perfil: 'SUPER_ADMIN',
  usuarioId: '11111111-1111-4111-8111-111111111111',
  state: { usuario: 'ATIVA', empresa: null, filial: null },
};
const input = {
  administrador: { nome: 'Administrador', email: 'admin@empresa.test' },
  razaoSocial: 'Empresa Teste',
  nomeFantasia: 'Teste',
  cnpj: '11222333000181',
  primeiraFilial: {
    nome: 'Matriz',
    cnpj: '11222333000181',
    endereco: 'Rua teste',
    contato: 'teste',
  },
};
const empresa = {
  id: '22222222-2222-4222-8222-222222222222',
  razaoSocial: 'Empresa Teste',
  nomeFantasia: 'Teste',
  cnpj: '11222333000181',
  status: 'ATIVA' as const,
  segmento: null,
  createdAt: new Date('2026-10-07T12:00:00Z'),
  updatedAt: new Date('2026-10-07T12:00:00Z'),
};
const administrador = {
  id: '33333333-3333-4333-8333-333333333333',
  empresaId: empresa.id,
  estado: 'PENDENTE_ATIVACAO' as const,
};

function setup() {
  const tx = {
    criarAdministrador: vi.fn().mockResolvedValue(administrador),
    criar: vi.fn().mockResolvedValue(empresa),
    listar: vi.fn(),
    consultar: vi.fn().mockResolvedValue(empresa),
    consultarModulos: vi.fn(),
    alterarModulos: vi.fn(),
    editar: vi.fn().mockResolvedValue(empresa),
    alterarStatus: vi.fn().mockResolvedValue(empresa),
    alterarEstadoConta: vi.fn().mockResolvedValue({
      id: '33333333-3333-4333-8333-333333333333',
      empresaId: empresa.id,
      antes: { estado: 'ATIVA', habilitada: true },
      depois: { estado: 'BLOQUEADA', habilitada: true },
    }),
    auditoria: { append: vi.fn() },
  } satisfies EmpresasAdministrativasTransaction;
  const transaction = vi.fn(
    async (
      _: GlobalAuthorizationContext,
      operation: (tx: EmpresasAdministrativasTransaction) => Promise<unknown>,
    ) => operation(tx),
  );
  const service = new AdministrarEmpresasService({
    transaction: async (ctx, operation) =>
      transaction(ctx, operation) as ReturnType<typeof operation>,
  });
  return { tx, transaction, service };
}

describe('cadastro administrativo de empresas', () => {
  it('rejeita campos de estado e vínculos enviados no cadastro', async () => {
    const service = new AdministrarEmpresasService({ transaction: vi.fn() });
    await expect(
      service.criar(
        {
          scope: 'GLOBAL',
          perfil: 'SUPER_ADMIN',
          usuarioId: '11111111-1111-4111-8111-111111111111',
          state: { usuario: 'ATIVA', empresa: null, filial: null },
        },
        {
          razaoSocial: 'Empresa Teste',
          nomeFantasia: 'Teste',
          cnpj: '11222333000181',
          status: 'BLOQUEADA',
          primeiraFilial: {
            nome: 'Matriz',
            cnpj: '11222333000181',
            endereco: 'Rua teste',
            contato: 'teste',
          },
        },
      ),
    ).rejects.toMatchObject({ category: 'VALIDATION' });
  });

  it('normaliza o cadastro e atribui o evento ao Super Admin autenticado', async () => {
    const { service, tx } = setup();
    await expect(
      service.criar(context, {
        ...input,
        razaoSocial: ' Empresa Teste ',
        cnpj: '11.222.333/0001-81',
      }),
    ).resolves.toEqual({ ...empresa, administrador });
    expect(tx.criarAdministrador).toHaveBeenCalledWith(
      empresa.id,
      input.administrador,
    );
    expect(tx.criar).toHaveBeenCalledWith(
      {
        razaoSocial: 'Empresa Teste',
        nomeFantasia: 'Teste',
        cnpj: '11222333000181',
      },
      input.primeiraFilial,
    );
    expect(tx.auditoria.append).toHaveBeenCalledWith(
      expect.objectContaining({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CRIAR_EMPRESA',
        filialId: null,
        depois: expect.objectContaining({ primeiraFilialCriada: true }),
      }),
    );
  });

  it.each([
    null,
    [],
    { ...input, cnpj: 42 },
    { ...input, nomeFantasia: ' ' },
    {
      ...input,
      primeiraFilial: { ...input.primeiraFilial, cnpj: '00000000E08G12' },
    },
    {
      ...input,
      primeiraFilial: { ...input.primeiraFilial, empresaId: empresa.id },
    },
    { ...input, ator: context.usuarioId },
    { ...input, administrador: undefined },
    { ...input, administrador: null },
  ])('rejeita cadastro inválido sem abrir transação: %j', async (payload) => {
    const { service, transaction } = setup();
    await expect(service.criar(context, payload)).rejects.toMatchObject({
      category: 'VALIDATION',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('preserva campos omitidos e audita o cadastro anterior e novo na edição', async () => {
    const { service, tx } = setup();
    tx.editar.mockResolvedValue({ ...empresa, nomeFantasia: 'Novo nome' });
    await service.editar(context, empresa.id, { nomeFantasia: ' Novo nome ' });
    expect(tx.editar).toHaveBeenCalledWith(empresa.id, {
      razaoSocial: 'Empresa Teste',
      nomeFantasia: 'Novo nome',
      cnpj: '11222333000181',
      segmento: null,
    });
    expect(tx.auditoria.append).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'EDITAR_EMPRESA',
        antes: expect.objectContaining({ nomeFantasia: 'Teste' }),
        depois: expect.objectContaining({ nomeFantasia: 'Novo nome' }),
      }),
    );
  });

  it('bloqueia empresa e registra estado anterior e novo na auditoria', async () => {
    const { service, tx } = setup();
    tx.alterarStatus.mockResolvedValue({ ...empresa, status: 'BLOQUEADA' });

    await expect(
      service.bloquear(context, empresa.id, {
        justificativa: ' Revisão de acesso ',
      }),
    ).resolves.toMatchObject({
      status: 'BLOQUEADA',
    });
    expect(tx.alterarStatus).toHaveBeenCalledWith(empresa.id, 'BLOQUEADA');
    expect(tx.auditoria.append).toHaveBeenCalledWith(
      expect.objectContaining({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'BLOQUEAR_EMPRESA',
        antes: { status: 'ATIVA' },
        depois: { status: 'BLOQUEADA', justificativa: 'Revisão de acesso' },
      }),
    );
  });

  it.each([context.usuarioId, context.usuarioId.toUpperCase()])(
    'recusa autobloqueio antes de abrir transação: %s',
    async (id) => {
      const transaction = vi.fn();
      const contas = new AdministrarContasService({ transaction });
      await expect(
        contas.bloquear(context, id, { justificativa: 'Teste' }),
      ).rejects.toMatchObject({ category: 'CONFLICT' });
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('bloqueia conta e audita sem alterar habilitada', async () => {
    const { tx } = setup();
    const contaId = '33333333-3333-4333-8333-333333333333';
    const contas = new AdministrarContasService({
      transaction: async (_context, operation) => operation(tx),
    });
    tx.alterarEstadoConta.mockResolvedValue({
      id: contaId,
      empresaId: empresa.id,
      antes: { estado: 'ATIVA', habilitada: true },
      depois: { estado: 'BLOQUEADA', habilitada: true },
    });

    await expect(
      contas.bloquear(context, contaId, {
        justificativa: 'Conta comprometida',
      }),
    ).resolves.toEqual({
      id: contaId,
      estado: 'BLOQUEADA',
      habilitada: true,
    });
    expect(tx.auditoria.append).toHaveBeenCalledWith(
      expect.objectContaining({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'BLOQUEAR_CONTA',
        entidade: 'USUARIO',
        empresaId: empresa.id,
        antes: { estado: 'ATIVA', habilitada: true },
        depois: {
          estado: 'BLOQUEADA',
          habilitada: true,
          justificativa: 'Conta comprometida',
        },
      }),
    );
  });

  it.each([
    {},
    { status: 'BLOQUEADA' },
    { primeiraFilial: input.primeiraFilial },
    { cnpj: null },
    { updatedAt: '2026-01-01' },
  ])('rejeita edição fora da matriz: %j', async (payload) => {
    const { service, transaction } = setup();
    await expect(
      service.editar(context, empresa.id, payload),
    ).rejects.toMatchObject({ category: 'VALIDATION' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    { limite: '101' },
    { pagina: '-1' },
    { pagina: '1.5' },
    { pagina: ['1', '2'] },
    { status: 'INATIVA' },
    { empresa_id: empresa.id },
  ])('rejeita paginação e filtros inválidos: %j', async (query) => {
    const { service } = setup();
    await expect(service.listar(context, query)).rejects.toMatchObject({
      category: 'VALIDATION',
    });
  });

  it('propaga falhas da auditoria para o proprietário da transação', async () => {
    const { service, tx } = setup();
    tx.auditoria.append.mockRejectedValue(
      new Error('Falha controlada de auditoria'),
    );
    await expect(service.criar(context, input)).rejects.toThrow(
      'Falha controlada de auditoria',
    );
  });
});
