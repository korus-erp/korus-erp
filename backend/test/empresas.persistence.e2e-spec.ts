import {
  cadastroEmpresaParaTeste,
  cadastroPersistidoParaTeste,
} from './empresa-cadastro.fixture.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaAuditRepositoryFactory } from '../src/audit/infrastructure/prisma-audit.repository.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Pool } from 'pg';
import { CriarEmpresaService } from '../src/empresas/application/criar-empresa.service.js';
import { PrismaEmpresasRepository } from '../src/empresas/infrastructure/prisma-empresas.repository.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { PrismaInternalTenantTransactionExecutor } from '../src/database/prisma-transaction-executors.js';
import type { CriarEmpresaInput } from '../src/empresas/application/criar-empresa.service.js';

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

describe('persistência de empresas e filiais', () => {
  let runtimeDatabase: PrismaService;
  let migrationPool: Pool;
  let migrationClient: PrismaClient;
  let criarEmpresa: CriarEmpresaService;

  beforeAll(async () => {
    if (!runtimeUrl || !migrationUrl) {
      throw new Error('As URLs do banco descartável não foram configuradas.');
    }

    runtimeDatabase = new PrismaService({ url: runtimeUrl });
    await runtimeDatabase.onModuleInit();

    migrationPool = new Pool({ connectionString: migrationUrl });
    migrationClient = new PrismaClient({
      adapter: new PrismaPg(migrationPool),
    });
    await migrationClient.$connect();

    criarEmpresa = new CriarEmpresaService(
      new PrismaEmpresasRepository(
        new PrismaInternalTenantTransactionExecutor(runtimeDatabase),
        new PrismaAuditRepositoryFactory(),
      ),
    );
  });

  beforeEach(async () => {
    await migrationClient.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, "ordens_servico_identificadores", "ordens_servico_checklist_itens", "ordens_servico_custodia_terceiros", "ordens_servico_custodia_eventos", "ordens_servico_proposta_itens", "ordens_servico_propostas", "ordens_servico_recibo_eventos", "chaves_os", "ordens_servico", public.reconciliacoes_estoque, "chaves_estoque", "movimentos_locais", "saldos_locais", "locais_estoque", "recuperacoes_senha", "convites_administrador", "convite_limites", "eventos_auditoria", "eventos_autenticacao", "sessoes", "usuario_filial_historico", "usuario_credenciais", "usuarios", "identificadores_imei", "unidades_fisicas", "movimentos_estoque", "saldos_estoque", "produtos", "filiais", "categorias", public.empresas_modulos, public.empresas_configuracoes_modulares, "empresas"`;
  });

  afterAll(async () => {
    await runtimeDatabase.onModuleDestroy();
    await migrationClient.$disconnect();
    await migrationPool.end();
  });

  it('cria a empresa e sua primeira filial ativa na mesma transação', async () => {
    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja Centro',
        cnpj: '11222333000181',
        endereco: 'Rua Central, 100',
        contato: 'contato@empresa.test',
      },
    });

    const empresa = await migrationClient.empresa.findUniqueOrThrow({
      where: { id: criada.empresa.id },
      include: { filiais: true },
    });

    expect(empresa.status).toBe('ATIVA');
    expect(empresa.filiais).toEqual([
      expect.objectContaining({
        id: criada.primeiraFilial.id,
        empresaId: empresa.id,
        nome: 'Loja Centro',
        cnpj: '11222333000181',
        endereco: 'Rua Central, 100',
        contato: 'contato@empresa.test',
        ativa: true,
      }),
    ]);
    await expect(migrationClient.usuario.count()).resolves.toBe(0);
    await expect(
      migrationClient.eventoAuditoria.findFirstOrThrow({
        where: { empresaId: empresa.id, entidade: 'EMPRESA' },
        select: {
          atorTipo: true,
          atorUsuarioId: true,
          atorIdentificadorTecnico: true,
        },
      }),
    ).resolves.toEqual({
      atorTipo: 'SISTEMA',
      atorUsuarioId: null,
      atorIdentificadorTecnico: 'korus.foundation',
    });
  });

  it('permite múltiplas filiais da mesma empresa', async () => {
    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja Centro',
        cnpj: '11222333000181',
        endereco: 'Rua Central, 100',
        contato: 'contato@empresa.test',
      },
    });

    await migrationClient.filial.create({
      data: {
        empresaId: criada.empresa.id,
        nome: 'Loja Norte',
        cnpj: '11222333000262',
        endereco: 'Rua Norte, 200',
        contato: 'norte@empresa.test',
      },
    });

    await expect(
      migrationClient.filial.count({
        where: { empresaId: criada.empresa.id },
      }),
    ).resolves.toBe(2);
  });

  it('desfaz a empresa quando a criação da primeira filial falha', async () => {
    await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja Existente',
        cnpj: '11222333000181',
        endereco: 'Rua Um, 1',
        contato: 'um@empresa.test',
      },
    });

    await expect(
      criarEmpresa.execute({
        ...cadastroEmpresaParaTeste('11222333000181'),
        primeiraFilial: {
          nome: 'Loja Duplicada',
          cnpj: '11222333000181',
          endereco: 'Rua Dois, 2',
          contato: 'dois@empresa.test',
        },
      }),
    ).rejects.toThrow(/P2002|Unique constraint/);

    await expect(migrationClient.empresa.count()).resolves.toBe(1);
    await expect(migrationClient.filial.count()).resolves.toBe(1);
  });

  it.each([
    ['empresarial', '11222333000262', '11222333000343'],
    ['da filial', '11222333000343', '11222333000181'],
  ])(
    'rejeita CNPJ %s usado pela outra entidade de outro tenant no cadastro interno',
    async (_, empresaCnpj, filialCnpj) => {
      await criarEmpresa.execute({
        ...cadastroEmpresaParaTeste('11222333000181'),
        primeiraFilial: {
          nome: 'Filial A',
          cnpj: '11222333000262',
          endereco: 'Rua A',
          contato: 'a@test',
        },
      });

      await expect(
        criarEmpresa.execute({
          ...cadastroEmpresaParaTeste(empresaCnpj),
          primeiraFilial: {
            nome: 'Filial B',
            cnpj: filialCnpj,
            endereco: 'Rua B',
            contato: 'b@test',
          },
        }),
      ).rejects.toThrow();
      await expect(migrationClient.empresa.count()).resolves.toBe(1);
      await expect(migrationClient.filial.count()).resolves.toBe(1);
      await expect(
        migrationClient.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).resolves.toBe(1);
    },
  );

  it('rejeita filial vinculada a uma empresa inexistente', async () => {
    await expect(
      migrationClient.filial.create({
        data: {
          empresaId: '00000000-0000-4000-8000-000000000000',
          nome: 'Loja Inválida',
          cnpj: '11222333000343',
          endereco: 'Rua Sem Empresa, 3',
          contato: 'invalida@empresa.test',
        },
      }),
    ).rejects.toThrow(/P2003|Foreign key constraint/);

    await expect(migrationClient.filial.count()).resolves.toBe(0);
  });

  it('rejeita empresa persistida sem uma filial ativa', async () => {
    await expect(
      migrationClient.$transaction(async (transaction) => {
        await transaction.empresa.create({
          data: { ...cadastroPersistidoParaTeste() },
        });
      }),
    ).rejects.toThrow(/empresa deve possuir ao menos uma filial ativa/);

    await expect(migrationClient.empresa.count()).resolves.toBe(0);
  });

  it('impede inativar a última filial ativa da empresa', async () => {
    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja Centro',
        cnpj: '11222333000181',
        endereco: 'Rua Central, 100',
        contato: 'contato@empresa.test',
      },
    });

    await expect(
      migrationClient.filial.update({
        where: { id: criada.primeiraFilial.id },
        data: { ativa: false },
      }),
    ).rejects.toThrow(/empresa deve possuir ao menos uma filial ativa/);

    await expect(
      migrationClient.filial.findUniqueOrThrow({
        where: { id: criada.primeiraFilial.id },
        select: { ativa: true },
      }),
    ).resolves.toEqual({ ativa: true });
  });

  it('serializa inativações concorrentes e preserva uma filial ativa', async () => {
    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja Centro',
        cnpj: '11222333000181',
        endereco: 'Rua Central, 100',
        contato: 'contato@empresa.test',
      },
    });
    const segunda = await migrationClient.filial.create({
      data: {
        empresaId: criada.empresa.id,
        nome: 'Loja Norte',
        cnpj: '00000000E08G12',
        endereco: 'Rua Norte, 200',
        contato: 'norte@empresa.test',
      },
    });

    let transacoesProntas = 0;
    let liberarTransacoes!: () => void;
    const barreira = new Promise<void>((resolve) => {
      liberarTransacoes = resolve;
    });
    const inativar = (filialId: string) =>
      migrationClient.$transaction(async (transaction) => {
        await transaction.filial.update({
          where: { id: filialId },
          data: { ativa: false },
        });
        transacoesProntas += 1;
        if (transacoesProntas === 2) liberarTransacoes();
        await barreira;
      });

    const resultados = await Promise.allSettled([
      inativar(criada.primeiraFilial.id),
      inativar(segunda.id),
    ]);

    expect(resultados.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const rejeitado = resultados.find(
      (resultado): resultado is PromiseRejectedResult =>
        resultado.status === 'rejected',
    );
    expect(rejeitado).toBeDefined();
    expect(String(rejeitado?.reason)).toMatch(
      /empresa deve possuir ao menos uma filial ativa/,
    );
    await expect(
      migrationClient.filial.count({
        where: { empresaId: criada.empresa.id, ativa: true },
      }),
    ).resolves.toBe(1);
  });

  it('rejeita strings obrigatórias vazias ou preenchidas apenas com espaços', async () => {
    const cenarios = [
      { nome: '', endereco: 'Rua A', contato: 'Contato A' },
      { nome: '   ', endereco: 'Rua A', contato: 'Contato A' },
      { nome: 'Loja', endereco: '', contato: 'Contato A' },
      { nome: 'Loja', endereco: '   ', contato: 'Contato A' },
      { nome: 'Loja', endereco: 'Rua A', contato: '' },
      { nome: 'Loja', endereco: 'Rua A', contato: '   ' },
    ];

    for (const cenario of cenarios) {
      await expect(
        criarEmpresa.execute({
          ...cadastroEmpresaParaTeste('11222333000181'),
          primeiraFilial: {
            nome: cenario.nome,
            cnpj: '11222333000181',
            endereco: cenario.endereco,
            contato: cenario.contato,
          },
        }),
      ).rejects.toThrow(/Campos obrigatórios da filial não podem ser vazios/);
    }
  });

  it('normaliza strings válidas contendo espaços nas extremidades', async () => {
    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: '  Loja Espaço  ',
        cnpj: '11222333000181',
        endereco: '  Rua com Espaço  ',
        contato: '  contato@espaco.test  ',
      },
    });

    const persistida = await migrationClient.filial.findUniqueOrThrow({
      where: { id: criada.primeiraFilial.id },
    });

    expect(persistida.nome).toBe('Loja Espaço');
    expect(persistida.endereco).toBe('Rua com Espaço');
    expect(persistida.contato).toBe('contato@espaco.test');
  });

  it('impede mass assignment de propriedades internas', async () => {
    const payloadAdversarial: CriarEmpresaInput['primeiraFilial'] & {
      id: string;
      empresaId: string;
      empresa_id: string;
      ativa: boolean;
      createdAt: Date;
      updatedAt: Date;
    } = {
      nome: 'Loja Mass Assignment',
      cnpj: '11222333000181',
      endereco: 'Rua Teste',
      contato: 'teste@mass.test',
      id: '00000000-0000-4000-8000-000000000000',
      empresaId: '00000000-0000-4000-8000-111111111111',
      empresa_id: '00000000-0000-4000-8000-222222222222',
      ativa: false,
      createdAt: new Date('1999-01-01'),
      updatedAt: new Date('1999-01-01'),
    };

    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste(payloadAdversarial.cnpj),
      primeiraFilial: payloadAdversarial,
    });

    const persistida = await migrationClient.filial.findUniqueOrThrow({
      where: { id: criada.primeiraFilial.id },
    });

    expect(persistida.id).not.toBe('00000000-0000-4000-8000-000000000000');
    expect(persistida.empresaId).not.toBe(
      '00000000-0000-4000-8000-111111111111',
    );
    expect(persistida.empresaId).not.toBe(
      '00000000-0000-4000-8000-222222222222',
    );
    expect(persistida.empresaId).toBe(criada.empresa.id);
    expect(persistida.ativa).toBe(true);
    expect(persistida.createdAt.getFullYear()).not.toBe(1999);
    expect(persistida.updatedAt.getFullYear()).not.toBe(1999);
  });

  it('impede excluir a última filial ativa de uma empresa', async () => {
    const criada = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja Centro',
        cnpj: '11222333000181',
        endereco: 'Rua Central',
        contato: 'contato@test',
      },
    });

    await expect(
      migrationClient.filial.delete({
        where: { id: criada.primeiraFilial.id },
      }),
    ).rejects.toThrow(
      /empresa deve possuir ao menos uma filial ativa|Foreign key constraint violated/,
    );

    await expect(
      migrationClient.filial.count({
        where: { id: criada.primeiraFilial.id },
      }),
    ).resolves.toBe(1);
  });

  it('impede mover a única filial ativa para outra empresa', async () => {
    const empresaA = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000181'),
      primeiraFilial: {
        nome: 'Loja A',
        cnpj: '11222333000181',
        endereco: 'Rua A',
        contato: 'a@test',
      },
    });
    const empresaB = await criarEmpresa.execute({
      ...cadastroEmpresaParaTeste('11222333000262'),
      primeiraFilial: {
        nome: 'Loja B',
        cnpj: '11222333000262',
        endereco: 'Rua B',
        contato: 'b@test',
      },
    });

    await expect(
      migrationClient.filial.update({
        where: { id: empresaA.primeiraFilial.id },
        data: { empresaId: empresaB.empresa.id },
      }),
    ).rejects.toThrow(
      /empresa deve possuir ao menos uma filial ativa|Foreign key constraint violated/,
    );

    await expect(
      migrationClient.filial.findUniqueOrThrow({
        where: { id: empresaA.primeiraFilial.id },
        select: { empresaId: true, ativa: true },
      }),
    ).resolves.toEqual({ empresaId: empresaA.empresa.id, ativa: true });
    await expect(
      migrationClient.filial.count({
        where: { empresaId: empresaA.empresa.id },
      }),
    ).resolves.toBe(1);
    await expect(
      migrationClient.filial.count({
        where: { empresaId: empresaB.empresa.id },
      }),
    ).resolves.toBe(1);
    await expect(
      migrationClient.empresa.count({
        where: { id: { in: [empresaA.empresa.id, empresaB.empresa.id] } },
      }),
    ).resolves.toBe(2);
  });
});
