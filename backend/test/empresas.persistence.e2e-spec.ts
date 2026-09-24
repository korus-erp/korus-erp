import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Pool } from 'pg';
import { CriarEmpresaService } from '../src/empresas/application/criar-empresa.service.js';
import { PrismaEmpresasRepository } from '../src/empresas/infrastructure/prisma-empresas.repository.js';
import { PrismaService } from '../src/database/prisma.service.js';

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
      new PrismaEmpresasRepository(runtimeDatabase),
    );
  });

  beforeEach(async () => {
    await migrationClient.$executeRaw`TRUNCATE TABLE "filiais", "empresas"`;
  });

  afterAll(async () => {
    await runtimeDatabase.onModuleDestroy();
    await migrationClient.$disconnect();
    await migrationPool.end();
  });

  it('cria a empresa e sua primeira filial ativa na mesma transação', async () => {
    const criada = await criarEmpresa.execute({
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
  });

  it('permite múltiplas filiais da mesma empresa', async () => {
    const criada = await criarEmpresa.execute({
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
      primeiraFilial: {
        nome: 'Loja Existente',
        cnpj: '11222333000181',
        endereco: 'Rua Um, 1',
        contato: 'um@empresa.test',
      },
    });

    await expect(
      criarEmpresa.execute({
        primeiraFilial: {
          nome: 'Loja Duplicada',
          cnpj: '11222333000181',
          endereco: 'Rua Dois, 2',
          contato: 'dois@empresa.test',
        },
      }),
    ).rejects.toThrow();

    await expect(migrationClient.empresa.count()).resolves.toBe(1);
    await expect(migrationClient.filial.count()).resolves.toBe(1);
  });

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
    ).rejects.toThrow();

    await expect(migrationClient.filial.count()).resolves.toBe(0);
  });

  it('rejeita empresa persistida sem uma filial ativa', async () => {
    await expect(
      migrationClient.$transaction(async (transaction) => {
        await transaction.empresa.create({ data: {} });
      }),
    ).rejects.toThrow();

    await expect(migrationClient.empresa.count()).resolves.toBe(0);
  });

  it('impede inativar a última filial ativa da empresa', async () => {
    const criada = await criarEmpresa.execute({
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
    ).rejects.toThrow();

    await expect(
      migrationClient.filial.findUniqueOrThrow({
        where: { id: criada.primeiraFilial.id },
        select: { ativa: true },
      }),
    ).resolves.toEqual({ ativa: true });
  });

  it('serializa inativações concorrentes e preserva uma filial ativa', async () => {
    const criada = await criarEmpresa.execute({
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
    await expect(
      migrationClient.filial.count({
        where: { empresaId: criada.empresa.id, ativa: true },
      }),
    ).resolves.toBe(1);
  });
});
