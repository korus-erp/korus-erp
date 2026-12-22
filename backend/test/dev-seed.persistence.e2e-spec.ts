import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { verificarSenha } from '../src/identidades/domain/senha.js';
import { DevelopmentSeeder } from '../src/dev-seed/development-seeder.js';
import { seedCompanies, seedId } from '../src/dev-seed/seed-data.js';

describe('seed de desenvolvimento no PostgreSQL descartável', () => {
  let pool: Pool;
  let database: PrismaClient;
  const password = 'SenhaLocal123';

  beforeAll(async () => {
    if (
      !process.env.TEST_MIGRATION_DATABASE_URL ||
      !process.env.TEST_DATABASE_URL
    ) {
      throw new Error('Banco descartável não configurado.');
    }
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    await database.$connect();
    const [target] = await database.$queryRaw<
      Array<{ name: string }>
    >`SELECT current_database() AS name`;
    if (!/^korus_test_[a-z0-9_]+$/.test(target.name))
      throw new Error('Banco de teste descartável obrigatório.');
  });

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.reconciliacoes_estoque, "chaves_estoque", "movimentos_locais", "saldos_locais", "locais_estoque", "convites_administrador", "convite_limites", "eventos_auditoria", "eventos_autenticacao", "sessoes", "usuario_filial_historico", "usuario_credenciais", "usuarios", "identificadores_imei", "unidades_fisicas", "movimentos_estoque", "saldos_estoque", "produtos", "filiais", "categorias", public.empresas_modulos, public.empresas_configuracoes_modulares, "empresas"`;
  });

  afterAll(async () => {
    await database?.$disconnect();
    await pool?.end();
  });

  it('insere cadastro, login e estoque consistente em uma transação; repetir não duplica', async () => {
    const seeder = new DevelopmentSeeder(database);
    expect(await seeder.run(password)).toBe('created');
    const companies = await database.empresa.findMany({
      where: { id: { in: seedCompanies.map((company) => company.id) } },
      include: { filiais: true, usuarios: { include: { credencial: true } } },
    });
    expect(companies).toHaveLength(2);
    expect(
      companies.map((company) => company.filiais.length).sort((a, b) => a - b),
    ).toEqual([2, 3]);
    expect(
      companies.map((company) => company.usuarios.length).sort((a, b) => a - b),
    ).toEqual([3, 4]);
    for (const company of companies) {
      const admins = company.usuarios.filter(
        (user) => user.perfil === 'ADMINISTRADOR',
      );
      expect(admins).toHaveLength(1);
      expect(admins[0].filialId).toBeNull();
      for (const user of company.usuarios) {
        expect(user.estado).toBe('ATIVA');
        expect(user.habilitada).toBe(true);
        expect(user.credencial?.senhaHash).toMatch(/^scrypt\$/);
        expect(await verificarSenha(password, user.credencial!.senhaHash)).toBe(
          true,
        );
        if (user.perfil === 'OPERACIONAL') {
          expect(company.filiais.map((branch) => branch.id)).toContain(
            user.filialId,
          );
          expect(
            await database.usuarioFilialHistorico.count({
              where: { usuarioId: user.id, encerradoEm: null },
            }),
          ).toBe(1);
        }
      }
    }
    const products = seedCompanies.flatMap((company) =>
      company.branches.flatMap((branch) => branch.products),
    );
    expect(
      await database.categoria.count({
        where: {
          id: {
            in: seedCompanies.flatMap((company) =>
              company.categories.map((category) => category.id),
            ),
          },
        },
      }),
    ).toBe(4);
    expect(
      await database.produto.count({
        where: { id: { in: products.map((product) => product.id) } },
      }),
    ).toBe(10);
    for (const product of products) {
      const balance = await database.saldoEstoque.findFirstOrThrow({
        where: { produtoId: product.id },
      });
      const local = await database.saldoLocal.findFirstOrThrow({
        where: { produtoId: product.id },
      });
      const movement = await database.movimentoEstoque.findUniqueOrThrow({
        where: { id: seedId(`registro-movimento:${product.id}`) },
      });
      expect(balance.quantidadeDisponivel).toBe(product.quantity);
      expect(local.quantidade).toBe(product.quantity);
      expect(movement.disponivelAnterior).toBe(0);
      expect(movement.disponivelPosterior).toBe(product.quantity);
      expect(movement.unidadesIds).toHaveLength(product.units.length);
      expect(
        await database.unidadeFisica.count({
          where: { produtoId: product.id, classificacaoAtual: 'PROPRIO_LOJA' },
        }),
      ).toBe(product.units.length);
    }
    const before = await database.eventoAuditoria.count();
    expect(await seeder.run(password)).toBe('already-exists');
    expect(await database.eventoAuditoria.count()).toBe(before);
    const audits = await database.eventoAuditoria.findMany({
      where: { atorIdentificadorTecnico: 'korus.dev.seed.v1' },
    });
    expect(JSON.stringify(audits)).not.toContain(password);
    const runtime = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    try {
      const result = await runtime.query<{ total: string }>(
        'SELECT count(*) AS total FROM public.produtos',
      );
      expect(Number(result.rows[0].total)).toBe(0);
    } finally {
      await runtime.end();
    }
  });
});
