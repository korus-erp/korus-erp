import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { AuthorizedTenantTransactionExecutor } from '../src/authorization/authorized-transaction-executor.js';
import type { TenantAuthorizationContext } from '../src/authorization/authorization-context.js';
import { prismaTransactionOperation } from '../src/database/prisma-transaction-executors.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { OrdensServicoRepository } from '../src/ordens-servico/ordens-servico.repository.js';
import { OrdensServicoService } from '../src/ordens-servico/ordens-servico.service.js';
import type { FilialAuthorizationContext } from '../src/authorization/authorization-context.js';

import {
  inserirRecepcaoSql,
  inserirPropostaSql,
  inserirAuditoriaSql,
  type OsSqlContext,
} from './os-sql.fixture.js';

const origin = 'http://localhost:3000';
const CPF = '529.982.247-25';
const IMEI = '490154203237518';

describe('ordens-servico HTTP/PostgreSQL', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtime: Pool;
  let senhaHash: string;

  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('Banco descartável obrigatório.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    runtime = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha('senha-de-teste');
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureAuthHttp(app, config);
    await app.init();
  });

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes,
      public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas`;
  });

  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function tenant() {
    return database.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: cadastroPersistidoParaTeste(),
      });
      const filiais = await Promise.all(
        ['Centro', 'Norte', 'Inativa'].map((nome, i) =>
          tx.filial.create({
            data: {
              empresaId: empresa.id,
              nome,
              cnpj:
                i === 0
                  ? empresa.cnpj
                  : `${empresa.cnpj.slice(0, 8)}${String(i).padStart(6, '0')}`,
              endereco: 'Rua teste',
              contato: 'Teste',
              ativa: i !== 2,
            },
          }),
        ),
      );
      const categoria = await tx.categoria.create({
        data: { empresaId: empresa.id, nome: 'Aparelhos' },
      });
      return { empresa, filiais, categoria };
    });
  }

  async function session(
    perfil: UsuarioPerfil,
    empresaId: string | null,
    filialId: string | null = null,
  ) {
    const user = await database.usuario.create({
      data: {
        nome: 'Teste',
        email: `${randomUUID()}@test`,
        perfil,
        empresaId,
        filialId,
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash } },
      },
    });
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha: 'senha-de-teste' },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find((c) => c.name === 'korus_session');
    if (!cookie) throw new Error('Cookie obrigatório.');
    return {
      user,
      headers: { origin, cookie: `korus_session=${cookie.value}` },
    };
  }

  function url(empresaId: string, filialId: string) {
    return `/empresas/${empresaId}/filiais/${filialId}/ordens-servico`;
  }

  function recepcao(extra: Record<string, unknown> = {}) {
    return {
      chaveIdempotencia: randomUUID(),
      cliente: { cpf: CPF, nome: 'João da Silva', telefone: '(11) 98888-7777' },
      aparelho: {
        marca: 'Samsung',
        modelo: 'Galaxy A15',
        identificadores: [{ tipo: 'IMEI', valor: IMEI }],
      },
      defeitoRelatado: 'Tela trincada',
      checklist: [{ item: 'Tela', condicao: 'Trincada' }],
      ...extra,
    };
  }

  function orcamento(extra: Record<string, unknown> = {}) {
    return {
      chaveIdempotencia: randomUUID(),
      tipo: 'ORCAMENTO',
      diagnostico: 'Tela trincada; substituição recomendada.',
      itens: [
        { descricao: 'Tela original', quantidade: 1, valorUnitario: '299.90' },
        { descricao: 'Mão de obra', quantidade: 2, valorUnitario: '49.90' },
      ],
      ...extra,
    };
  }

  async function post(
    headers: Record<string, string>,
    target: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({ method: 'POST', url: target, headers, payload });
  }

  async function withRuntimeContext<T>(
    empresaId: string,
    filialId: string,
    usuarioId: string,
    operation: (client: PoolClient) => Promise<T>,
    perfil: UsuarioPerfil = 'ADMINISTRADOR',
  ): Promise<T> {
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_usuario_id', $1, true),
                set_config('app.current_perfil', $4, true),
                set_config('app.current_empresa_id', $2, true),
                set_config('app.current_filial_id', $3, true),
                set_config('app.current_access', 'READ_WRITE', true)`,
        [usuarioId, empresaId, filialId, perfil],
      );
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function sqlContext() {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const ctx: OsSqlContext = {
      empresaId: dados.empresa.id,
      filialId: dados.filiais[0].id,
      usuarioId: admin.user.id,
    };
    const run = <T>(op: (client: PoolClient) => Promise<T>) =>
      withRuntimeContext(ctx.empresaId, ctx.filialId, ctx.usuarioId, op);
    return { ctx, run, dados, admin };
  }

  it('SQL adversarial: confirma recepção e publicação v1 completas com runtime', async () => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    await run((c) => inserirPropostaSql(c, ctx, osId));
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: 'ORDEM_SERVICO' },
      }),
    ).toBe(2);
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('AGUARDANDO_DECISAO');
  });

  it.each([
    'EM_DIAGNOSTICO',
    'AGUARDANDO_DECISAO',
    'AUTORIZADA',
    'EM_EXECUCAO',
    'EM_TERCEIRO',
    'PRONTA_PARA_RETIRADA',
    'RECUSADA_AGUARDANDO_RETIRADA',
    'ENCERRADA',
  ])('SQL adversarial: INSERT inicial %s é negado', async (situacao) => {
    const { ctx, run } = await sqlContext();
    await expect(
      run((c) => inserirRecepcaoSql(c, ctx, { situacao })),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await database.ordemServico.count()).toBe(0);
    expect(await database.chaveOs.count()).toBe(0);
  });

  it.each(['checklist', 'custodia', 'recibo', 'auditoria'] as const)(
    'SQL adversarial: COMMIT sem %s reverte recepção completa',
    async (omitir) => {
      const { ctx, run } = await sqlContext();
      let statementsCompleted = false;
      await expect(
        run(async (c) => {
          await inserirRecepcaoSql(c, ctx, { omitir });
          statementsCompleted = true;
        }),
      ).rejects.toMatchObject({ code: '23514' });
      expect(statementsCompleted).toBe(true);
      expect(await database.ordemServico.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: 'ORDEM_SERVICO' },
        }),
      ).toBe(0);
      expect(await database.chaveOs.count()).toBe(0);
    },
  );

  it.each([
    { recibo: { situacao: 'EM_EXECUCAO' } },
    {
      recibo: {
        cliente: { cpf: '11111111111', nome: 'Outro', telefone: '11988887777' },
      },
    },
    { recibo: { custodiaAbertaEm: '2000-01-01T00:00:00.000Z' } },
    { recibo: { custodiaAbertaEm: 'data inválida' } },
    { depois: { cliente: { nome: 'Não deve constar', cpf: '52998224725' } } },
    {
      depois: {
        aparelho: { quantidadeIdentificadores: 0, aninhado: { imei: IMEI } },
      },
    },
  ])(
    'SQL adversarial: rejeita recibo/auditoria inconsistentes %#',
    async (options) => {
      const { ctx, run } = await sqlContext();
      await expect(
        run((c) => inserirRecepcaoSql(c, ctx, options)),
      ).rejects.toMatchObject({ code: '23514' });
      expect(await database.ordemServico.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: 'ORDEM_SERVICO' },
        }),
      ).toBe(0);
    },
  );

  it.each([
    'ENTREGA_CLIENTE',
    'SAIDA_TERCEIRO',
    'RETORNO_FILIAL',
    'RECEBIMENTO_FILIAL',
  ])('SQL adversarial: custódia %s fora da recepção é negada', async (tipo) => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    await expect(
      run((c) =>
        c.query(
          `INSERT INTO ordens_servico_custodia_eventos(id,empresa_id,filial_id,os_id,tipo,responsavel_usuario_id)
        VALUES($1,$2,$3,$4,$5,$6)`,
          [
            randomUUID(),
            ctx.empresaId,
            ctx.filialId,
            osId,
            tipo,
            ctx.usuarioId,
          ],
        ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await database.ordemServicoCustodiaEvento.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: 'ORDEM_SERVICO' },
      }),
    ).toBe(1);
  });

  it.each(['identificadores', 'checklist_itens', 'recibo_eventos'])(
    'SQL adversarial: acréscimo tardio de %s é negado',
    async (tabela) => {
      const { ctx, run } = await sqlContext();
      const osId = await run((c) => inserirRecepcaoSql(c, ctx));
      const statement =
        tabela === 'identificadores'
          ? "INSERT INTO ordens_servico_identificadores(id,empresa_id,filial_id,os_id,tipo,valor) VALUES($1,$2,$3,$4,'SERIAL','Tardio')"
          : tabela === 'checklist_itens'
            ? "INSERT INTO ordens_servico_checklist_itens(id,empresa_id,filial_id,os_id,sequencia,item,condicao) VALUES($1,$2,$3,$4,2,'Tardio','Tardio')"
            : "INSERT INTO ordens_servico_recibo_eventos(id,empresa_id,filial_id,os_id,versao,conteudo,gerado_por) VALUES($1,$2,$3,$4,3,'{}',$5)";
      await expect(
        run((c) =>
          c.query(statement, [
            randomUUID(),
            ctx.empresaId,
            ctx.filialId,
            osId,
            ...(tabela === 'recibo_eventos' ? [ctx.usuarioId] : []),
          ]),
        ),
      ).rejects.toMatchObject({ code: '23514' });
    },
  );

  it.each([
    { rascunho: true },
    { total: '11.00' },
    { semItens: true },
    { semAuditoria: true },
    { numero: 2 },
  ])(
    'SQL adversarial: proposta incompleta ou contraditória %# não confirma',
    async (options) => {
      const { ctx, run } = await sqlContext();
      const osId = await run((c) => inserirRecepcaoSql(c, ctx));
      await expect(
        run((c) => inserirPropostaSql(c, ctx, osId, options)),
      ).rejects.toMatchObject({ code: '23514' });
      expect(await database.ordemServicoProposta.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(1);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: 'ORDEM_SERVICO' },
        }),
      ).toBe(1);
    },
  );

  it('SQL adversarial: auditoria avulsa não pode se apoiar em recibo de transação anterior', async () => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    await expect(
      run((c) =>
        inserirAuditoriaSql(c, ctx, osId, 'ABRIR_OS_RECEPCAO', {}, {}),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: 'ORDEM_SERVICO' },
      }),
    ).toBe(1);
  });

  it('SQL adversarial: matriz efetiva de privilégios e funções privadas', async () => {
    const tables = [
      'ordens_servico',
      'ordens_servico_identificadores',
      'ordens_servico_checklist_itens',
      'ordens_servico_custodia_eventos',
      'ordens_servico_propostas',
      'ordens_servico_proposta_itens',
      'ordens_servico_recibo_eventos',
      'chaves_os',
      'eventos_auditoria',
    ];
    for (const table of tables) {
      const { rows } = await runtime.query(
        `SELECT has_table_privilege(current_user,$1,'SELECT') AS s,
        has_table_privilege(current_user,$1,'INSERT') AS i, has_table_privilege(current_user,$1,'UPDATE') AS u,
        has_any_column_privilege(current_user,$1,'UPDATE') AS cu,has_table_privilege(current_user,$1,'DELETE') AS d,
        has_table_privilege(current_user,$1,'TRUNCATE') AS t,
        has_table_privilege(current_user,$1,'TRIGGER') AS trigger,
        has_table_privilege(current_user,$1,'REFERENCES') AS references`,
        [table],
      );
      expect(rows[0], table).toEqual({
        s: !['chaves_os', 'eventos_auditoria'].includes(table),
        i: table !== 'chaves_os',
        u: false,
        cu: ['ordens_servico', 'ordens_servico_propostas'].includes(table),
        d: false,
        t: false,
        trigger: false,
        references: false,
      });
      const flags = await runtime.query(
        'SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass',
        [table],
      );
      expect(flags.rows[0]).toEqual({
        relrowsecurity: true,
        relforcerowsecurity: true,
      });
      if (!['ordens_servico', 'ordens_servico_propostas'].includes(table))
        await expect(
          runtime.query(
            `UPDATE public.${table} SET ${table === 'chaves_os' ? 'chave' : 'id'}=gen_random_uuid()`,
          ),
        ).rejects.toMatchObject({ code: '42501' });
      await expect(
        runtime.query(`DELETE FROM public.${table}`),
      ).rejects.toMatchObject({ code: '42501' });
    }
    const { rows } =
      await runtime.query(`SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace
      AND (proname LIKE 'korus_os_%' OR proname='korus_reservar_chave_os') AND has_function_privilege(current_user,oid,'EXECUTE')`);
    expect(rows.map((row) => row.proname).sort((a: string, b: string) =>
      a.localeCompare(b))).toEqual([
      'korus_os_consultar_link',
      'korus_os_decidir_link',
      'korus_os_decidir_presencial',
      'korus_os_emitir_link',
      'korus_os_links_revogados_publicacao',
      'korus_os_revogar_link',
    ].sort());
    const version = await runtime.query('SHOW server_version_num');
    expect(Number(version.rows[0].server_version_num)).toBeGreaterThanOrEqual(
      180000,
    );
    expect(Number(version.rows[0].server_version_num)).toBeLessThan(190000);
    await expect(
      runtime.query('SET session_replication_role=replica'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('ALTER TABLE ordens_servico DISABLE TRIGGER ALL'),
    ).rejects.toMatchObject({ code: '42501' });
    const roles = await runtime.query(
      'SELECT rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname=current_user',
    );
    expect(roles.rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
    });
  });

  it('SQL adversarial: publicações concorrentes runtime confirmam apenas um agregado', async () => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    const results = await Promise.allSettled([
      run((c) => inserirPropostaSql(c, ctx, osId)),
      run((c) => inserirPropostaSql(c, ctx, osId)),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoPropostaItem.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(2);
  });

  it('SQL adversarial: status da proposta não permite fabricar autorização', async () => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    await expect(
      run(async (c) => {
        const id = await inserirPropostaSql(c, ctx, osId, { rascunho: true });
        await c.query(
          "UPDATE ordens_servico_propostas SET situacao='AUTORIZADA' WHERE id=$1",
          [id],
        );
      }),
    ).rejects.toMatchObject({ code: '23514' });
    const propostaId = await run((c) => inserirPropostaSql(c, ctx, osId));
    await expect(run((c) =>
      c.query(
        "UPDATE ordens_servico_propostas SET situacao='AUTORIZADA' WHERE id=$1",
        [propostaId],
      ),
    )).rejects.toMatchObject({ code: '23514' });
    await expect(
      run((c) =>
        c.query(
          'UPDATE ordens_servico_propostas SET valor_total=1 WHERE id=$1',
          [propostaId],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      run((c) =>
        c.query('UPDATE ordens_servico SET id=$1 WHERE id=$2', [
          randomUUID(),
          osId,
        ]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('SQL adversarial: leituras e escritas de todos os filhos respeitam tenant e filial', async () => {
    const { ctx, run, dados, admin } = await sqlContext();
    const resposta = await post(
      admin.headers,
      url(ctx.empresaId, ctx.filialId),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(201);
    const osId = resposta.json().ordemServico.id as string;
    await run((c) => inserirPropostaSql(c, ctx, osId));
    const outra = await sqlContext();
    for (const escopo of [
      outra.ctx,
      { ...ctx, filialId: dados.filiais[1].id },
    ]) {
      await withRuntimeContext(
        escopo.empresaId,
        escopo.filialId,
        escopo.usuarioId,
        async (c) => {
          for (const table of [
            'ordens_servico',
            'ordens_servico_identificadores',
            'ordens_servico_checklist_itens',
            'ordens_servico_custodia_eventos',
            'ordens_servico_propostas',
            'ordens_servico_proposta_itens',
            'ordens_servico_recibo_eventos',
          ]) {
            const result = await c.query(`SELECT * FROM public.${table}`);
            expect(result.rows, table).toEqual([]);
          }
          expect(
            (
              await c.query(
                "UPDATE ordens_servico SET situacao='EM_EXECUCAO' WHERE id=$1",
                [osId],
              )
            ).rowCount,
          ).toBe(0);
          expect(
            (
              await c.query(
                "UPDATE ordens_servico_propostas SET situacao='AUTORIZADA' WHERE os_id=$1",
                [osId],
              )
            ).rowCount,
          ).toBe(0);
        },
      );
      await expect(
        withRuntimeContext(
          escopo.empresaId,
          escopo.filialId,
          escopo.usuarioId,
          (c) => inserirRecepcaoSql(c, ctx),
        ),
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('SQL adversarial: auditoria não pode inventar o estado anterior da publicação', async () => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    await expect(
      run((c) => inserirPropostaSql(c, ctx, osId, { antes: 'EM_DIAGNOSTICO' })),
    ).rejects.toMatchObject({
      code: '23514',
      message: 'estado anterior da auditoria difere da transição',
    });
    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(1);
  });

  it('SQL adversarial: Super Admin e filial inativa não acessam agregados', async () => {
    const { ctx, run, dados } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    const superAdmin = await session('SUPER_ADMIN', null);
    for (const acesso of [
      {
        usuarioId: superAdmin.user.id,
        filialId: ctx.filialId,
        perfil: 'SUPER_ADMIN' as const,
      },
      {
        usuarioId: ctx.usuarioId,
        filialId: dados.filiais[2].id,
        perfil: 'ADMINISTRADOR' as const,
      },
    ]) {
      await withRuntimeContext(
        ctx.empresaId,
        acesso.filialId,
        acesso.usuarioId,
        async (c) => {
          expect(
            (await c.query('SELECT id FROM ordens_servico WHERE id=$1', [osId]))
              .rows,
          ).toEqual([]);
        },
        acesso.perfil,
      );
      await expect(
        withRuntimeContext(
          ctx.empresaId,
          acesso.filialId,
          acesso.usuarioId,
          (c) =>
            inserirRecepcaoSql(c, {
              ...ctx,
              filialId: acesso.filialId,
              usuarioId: acesso.usuarioId,
            }),
          acesso.perfil,
        ),
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('SQL adversarial: INSERT somente da OS não confirma recepção parcial', async () => {
    const { ctx, run } = await sqlContext();
    let inserida = false;
    await expect(
      run(async (c) => {
        await inserirRecepcaoSql(c, ctx, { somenteOs: true });
        inserida = true;
      }),
    ).rejects.toMatchObject({ code: '23514' });
    expect(inserida).toBe(true);
    expect(await database.ordemServico.count()).toBe(0);
    expect(await database.chaveOs.count()).toBe(0);
  });

  it('SQL adversarial: INSERT em cada filho recusa empresa e filial divergentes', async () => {
    const { ctx, run, dados } = await sqlContext();
    const outro = await tenant();
    const escopos = [
      { empresaId: ctx.empresaId, filialId: dados.filiais[1].id },
      { empresaId: outro.empresa.id, filialId: outro.filiais[0].id },
    ];
    for (const escopo of escopos)
      for (const tabela of [
        'identificadores',
        'checklist_itens',
        'custodia_eventos',
        'propostas',
        'proposta_itens',
        'recibo_eventos',
        'auditoria',
      ]) {
        await expect(
          run(async (c) => {
            const osId = await inserirRecepcaoSql(c, ctx);
            const params = [
              randomUUID(),
              escopo.empresaId,
              escopo.filialId,
              osId,
            ];
            if (tabela === 'auditoria') {
              await inserirAuditoriaSql(
                c,
                { ...ctx, ...escopo },
                osId,
                'ABRIR_OS_RECEPCAO',
                {},
                {},
              );
              return;
            }
            if (tabela === 'proposta_itens') {
              const propostaId = await inserirPropostaSql(c, ctx, osId, {
                rascunho: true,
              });
              await c.query(
                `INSERT INTO ordens_servico_proposta_itens(id,empresa_id,filial_id,os_id,proposta_id,sequencia,descricao,quantidade,valor_unitario) VALUES($1,$2,$3,$4,$5,2,'Teste',1,1)`,
                [...params, propostaId],
              );
              return;
            }
            const suffix: Record<string, string> = {
              identificadores:
                "(id,empresa_id,filial_id,os_id,tipo,valor) VALUES($1,$2,$3,$4,'SERIAL','Teste')",
              checklist_itens:
                "(id,empresa_id,filial_id,os_id,sequencia,item,condicao) VALUES($1,$2,$3,$4,2,'Teste','Teste')",
              custodia_eventos:
                "(id,empresa_id,filial_id,os_id,tipo,responsavel_usuario_id) VALUES($1,$2,$3,$4,'RECEBIMENTO_FILIAL',$5)",
              propostas:
                "(id,empresa_id,filial_id,os_id,numero_versao,situacao,tipo,diagnostico,valor_total,chave_idempotencia,hash_conteudo,publicada_por) VALUES($1,$2,$3,$4,1,'RASCUNHO','PRECO_ACORDADO','Teste',1,gen_random_uuid(),repeat('a',64),$5)",
              recibo_eventos:
                "(id,empresa_id,filial_id,os_id,versao,conteudo,gerado_por) VALUES($1,$2,$3,$4,1,'{}',$5)",
            };
            if (
              ['custodia_eventos', 'propostas', 'recibo_eventos'].includes(
                tabela,
              )
            )
              params.push(ctx.usuarioId);
            await c.query(
              `INSERT INTO ordens_servico_${tabela} ${suffix[tabela]}`,
              params,
            );
          }),
        ).rejects.toMatchObject({
          // Os triggers de proposta/itens conferem a chave composta antes da policy.
          code:
            tabela === 'recibo_eventos'
              ? '23514'
              : tabela === 'proposta_itens'
              ? '23514'
              : tabela === 'propostas'
                ? '23503'
                : '42501',
        });
      }
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('SQL adversarial: proteção permanece após SET CONSTRAINTS e erro em savepoint', async () => {
    const { ctx, run } = await sqlContext();
    await expect(
      run(async (c) => {
        await c.query('SAVEPOINT tentativa');
        await c.query('ROLLBACK TO SAVEPOINT tentativa');
        await c.query('SET CONSTRAINTS ALL IMMEDIATE');
        await inserirRecepcaoSql(c, ctx);
      }),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('recebe OS na filial ativa com custódia, recibo e auditoria mínima', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const resposta = await post(admin.headers, target, recepcao());
    expect(resposta.statusCode, resposta.body).toBe(201);
    const corpo = resposta.json();
    expect(corpo.repetido).toBe(false);
    expect(corpo.ordemServico).toMatchObject({
      situacao: 'RECEBIDA',
      checklistEstruturaVersao: 1,
      cliente: { cpf: '52998224725', nome: 'João da Silva' },
      defeitoRelatado: 'Tela trincada',
    });
    expect(corpo.ordemServico.custodia).toEqual([
      {
        tipo: 'RECEBIMENTO_FILIAL',
        observacao: null,
        ocorridoEm: expect.any(String),
      },
    ]);
    expect(corpo.ordemServico.recibo.versao).toBe(1);
    expect(corpo.ordemServico.recibo.conteudo.situacao).toBe('RECEBIDA');
    expect(corpo.ordemServico.chaveIdempotencia).toBeUndefined();
    expect(corpo.ordemServico.hashConteudo).toBeUndefined();

    expect(await database.ordemServico.count()).toBe(1);
    expect(await database.ordemServicoChecklistItem.count()).toBe(1);
    expect(await database.ordemServicoIdentificador.count()).toBe(1);
    expect(await database.ordemServicoCustodiaEvento.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(await database.chaveOs.count()).toBe(1);

    const eventos = await database.eventoAuditoria.findMany({
      where: { acao: 'ABRIR_OS_RECEPCAO' },
    });
    expect(eventos).toHaveLength(1);
    expect(eventos[0].depois).toEqual({
      situacao: 'RECEBIDA',
      custodia: { tipo: 'RECEBIMENTO_FILIAL' },
      recibo: { versao: 1 },
      checklist: { quantidadeItens: 1 },
      aparelho: { quantidadeIdentificadores: 1 },
    });
  });

  it('não duplica dados pessoais, identificadores nem textos livres na auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const entrada = recepcao({
      aparelho: {
        marca: 'Samsung',
        modelo: 'Galaxy A15',
        identificadores: [
          { tipo: 'IMEI', valor: IMEI },
          { tipo: 'SERIAL', valor: 'SERIAL-PRIVADO-123' },
        ],
      },
      defeitoRelatado: 'Defeito informado com dado pessoal livre',
      checklist: [
        {
          item: 'Tela',
          condicao: 'Trincada',
          observacao: 'Observação privada',
        },
      ],
    });
    const criada = await post(admin.headers, target, entrada);
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id;
    const proposta = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento({
        itens: [
          {
            descricao: 'Texto livre privado',
            quantidade: 1,
            valorUnitario: '10.00',
          },
        ],
      }),
    );
    expect(proposta.statusCode, proposta.body).toBe(201);

    const eventos = await database.eventoAuditoria.findMany({
      where: { entidadeId: osId },
      orderBy: { ocorridoEm: 'asc' },
    });
    expect(eventos).toHaveLength(2);
    const auditoria = JSON.stringify(eventos.map((evento) => evento.depois));
    for (const valor of [
      'João da Silva',
      '52998224725',
      '11988887777',
      IMEI,
      'SERIAL-PRIVADO-123',
      'dado pessoal livre',
      'Observação privada',
      'Texto livre privado',
    ])
      expect(auditoria).not.toContain(valor);
    expect(eventos[1].depois).toMatchObject({
      proposta: { numeroVersao: 1, quantidadeItens: 1 },
    });
  });

  it('rejeita campos obrigatórios e inválidos com 400', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const invalidos = [
      recepcao({ cliente: { cpf: '529.982.247-26' } }),
      recepcao({ cliente: { nome: 'Ana', telefone: '(11) 98888-7777' } }),
      recepcao({
        cliente: { cpf: 52998224725, nome: 'Ana', telefone: '(11) 98888-7777' },
      }),
      recepcao({ cliente: { cpf: CPF, nome: 'Ana', telefone: '123' } }),
      recepcao({ defeitoRelatado: '  ' }),
      recepcao({ checklist: [] }),
      recepcao({
        aparelho: { marca: '', modelo: '', identificadores: [] },
      }),
      recepcao({
        aparelho: {
          marca: undefined,
          identificadores: [{ tipo: 'IMEI', valor: '123456789012345' }],
        },
      }),
      { ...recepcao(), observacaoGeral: 'x' },
    ];
    for (const payload of invalidos) {
      const resposta = await post(admin.headers, target, payload);
      expect(resposta.statusCode, resposta.body).toBe(400);
      expect(resposta.json().code).toBe('VALIDATION');
    }
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('recusa OS em filial de outra empresa e Super Admin', async () => {
    const empresaA = await tenant();
    const empresaB = await tenant();
    const adminA = await session('ADMINISTRADOR', empresaA.empresa.id);

    const cruzada = await post(
      adminA.headers,
      url(empresaB.empresa.id, empresaB.filiais[0].id),
      recepcao(),
    );
    expect(cruzada.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(0);

    const superAdmin = await session('SUPER_ADMIN', null);
    const superResposta = await post(
      superAdmin.headers,
      url(empresaA.empresa.id, empresaA.filiais[0].id),
      recepcao(),
    );
    expect(superResposta.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('recusa OS em filial inativa', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const resposta = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[2].id),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('isola OS entre filiais da mesma empresa no HTTP e no RLS de runtime', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const filialA = url(dados.empresa.id, dados.filiais[0].id);
    const filialB = url(dados.empresa.id, dados.filiais[1].id);
    const criada = await post(admin.headers, filialA, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id;

    const cruzada = await post(
      admin.headers,
      `${filialB}/${osId}/propostas`,
      orcamento(),
    );
    expect(cruzada.statusCode).toBe(404);
    const operacionalCruzado = await post(
      operacional.headers,
      filialB,
      recepcao(),
    );
    expect(operacionalCruzado.statusCode).toBe(403);

    const visivelA = await withRuntimeContext(
      dados.empresa.id,
      dados.filiais[0].id,
      admin.user.id,
      async (client) =>
        client.query<{ total: string }>(
          'SELECT COUNT(*)::text AS total FROM public.ordens_servico',
        ),
    );
    const visivelB = await withRuntimeContext(
      dados.empresa.id,
      dados.filiais[1].id,
      admin.user.id,
      async (client) =>
        client.query<{ total: string }>(
          'SELECT COUNT(*)::text AS total FROM public.ordens_servico',
        ),
    );
    expect(visivelA.rows[0].total).toBe('1');
    expect(visivelB.rows[0].total).toBe('0');
    expect(await database.ordemServicoProposta.count()).toBe(0);
  });

  it('replay idempotente não duplica OS, custódia, recibo ou auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const comando = recepcao();

    const primeira = await post(admin.headers, target, comando);
    expect(primeira.statusCode).toBe(201);
    expect(primeira.json().repetido).toBe(false);

    const repetida = await post(admin.headers, target, comando);
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json().repetido).toBe(true);
    expect(repetida.json().ordemServico.id).toBe(
      primeira.json().ordemServico.id,
    );

    expect(await database.ordemServico.count()).toBe(1);
    expect(await database.ordemServicoCustodiaEvento.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(await database.chaveOs.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'ABRIR_OS_RECEPCAO' },
      }),
    ).toBe(1);
  });

  it('rejeita chave reutilizada com conteúdo incompatível, inclusive CPF fora do hash', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const comando = recepcao();

    const primeira = await post(admin.headers, target, comando);
    expect(primeira.statusCode).toBe(201);

    const cpfDiferente = await post(admin.headers, target, {
      ...comando,
      cliente: { ...comando.cliente, cpf: '111.444.777-35' },
    });
    expect(cpfDiferente.statusCode, cpfDiferente.body).toBe(409);
    expect(cpfDiferente.json().code).toBe('CONFLICT');

    const defeitoDiferente = await post(admin.headers, target, {
      ...comando,
      defeitoRelatado: 'Não liga',
    });
    expect(defeitoDiferente.statusCode).toBe(409);

    expect(await database.ordemServico.count()).toBe(1);
  });

  it('rejeita a mesma chave entre recepção e publicação de proposta com 409 de domínio', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const chaveCompartilhada = randomUUID();

    const criada = await post(
      admin.headers,
      target,
      recepcao({ chaveIdempotencia: chaveCompartilhada }),
    );
    expect(criada.statusCode).toBe(201);
    const osId = criada.json().ordemServico.id;

    const proposta = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento({ chaveIdempotencia: chaveCompartilhada }),
    );
    expect(proposta.statusCode, proposta.body).toBe(409);
    expect(proposta.json().code).toBe('CONFLICT');

    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.ordemServico.count()).toBe(1);
    expect(await database.chaveOs.count()).toBe(1);
  });

  it('publica proposta v1: transição, itens, total calculado, recibo v2 e auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id;

    const comando = orcamento();
    const resposta = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      comando,
    );
    expect(resposta.statusCode, resposta.body).toBe(201);
    const corpo = resposta.json();
    expect(corpo.repetido).toBe(false);
    expect(corpo.ordemServicoSituacao).toBe('AGUARDANDO_DECISAO');
    expect(corpo.proposta).toMatchObject({
      numeroVersao: 1,
      situacao: 'AGUARDANDO_DECISAO',
      tipo: 'ORCAMENTO',
      valorTotal: '399.70',
    });

    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoPropostaItem.count()).toBe(2);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    const os = await database.ordemServico.findUniqueOrThrow({
      where: { id: osId },
    });
    expect(os.situacao).toBe('AGUARDANDO_DECISAO');

    const recibo = await database.ordemServicoReciboEvento.findUniqueOrThrow({
      where: { osId_versao: { osId, versao: 2 } },
    });
    const conteudo = recibo.conteudo as { proposta: { valorTotal: string } };
    expect(conteudo.proposta.valorTotal).toBe('399.70');

    const eventos = await database.eventoAuditoria.findMany({
      where: { acao: 'PUBLICAR_PROPOSTA_OS' },
    });
    expect(eventos).toHaveLength(1);

    const repetida = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      comando,
    );
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json().repetido).toBe(true);
    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'PUBLICAR_PROPOSTA_OS' },
      }),
    ).toBe(1);
  });

  it('impede que operacional sem atribuição técnica registre diagnóstico', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(operacional.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id;

    const negada = await post(
      operacional.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(negada.statusCode).toBe(403);
    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);

    const permitida = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(permitida.statusCode, permitida.body).toBe(201);
  });

  it('admin atribui técnico da mesma filial e comandos técnicos exigem essa atribuição', async () => {
    const dados = await tenant();
    const outroTenant = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const adminOutroTenant = await session(
      'ADMINISTRADOR',
      outroTenant.empresa.id,
    );
    const tecnico = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const outraFilial = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[1].id,
    );
    const naoAtribuido = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;

    const diagnosticoOutroTenant = await post(
      adminOutroTenant.headers,
      `${target}/${osId}/diagnostico/iniciar`,
      {},
    );
    expect(diagnosticoOutroTenant.statusCode).toBe(403);

    const atribuicaoOperacional = await post(
      naoAtribuido.headers,
      `${target}/${osId}/tecnico`,
      { usuarioId: tecnico.user.id },
    );
    expect(atribuicaoOperacional.statusCode).toBe(403);

    const negada = await post(
      admin.headers,
      `${target}/${osId}/tecnico`,
      { usuarioId: outraFilial.user.id },
    );
    expect(negada.statusCode).toBe(403);

    const atribuida = await post(
      admin.headers,
      `${target}/${osId}/tecnico`,
      { usuarioId: tecnico.user.id },
    );
    expect(atribuida.statusCode, atribuida.body).toBe(201);
    expect(atribuida.json()).toMatchObject({
      repetido: false,
      ordemServico: {
        tecnicoUsuarioId: tecnico.user.id,
        tecnicoAtribuidoPor: admin.user.id,
      },
    });

    const repetida = await post(
      admin.headers,
      `${target}/${osId}/tecnico`,
      { usuarioId: tecnico.user.id },
    );
    expect(repetida.statusCode, repetida.body).toBe(201);
    expect(repetida.json().repetido).toBe(true);
    const auditoriaAtribuicao = await database.eventoAuditoria.findMany({
      where: {
        entidade: 'ORDEM_SERVICO_TECNICO',
        entidadeId: osId,
        acao: 'ATRIBUIR_TECNICO_OS',
      },
    });
    expect(auditoriaAtribuicao).toHaveLength(1);
    expect(auditoriaAtribuicao[0]).toMatchObject({
      atorUsuarioId: admin.user.id,
      antes: {
        tecnicoUsuarioId: null,
        tecnicoAtribuidoPor: null,
        tecnicoAtribuidoEm: null,
      },
      depois: {
        tecnicoUsuarioId: tecnico.user.id,
        tecnicoAtribuidoPor: admin.user.id,
      },
    });

    const iniciarNaoAtribuido = await post(
      naoAtribuido.headers,
      `${target}/${osId}/diagnostico/iniciar`,
      {},
    );
    expect(iniciarNaoAtribuido.statusCode).toBe(403);
    const iniciarAtribuido = await post(
      tecnico.headers,
      `${target}/${osId}/diagnostico/iniciar`,
      {},
    );
    expect(iniciarAtribuido.statusCode, iniciarAtribuido.body).toBe(201);
    expect(iniciarAtribuido.json()).toMatchObject({
      ordemServicoId: osId,
      situacao: 'EM_DIAGNOSTICO',
    });
  });

  it('terceirização exige proposta autorizada e registra saída/retorno com auditoria atômica', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const tecnico = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    await post(admin.headers, `${target}/${osId}/tecnico`, {
      usuarioId: tecnico.user.id,
    }).then((response) =>
      expect(response.statusCode, response.body).toBe(201),
    );

    const semAutorizacao = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/saida-terceiro`,
      { observacao: 'Oficina externa Alfa' },
    );
    expect(semAutorizacao.statusCode).toBe(409);

    const iniciarDiagnostico = await post(
      tecnico.headers,
      `${target}/${osId}/diagnostico/iniciar`,
      {},
    );
    expect(iniciarDiagnostico.statusCode, iniciarDiagnostico.body).toBe(201);
    const diagnostico = await post(
      tecnico.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(diagnostico.statusCode, diagnostico.body).toBe(201);
    const proposta = await post(
      admin.headers,
      `${target}/${osId}/decisoes/presencial`,
      {
        chaveIdempotencia: randomUUID(),
        numeroVersao: 1,
        tipo: 'AUTORIZADA',
        clienteIdentificacao: 'João da Silva',
        referenciaManifestacao: 'Autorização presencial da proposta 1.',
      },
    );
    expect(proposta.statusCode, proposta.body).toBe(201);

    const execucao = await post(
      tecnico.headers,
      `${target}/${osId}/execucao/iniciar`,
      {},
    );
    expect(execucao.statusCode, execucao.body).toBe(201);

    const nomePrestador = 'Oficina externa Alfa';
    const saida = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/saida-terceiro`,
      { observacao: nomePrestador },
    );
    expect(saida.statusCode, saida.body).toBe(201);
    expect(saida.json().ordemServicoSituacao).toBe('EM_TERCEIRO');
    const saidaRepetida = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/saida-terceiro`,
      { observacao: nomePrestador },
    );
    expect(saidaRepetida.statusCode).toBe(409);
    const filaExterna = await app.inject({
      method: 'GET',
      url: `${target}?situacao=EM_TERCEIRO`,
      headers: tecnico.headers,
    });
    expect(filaExterna.statusCode, filaExterna.body).toBe(200);
    expect(
      filaExterna.json().itens.map((ordem: { id: string }) => ordem.id),
    ).toContain(osId);

    const retorno = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/retorno-filial`,
      {},
    );
    expect(retorno.statusCode, retorno.body).toBe(201);
    expect(retorno.json().ordemServicoSituacao).toBe('EM_EXECUCAO');
    const retornoRepetido = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/retorno-filial`,
      {},
    );
    expect(retornoRepetido.statusCode).toBe(409);
    const filaDepoisDoRetorno = await app.inject({
      method: 'GET',
      url: `${target}?situacao=EM_TERCEIRO`,
      headers: tecnico.headers,
    });
    expect(filaDepoisDoRetorno.statusCode, filaDepoisDoRetorno.body).toBe(200);
    expect(
      filaDepoisDoRetorno.json().itens.map((ordem: { id: string }) => ordem.id),
    ).not.toContain(osId);
    expect(
      await database.ordemServicoCustodiaTerceiroEvento.count({
        where: { osId },
      }),
    ).toBe(2);
    const eventos = await database.eventoAuditoria.findMany({
      where: {
        entidade: 'ORDEM_SERVICO_CUSTODIA',
        acao: {
          in: [
            'REGISTRAR_SAIDA_TERCEIRO_OS',
            'REGISTRAR_RETORNO_TERCEIRO_OS',
          ],
        },
      },
    });
    expect(eventos).toHaveLength(2);
    expect(JSON.stringify(eventos)).not.toContain(nomePrestador);
    const detalhe = await app.inject({
      method: 'GET',
      url: `${target}/${osId}`,
      headers: tecnico.headers,
    });
    expect(detalhe.statusCode, detalhe.body).toBe(200);
    expect(detalhe.json().custodia.map((evento: { tipo: string }) => evento.tipo))
      .toEqual(['RECEBIMENTO_FILIAL', 'SAIDA_TERCEIRO', 'RETORNO_FILIAL']);
    expect(detalhe.json().custodia[1].observacao).toBe(nomePrestador);
  });

  it('RLS impede INSERT de proposta por operacional com credencial runtime', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const criada = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        operacional.user.id,
        async (client) =>
          client.query(
            `INSERT INTO public.ordens_servico_propostas
         (id, empresa_id, filial_id, os_id, numero_versao, situacao, tipo,
          diagnostico, valor_total, chave_idempotencia, hash_conteudo, publicada_por)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, 1,
                 'RASCUNHO', 'PRECO_ACORDADO', 'Diagnóstico indevido',
                 100.00, gen_random_uuid(), repeat('a', 64), $4::uuid)`,
            [dados.empresa.id, dados.filiais[0].id, osId, operacional.user.id],
          ),
        'OPERACIONAL',
      ),
    ).rejects.toThrow(/row-level security/);
    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.chaveOs.count()).toBe(1);
  });

  it('nega início técnico direto por operacional runtime sem atribuição', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const criada = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;

    const negada = await withRuntimeContext(
      dados.empresa.id,
      dados.filiais[0].id,
      operacional.user.id,
      (client) =>
        client.query(
          `UPDATE public.ordens_servico SET situacao = 'EM_DIAGNOSTICO' WHERE id = $1::uuid`,
          [osId],
        ),
      'OPERACIONAL',
    );
    expect(negada.rowCount).toBe(0);
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('RECEBIDA');
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(1);
  });

  it('nega execução técnica direta por operacional runtime sem atribuição', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id as string;
    const publicada = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(publicada.statusCode, publicada.body).toBe(201);
    const propostaId = publicada.json().proposta.id as string;
    await database.$transaction(async (tx) => {
      await tx.ordemServicoProposta.update({
        where: { id: propostaId },
        data: { situacao: 'AUTORIZADA' },
      });
      await tx.ordemServico.update({
        where: { id: osId },
        data: { situacao: 'AUTORIZADA' },
      });
    });

    const negada = await withRuntimeContext(
      dados.empresa.id,
      dados.filiais[0].id,
      operacional.user.id,
      (client) =>
        client.query(
          `UPDATE public.ordens_servico SET situacao = 'EM_EXECUCAO' WHERE id = $1::uuid`,
          [osId],
        ),
      'OPERACIONAL',
    );
    expect(negada.rowCount).toBe(0);
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('AUTORIZADA');
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(2);

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        (client) =>
          client.query(
            `UPDATE public.ordens_servico SET situacao = 'EM_EXECUCAO' WHERE id = $1::uuid`,
            [osId],
          ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('AUTORIZADA');
  });

  it('nega INSERT runtime de item após publicação da proposta', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id as string;
    const publicada = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(publicada.statusCode, publicada.body).toBe(201);
    const propostaId = publicada.json().proposta.id as string;

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        operacional.user.id,
        (client) =>
          client.query(
            `INSERT INTO public.ordens_servico_proposta_itens
             (id, empresa_id, filial_id, os_id, proposta_id, sequencia, descricao, quantidade, valor_unitario)
             VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, 3, 'Item indevido', 1, 10.00)`,
            [dados.empresa.id, dados.filiais[0].id, osId, propostaId],
          ),
        'OPERACIONAL',
      ),
    ).rejects.toThrow();
    expect(await database.ordemServicoPropostaItem.count()).toBe(2);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(2);
  });

  it('nega transições técnicas diretas também ao administrador runtime e preserva auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        (client) =>
          client.query(
            `UPDATE public.ordens_servico SET situacao = 'EM_DIAGNOSTICO' WHERE id = $1::uuid`,
            [osId],
          ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('RECEBIDA');
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(1);
  });

  it('rejeita publicação direta sem proposta nova, recibo e auditoria na mesma transação runtime', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const criada = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    await database.ordemServicoProposta.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        osId,
        numeroVersao: 1,
        situacao: 'AGUARDANDO_DECISAO',
        tipo: 'PRECO_ACORDADO',
        diagnostico: 'Diagnóstico preparado pelo migrador no teste',
        valorTotal: '10.00',
        chaveIdempotencia: randomUUID(),
        hashConteudo: 'a'.repeat(64),
        publicadaPor: admin.user.id,
      },
    });
    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        (client) =>
          client.query(
            `UPDATE public.ordens_servico SET situacao = 'AGUARDANDO_DECISAO' WHERE id = $1::uuid`,
            [osId],
          ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('RECEBIDA');
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(1);
  });

  it('nega INSERT de proposta já publicada e publicação isolada por runtime', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const criada = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const propostaId = randomUUID();
    const inserir = (client: PoolClient, situacao: string) =>
      client.query(
        `INSERT INTO public.ordens_servico_propostas
         (id, empresa_id, filial_id, os_id, numero_versao, situacao, tipo,
          diagnostico, valor_total, chave_idempotencia, hash_conteudo, publicada_por)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, $5::proposta_situacao,
                 'PRECO_ACORDADO', 'Diagnóstico', 10.00, $6::uuid, repeat('a', 64), $7::uuid)`,
        [
          propostaId,
          dados.empresa.id,
          dados.filiais[0].id,
          osId,
          situacao,
          randomUUID(),
          admin.user.id,
        ],
      );

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        (client) => inserir(client, 'AGUARDANDO_DECISAO'),
      ),
    ).rejects.toThrow(/row-level security/);

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        async (client) => {
          await inserir(client, 'RASCUNHO');
          await client.query(
            `UPDATE public.ordens_servico_propostas SET situacao = 'AGUARDANDO_DECISAO'
           WHERE id = $1::uuid`,
            [propostaId],
          );
        },
      ),
    ).rejects.toThrow(/OS: propostas incompatíveis com estado/);
    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(1);
  });

  it('nega INSERT concorrente e UPDATE/DELETE de itens publicados pelo administrador runtime', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const publicada = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(publicada.statusCode, publicada.body).toBe(201);
    const propostaId = publicada.json().proposta.id as string;
    const itens = await database.ordemServicoPropostaItem.findMany({
      where: { propostaId },
    });

    const tentativas = await Promise.allSettled(
      [3, 4].map((sequencia) =>
        withRuntimeContext(
          dados.empresa.id,
          dados.filiais[0].id,
          admin.user.id,
          (client) =>
            client.query(
              `INSERT INTO public.ordens_servico_proposta_itens
           (id, empresa_id, filial_id, os_id, proposta_id, sequencia, descricao, quantidade, valor_unitario)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'Item indevido', 1, 10.00)`,
              [
                dados.empresa.id,
                dados.filiais[0].id,
                osId,
                propostaId,
                sequencia,
              ],
            ),
        ),
      ),
    );
    expect(
      tentativas.every((tentativa) => tentativa.status === 'rejected'),
    ).toBe(true);
    for (const tentativa of tentativas) {
      if (tentativa.status === 'rejected')
        expect(String(tentativa.reason)).toContain(
          'itens de proposta publicada são imutáveis',
        );
    }

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        (client) =>
          client.query(
            `UPDATE public.ordens_servico_proposta_itens SET descricao = 'Alterado' WHERE id = $1::uuid`,
            [itens[0].id],
          ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        (client) =>
          client.query(
            `DELETE FROM public.ordens_servico_proposta_itens WHERE id = $1::uuid`,
            [itens[0].id],
          ),
      ),
    ).rejects.toThrow(/permission denied/);

    expect(
      await database.ordemServicoPropostaItem.count({ where: { propostaId } }),
    ).toBe(2);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: osId } }),
    ).toBe(2);
  });

  it('serializa INSERT de item com publicação concorrente da proposta', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const criada = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const proposta = await database.ordemServicoProposta.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        osId,
        numeroVersao: 1,
        situacao: 'RASCUNHO',
        tipo: 'ORCAMENTO',
        diagnostico: 'Diagnóstico de teste',
        valorTotal: '10.00',
        chaveIdempotencia: randomUUID(),
        hashConteudo: 'a'.repeat(64),
        publicadaPor: admin.user.id,
      },
    });
    const publicador = await pool.connect();
    const escritor = await runtime.connect();
    try {
      await publicador.query('BEGIN');
      await publicador.query(
        `UPDATE public.ordens_servico_propostas
         SET situacao = 'AGUARDANDO_DECISAO' WHERE id = $1::uuid`,
        [proposta.id],
      );
      await escritor.query('BEGIN');
      await escritor.query(
        `SELECT set_config('app.current_usuario_id', $1, true),
                set_config('app.current_empresa_id', $2, true),
                set_config('app.current_filial_id', $3, true),
                set_config('app.current_perfil', 'ADMINISTRADOR', true),
                set_config('app.current_access', 'READ_WRITE', true)`,
        [admin.user.id, dados.empresa.id, dados.filiais[0].id],
      );
      const tentativa = escritor
        .query(
          `INSERT INTO public.ordens_servico_proposta_itens
         (id, empresa_id, filial_id, os_id, proposta_id, sequencia, descricao, quantidade, valor_unitario)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, 'Item tardio', 1, 1.00)`,
          [dados.empresa.id, dados.filiais[0].id, osId, proposta.id],
        )
        .then(
          () => null,
          (error: unknown) => error,
        );
      await new Promise((resolve) => setTimeout(resolve, 50));
      await publicador.query('COMMIT');
      expect(String(await tentativa)).toContain(
        'itens de proposta publicada são imutáveis',
      );
      await escritor.query('ROLLBACK');
    } finally {
      await publicador.query('ROLLBACK');
      await escritor.query('ROLLBACK');
      publicador.release();
      escritor.release();
    }
    expect(
      await database.ordemServicoPropostaItem.count({
        where: { propostaId: proposta.id },
      }),
    ).toBe(0);
    expect(
      (
        await database.ordemServicoProposta.findUniqueOrThrow({
          where: { id: proposta.id },
        })
      ).situacao,
    ).toBe('AGUARDANDO_DECISAO');
  });

  it('não aceita taxa de diagnóstico declarada como previamente autorizada pelo HTTP', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode).toBe(201);
    const osId = criada.json().ordemServico.id;

    const negada = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento({
        taxaDiagnostico: { valor: '49.90', autorizadaPreviamente: true },
      }),
    );
    expect(negada.statusCode).toBe(409);
    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'PUBLICAR_PROPOSTA_OS' },
      }),
    ).toBe(0);
  });

  it('RLS impede taxa sem evidência também por INSERT direto com runtime administrador', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const criada = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;

    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        async (client) =>
          client.query(
            `INSERT INTO public.ordens_servico_propostas
         (id, empresa_id, filial_id, os_id, numero_versao, situacao, tipo,
          diagnostico, taxa_diagnostico, taxa_diagnostico_autorizada_previamente,
          valor_total, chave_idempotencia, hash_conteudo, publicada_por)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, 1,
                 'RASCUNHO', 'PRECO_ACORDADO', 'Diagnóstico tarifado',
                 49.90, true, 100.00, gen_random_uuid(), repeat('a', 64), $4::uuid)`,
            [dados.empresa.id, dados.filiais[0].id, osId, admin.user.id],
          ),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.chaveOs.count()).toBe(1);
  });

  it('serializa publicações concorrentes da mesma OS', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id;

    const respostas = await Promise.all([
      post(admin.headers, `${target}/${osId}/propostas`, orcamento()),
      post(admin.headers, `${target}/${osId}/propostas`, orcamento()),
    ]);
    expect(
      respostas.map((resposta) => resposta.statusCode).sort((a, b) => a - b),
    ).toEqual([201, 409]);
    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'PUBLICAR_PROPOSTA_OS' },
      }),
    ).toBe(1);
  });

  it('não libera execução por autorização de versão antiga após mudança material', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id as string;
    const publicada = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(publicada.statusCode, publicada.body).toBe(201);
    const propostaV1Id = publicada.json().proposta.id as string;

    // Estados das issues de decisão são preparados pelo migrador somente no
    // banco descartável; o fluxo HTTP dessas issues não pertence à S04-05.
    const propostaV2 = await database.$transaction(async (tx) => {
      await tx.ordemServicoProposta.update({
        where: { id: propostaV1Id },
        data: { situacao: 'AUTORIZADA' },
      });
      await tx.ordemServico.update({
        where: { id: osId },
        data: { situacao: 'AUTORIZADA' },
      });
      await tx.ordemServico.update({
        where: { id: osId },
        data: { situacao: 'AGUARDANDO_DECISAO' },
      });
      return tx.ordemServicoProposta.create({
        data: {
          empresaId: dados.empresa.id,
          filialId: dados.filiais[0].id,
          osId,
          numeroVersao: 2,
          situacao: 'AGUARDANDO_DECISAO',
          tipo: 'PRECO_ACORDADO',
          diagnostico: 'Mudança material de preço',
          valorTotal: '499.90',
          chaveIdempotencia: randomUUID(),
          hashConteudo: 'a'.repeat(64),
          publicadaPor: admin.user.id,
        },
      });
    });

    await expect(
      database.ordemServico.update({
        where: { id: osId },
        data: { situacao: 'AUTORIZADA' },
      }),
    ).rejects.toThrow(/versão vigente autorizada/);
    expect(
      (
        await database.ordemServico.findUniqueOrThrow({
          where: { id: osId },
        })
      ).situacao,
    ).toBe('AGUARDANDO_DECISAO');

    await database.$transaction(async (tx) => {
      await tx.ordemServicoProposta.update({
        where: { id: propostaV1Id },
        data: { situacao: 'SUBSTITUIDA' },
      });
      await tx.ordemServicoProposta.update({
        where: { id: propostaV2.id },
        data: { situacao: 'AUTORIZADA' },
      });
      await tx.ordemServico.update({
        where: { id: osId },
        data: { situacao: 'AUTORIZADA' },
      });
      await tx.ordemServico.update({
        where: { id: osId },
        data: { situacao: 'EM_EXECUCAO' },
      });
    });
    expect(
      (
        await database.ordemServico.findUniqueOrThrow({
          where: { id: osId },
        })
      ).situacao,
    ).toBe('EM_EXECUCAO');

    await expect(
      database.ordemServicoProposta.create({
        data: {
          empresaId: dados.empresa.id,
          filialId: dados.filiais[0].id,
          osId,
          numeroVersao: 3,
          situacao: 'AGUARDANDO_DECISAO',
          tipo: 'PRECO_ACORDADO',
          diagnostico: 'Outra mudança material',
          valorTotal: '599.90',
          chaveIdempotencia: randomUUID(),
          hashConteudo: 'b'.repeat(64),
          publicadaPor: admin.user.id,
        },
      }),
    ).rejects.toThrow();
    expect(await database.ordemServicoProposta.count()).toBe(2);
  });

  it('aceita preço acordado sem itens e publica versão material seguinte', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id;

    const termo = await post(admin.headers, `${target}/${osId}/propostas`, {
      chaveIdempotencia: randomUUID(),
      tipo: 'PRECO_ACORDADO',
      diagnostico: 'Troca de tela com preço previamente acordado.',
      valorTotal: '399.70',
      condicoesGarantia: '90 dias a partir da retirada.',
    });
    expect(termo.statusCode, termo.body).toBe(201);
    expect(termo.json().proposta).toMatchObject({
      tipo: 'PRECO_ACORDADO',
      itens: [],
      valorTotal: '399.70',
    });

    const segunda = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(segunda.statusCode, segunda.body).toBe(201);
    expect(segunda.json().proposta.numeroVersao).toBe(2);
    expect(segunda.json().proposta.situacao).toBe('AGUARDANDO_DECISAO');
    expect((await database.ordemServicoProposta.findFirstOrThrow({
      where: { osId, numeroVersao: 1 },
    })).situacao).toBe('SUBSTITUIDA');
  });

  it('rejeita proposta para OS inexistente com 404', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const resposta = await post(
      admin.headers,
      `${target}/${randomUUID()}/propostas`,
      orcamento(),
    );
    expect(resposta.statusCode).toBe(404);
    expect(resposta.json().code).toBe('NOT_FOUND');
  });

  it('custódia não altera saldos de estoque', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const produto = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome: 'Tela original',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '299.90',
      },
    });
    await database.saldoEstoque.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        produtoId: produto.id,
        classificacao: 'PROPRIO_LOJA',
        quantidadeDisponivel: 7,
      },
    });

    const resposta = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(201);

    const saldo = await database.saldoEstoque.findUniqueOrThrow({
      where: {
        empresaId_filialId_produtoId_classificacao: {
          empresaId: dados.empresa.id,
          filialId: dados.filiais[0].id,
          produtoId: produto.id,
          classificacao: 'PROPRIO_LOJA',
        },
      },
    });
    expect(saldo.quantidadeDisponivel).toBe(7);
    expect(await database.movimentoEstoque.count()).toBe(0);
  });

  it('falha de auditoria reverte OS, custódia, recibo e chave', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    await pool.query(
      `CREATE FUNCTION public.test_os_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de auditoria de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_os_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_os_audit_failure()`,
    );

    try {
      const falha = await post(admin.headers, target, recepcao());
      expect(falha.statusCode).toBe(500);
      expect(falha.body).not.toContain('falha de auditoria de teste');

      expect(await database.ordemServico.count()).toBe(0);
      expect(await database.ordemServicoCustodiaEvento.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(0);
      expect(await database.chaveOs.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'ABRIR_OS_RECEPCAO' },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_os_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_os_audit_failure()');
    }

    const retry = await post(admin.headers, target, recepcao());
    expect(retry.statusCode).toBe(201);
    expect(await database.ordemServico.count()).toBe(1);
  });

  it('falha de auditoria reverte proposta, estado, recibo e chave da publicação', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const comando = orcamento();

    await pool.query(
      `CREATE FUNCTION public.test_os_proposta_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'PUBLICAR_PROPOSTA_OS' THEN RAISE EXCEPTION 'falha de auditoria de proposta'; END IF; RETURN NEW; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_os_proposta_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_os_proposta_audit_failure()`,
    );
    try {
      const falha = await post(
        admin.headers,
        `${target}/${osId}/propostas`,
        comando,
      );
      expect(falha.statusCode).toBe(500);
      expect(falha.body).not.toContain('falha de auditoria de proposta');
      expect(await database.ordemServicoProposta.count()).toBe(0);
      expect(await database.ordemServicoPropostaItem.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(1);
      expect(await database.chaveOs.count()).toBe(1);
      expect(
        (
          await database.ordemServico.findUniqueOrThrow({
            where: { id: osId },
          })
        ).situacao,
      ).toBe('RECEBIDA');
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'PUBLICAR_PROPOSTA_OS' },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_os_proposta_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_os_proposta_audit_failure()');
    }

    const repetida = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      comando,
    );
    expect(repetida.statusCode, repetida.body).toBe(201);
  });

  it('falha ao registrar o recibo reverte a recepção inteira', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    await pool.query(
      `CREATE FUNCTION public.test_os_recibo_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de recibo de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_os_recibo_failure AFTER INSERT ON public.ordens_servico_recibo_eventos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_os_recibo_failure()`,
    );

    try {
      const falha = await post(admin.headers, target, recepcao());
      expect(falha.statusCode).toBe(500);
      expect(falha.body).not.toContain('falha de recibo de teste');

      expect(await database.ordemServico.count()).toBe(0);
      expect(await database.ordemServicoCustodiaEvento.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(0);
      expect(await database.chaveOs.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'ABRIR_OS_RECEPCAO' },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_os_recibo_failure ON public.ordens_servico_recibo_eventos',
      );
      await pool.query('DROP FUNCTION public.test_os_recibo_failure()');
    }
  });

  it('RLS: runtime sem contexto não lê nem insere OS', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const resposta = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(201);

    const leitura = await runtime.query<{ total: string }>(
      'SELECT COUNT(*)::text AS total FROM public.ordens_servico',
    );
    expect(leitura.rows[0].total).toBe('0');

    const tentativa = runtime.query(
      `INSERT INTO public.ordens_servico (id, empresa_id, filial_id, situacao, cpf, nome, telefone, defeito_relatado, chave_idempotencia, hash_conteudo, aberta_por)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'RECEBIDA', '52998224725', 'Cliente', '11988887777', 'Defeito', gen_random_uuid(), repeat('a', 64), $3::uuid)`,
      [dados.empresa.id, dados.filiais[0].id, admin.user.id],
    );
    await expect(tentativa).rejects.toThrow(
      /row-level security|permission denied/,
    );

    const privilegios = runtime.query(
      `SELECT has_table_privilege('korus_runtime', 'public.ordens_servico', 'DELETE') AS pode_apagar`,
    );
    await expect(privilegios).resolves.toMatchObject({
      rows: [{ pode_apagar: false }],
    });
  });

  it('GET lista vazia, valida filtros e retorna 404 neutro para ID fora do escopo', async () => {
    const dados = await tenant();
    const outro = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const adminOutro = await session('ADMINISTRADOR', outro.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const consolidado = `/empresas/${dados.empresa.id}/ordens-servico`;
    const vazio = await app.inject({
      method: 'GET',
      url: base,
      headers: admin.headers,
    });
    expect(vazio.statusCode).toBe(200);
    expect(vazio.headers['cache-control']).toBe('no-store');
    expect(vazio.json()).toEqual({
      itens: [],
      total: 0,
      pagina: 1,
      limite: 20,
    });
    const criada = await post(
      adminOutro.headers,
      url(outro.empresa.id, outro.filiais[0].id),
      recepcao(),
    );
    const osId = criada.json().ordemServico.id;
    for (const target of [
      `${base}/${osId}`,
      `${consolidado}/${osId}`,
      `${base}/${randomUUID()}`,
    ]) {
      const resposta = await app.inject({
        method: 'GET',
        url: target,
        headers: admin.headers,
      });
      expect(resposta.statusCode).toBe(404);
    }
    for (const target of [
      `${base}/invalido`,
      `${consolidado}/invalido`,
      `${base}?situacao=DESCONHECIDA`,
      `${base}?cpf=123`,
      `${base}?busca=`,
      `${base}?busca=${'a'.repeat(101)}`,
      `${base}?pagina=0`,
      `${base}?pagina=100001`,
      `${base}?limite=101`,
      `${base}?pagina=1&pagina=2`,
      `${base}?novo=1`,
      `${base}?filialId=${dados.filiais[0].id}`,
      `${consolidado}?filialId=invalido`,
      `${base}/${randomUUID()}?busca=x`,
    ]) {
      const resposta = await app.inject({
        method: 'GET',
        url: target,
        headers: admin.headers,
      });
      expect(resposta.statusCode, target).toBe(400);
    }
    const filialAlheia = await app.inject({
      method: 'GET',
      url: `${consolidado}?filialId=${outro.filiais[0].id}`,
      headers: admin.headers,
    });
    expect(filialAlheia.statusCode).toBe(403);
    const inativa = await app.inject({
      method: 'GET',
      url: `${consolidado}?filialId=${dados.filiais[2].id}`,
      headers: admin.headers,
    });
    expect(inativa.statusCode).toBe(403);
    const filialMalformada = await app.inject({
      method: 'GET',
      url: url(dados.empresa.id, 'invalido'),
      headers: admin.headers,
    });
    expect(filialMalformada.statusCode).toBe(403);
    expect(filialMalformada.headers['cache-control']).toBe('no-store');
    const osMalformada = await app.inject({
      method: 'GET',
      url: `${base}/invalido`,
      headers: admin.headers,
    });
    expect(osMalformada.json().code).toBe('VALIDATION');
    const osInexistente = await app.inject({
      method: 'GET',
      url: `${base}/${randomUUID()}`,
      headers: admin.headers,
    });
    expect(osInexistente.json().code).toBe('NOT_FOUND');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${consolidado}?filialId=invalido`,
          headers: admin.headers,
        })
      ).json().code,
    ).toBe('VALIDATION');
  });

  it('GETs de OS enviam no-store inclusive em 401 e 403 dos guards', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const superAdmin = await session('SUPER_ADMIN', null);
    const filial = url(dados.empresa.id, dados.filiais[0].id);
    const outraFilial = url(dados.empresa.id, dados.filiais[1].id);
    const consolidado = `/empresas/${dados.empresa.id}/ordens-servico`;
    const osId = randomUUID();
    for (const target of [
      filial,
      `${filial}/${osId}`,
      consolidado,
      `${consolidado}/${osId}`,
    ]) {
      const semSessao = await app.inject({ method: 'GET', url: target });
      expect(semSessao.statusCode, target).toBe(401);
      expect(semSessao.headers['cache-control'], target).toBe('no-store');
      const superResposta = await app.inject({
        method: 'GET',
        url: target,
        headers: superAdmin.headers,
      });
      expect(superResposta.statusCode, target).toBe(403);
      expect(superResposta.headers['cache-control'], target).toBe('no-store');
    }
    for (const target of [consolidado, `${consolidado}/${osId}`]) {
      const resposta = await app.inject({
        method: 'GET',
        url: target,
        headers: operacional.headers,
      });
      expect(resposta.statusCode).toBe(403);
      expect(resposta.headers['cache-control']).toBe('no-store');
    }
    for (const target of [outraFilial, `${outraFilial}/${osId}`]) {
      const resposta = await app.inject({
        method: 'GET',
        url: target,
        headers: operacional.headers,
      });
      expect(resposta.statusCode).toBe(403);
      expect(resposta.headers['cache-control']).toBe('no-store');
    }
    const autorizado = await app.inject({
      method: 'GET',
      url: filial,
      headers: admin.headers,
    });
    expect(autorizado.statusCode).toBe(200);
    expect(autorizado.headers['cache-control']).toBe('no-store');
  });

  it('GET lista, filtra, pagina e detalha sem campos internos nem mutações', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const superAdmin = await session('SUPER_ADMIN', null);
    const primeiraBase = url(dados.empresa.id, dados.filiais[0].id);
    const segundaBase = url(dados.empresa.id, dados.filiais[1].id);
    const consolidado = `/empresas/${dados.empresa.id}/ordens-servico`;
    const primeira = await post(admin.headers, primeiraBase, recepcao());
    const segunda = await post(
      admin.headers,
      segundaBase,
      recepcao({
        cliente: {
          cpf: '529.982.247-25',
          nome: 'Cliente Especial',
          telefone: '11988887777',
        },
        aparelho: {
          marca: 'Marca_100%',
          modelo: 'Modelo\\Busca',
          identificadores: [],
        },
      }),
    );
    expect(primeira.statusCode).toBe(201);
    expect(segunda.statusCode).toBe(201);
    const os1 = primeira.json().ordemServico.id;
    const os2 = segunda.json().ordemServico.id;
    const proposta = await post(
      admin.headers,
      `${primeiraBase}/${os1}/propostas`,
      orcamento(),
    );
    expect(proposta.statusCode).toBe(201);
    const antes = {
      os: await database.ordemServico.count(),
      recibos: await database.ordemServicoReciboEvento.count(),
      auditoria: await database.eventoAuditoria.count(),
    };
    const lista = await app.inject({
      method: 'GET',
      url: consolidado,
      headers: admin.headers,
    });
    expect(lista.statusCode, lista.body).toBe(200);
    expect(lista.headers['cache-control']).toBe('no-store');
    expect(lista.json().total).toBe(2);
    expect(lista.json().itens).toHaveLength(2);
    expect(JSON.stringify(lista.json())).not.toMatch(
      /chaveIdempotencia|hashConteudo|abertaPor|publicadaPor|cpf|telefone|identificadores/,
    );
    const ordenada = [...lista.json().itens].sort(
      (a, b) =>
        b.criadaEm.localeCompare(a.criadaEm) || b.id.localeCompare(a.id),
    );
    expect(lista.json().itens).toEqual(ordenada);
    const pagina = await app.inject({
      method: 'GET',
      url: `${consolidado}?pagina=2&limite=1`,
      headers: admin.headers,
    });
    expect(pagina.json()).toMatchObject({ total: 2, pagina: 2, limite: 1 });
    expect(pagina.json().itens).toHaveLength(1);
    for (const [filtro, esperado] of [
      ['situacao=AGUARDANDO_DECISAO', os1],
      ['cpf=529.982.247-25&situacao=AGUARDANDO_DECISAO', os1],
      ['busca=especial', os2],
      ['busca=marca_', os2],
      ['busca=100%25', os2],
      ['busca=Modelo%5CBusca', os2],
      [`filialId=${dados.filiais[1].id}`, os2],
      [
        `situacao=RECEBIDA&cpf=52998224725&filialId=${dados.filiais[1].id}&busca=especial`,
        os2,
      ],
    ]) {
      const resposta = await app.inject({
        method: 'GET',
        url: `${consolidado}?${filtro}`,
        headers: admin.headers,
      });
      expect(resposta.statusCode, filtro).toBe(200);
      expect(
        resposta.json().itens.map((item: { id: string }) => item.id),
        filtro,
      ).toEqual([esperado]);
    }
    const semWildcard = await app.inject({
      method: 'GET',
      url: `${consolidado}?busca=marca_%25`,
      headers: admin.headers,
    });
    expect(semWildcard.json().itens).toEqual([]);
    const detalhe = await app.inject({
      method: 'GET',
      url: `${consolidado}/${os1}`,
      headers: admin.headers,
    });
    expect(detalhe.statusCode, detalhe.body).toBe(200);
    expect(detalhe.headers['cache-control']).toBe('no-store');
    expect(detalhe.json()).toMatchObject({
      id: os1,
      situacao: 'AGUARDANDO_DECISAO',
      checklistEstruturaVersao: 1,
      cliente: { cpf: '52998224725' },
      propostaVigente: { numeroVersao: 1, valorTotal: '399.70' },
    });
    expect(detalhe.json().propostas).toHaveLength(1);
    expect(detalhe.json().propostas[0].itens).toHaveLength(2);
    expect(detalhe.json().recibos).toHaveLength(2);
    expect(detalhe.json().custodia).toHaveLength(1);
    expect(JSON.stringify(detalhe.json())).not.toMatch(
      /chaveIdempotencia|hashConteudo|abertaPor|publicadaPor|geradoPor|responsavelUsuarioId/,
    );
    const detalheFilial = await app.inject({
      method: 'GET',
      url: `${primeiraBase}/${os1}`,
      headers: admin.headers,
    });
    expect(detalheFilial.statusCode).toBe(200);
    expect(detalheFilial.json()).toEqual(detalhe.json());
    const opLista = await app.inject({
      method: 'GET',
      url: primeiraBase,
      headers: operacional.headers,
    });
    expect(opLista.statusCode).toBe(200);
    expect(opLista.json().itens.map((item: { id: string }) => item.id)).toEqual(
      [os1],
    );
    const opOutra = await app.inject({
      method: 'GET',
      url: segundaBase,
      headers: operacional.headers,
    });
    expect(opOutra.statusCode).toBe(403);
    const opConsolidada = await app.inject({
      method: 'GET',
      url: consolidado,
      headers: operacional.headers,
    });
    expect(opConsolidada.statusCode).toBe(403);
    const superLista = await app.inject({
      method: 'GET',
      url: consolidado,
      headers: superAdmin.headers,
    });
    expect(superLista.statusCode).toBe(403);
    const superFilial = await app.inject({
      method: 'GET',
      url: primeiraBase,
      headers: superAdmin.headers,
    });
    expect(superFilial.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(antes.os);
    expect(await database.ordemServicoReciboEvento.count()).toBe(antes.recibos);
    expect(await database.eventoAuditoria.count()).toBe(antes.auditoria);
  });

  it('RLS consolidado e SQL READ ONLY protegem sete tabelas e ambos os contextos', async () => {
    const dados = await tenant();
    const outro = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const adminOutro = await session('ADMINISTRADOR', outro.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, base, recepcao());
    const osId = criada.json().ordemServico.id;
    await post(admin.headers, `${base}/${osId}/propostas`, orcamento());
    const baseInativa = url(dados.empresa.id, dados.filiais[1].id);
    const criadaInativa = await post(admin.headers, baseInativa, recepcao());
    await post(
      admin.headers,
      `${baseInativa}/${criadaInativa.json().ordemServico.id}/propostas`,
      orcamento(),
    );
    const baseOutro = url(outro.empresa.id, outro.filiais[0].id);
    const criadaOutro = await post(adminOutro.headers, baseOutro, recepcao());
    await post(
      adminOutro.headers,
      `${baseOutro}/${criadaOutro.json().ordemServico.id}/propostas`,
      orcamento(),
    );
    await database.filial.update({
      where: { id: dados.filiais[1].id },
      data: { ativa: false },
    });
    const consolidado = `/empresas/${dados.empresa.id}/ordens-servico`;
    const listaAtiva = await app.inject({
      method: 'GET',
      url: consolidado,
      headers: admin.headers,
    });
    expect(listaAtiva.statusCode).toBe(200);
    expect(
      listaAtiva.json().itens.map((item: { id: string }) => item.id),
    ).toEqual([osId]);
    const detalheInativo = await app.inject({
      method: 'GET',
      url: `${consolidado}/${criadaInativa.json().ordemServico.id}`,
      headers: admin.headers,
    });
    expect(detalheInativo.statusCode).toBe(404);
    const filialInativa = await app.inject({
      method: 'GET',
      url: baseInativa,
      headers: admin.headers,
    });
    expect(filialInativa.statusCode).toBe(403);
    const tabelas = [
      'ordens_servico',
      'ordens_servico_identificadores',
      'ordens_servico_checklist_itens',
      'ordens_servico_custodia_eventos',
      'ordens_servico_propostas',
      'ordens_servico_proposta_itens',
      'ordens_servico_recibo_eventos',
    ];
    const esperados = [1, 1, 1, 1, 1, 2, 2];
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_usuario_id', $1, true), set_config('app.current_perfil', 'ADMINISTRADOR', true),
        set_config('app.current_empresa_id', $2, true), set_config('app.current_filial_id', '', true), set_config('app.current_access', 'READ_ONLY', true)`,
        [admin.user.id, dados.empresa.id],
      );
      for (const [indice, tabela] of tabelas.entries()) {
        const lida = await client.query(
          `SELECT COUNT(*)::int AS total FROM public.${tabela}`,
        );
        expect(lida.rows[0].total, tabela).toBe(esperados[indice]);
      }
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    for (const tabela of tabelas) {
      const semContexto = await runtime.query(
        `SELECT COUNT(*)::int AS total FROM public.${tabela}`,
      );
      expect(semContexto.rows[0].total, tabela).toBe(0);
    }
    const invalido = await runtime.connect();
    try {
      await invalido.query('BEGIN');
      await invalido.query(
        `SELECT set_config('app.current_usuario_id', $1, true), set_config('app.current_perfil', 'ADMINISTRADOR', true),
        set_config('app.current_empresa_id', $2, true), set_config('app.current_filial_id', '', true), set_config('app.current_access', 'READ_ONLY', true)`,
        [randomUUID(), dados.empresa.id],
      );
      for (const tabela of tabelas) {
        const linhas = await invalido.query(
          `SELECT COUNT(*)::int AS total FROM public.${tabela}`,
        );
        expect(linhas.rows[0].total, tabela).toBe(0);
      }
      await invalido.query('ROLLBACK');
    } finally {
      invalido.release();
    }
    const executor = app.get(AuthorizedTenantTransactionExecutor);
    for (const context of [
      {
        scope: 'FILIAL',
        access: 'READ_WRITE',
        usuarioId: admin.user.id,
        perfil: 'ADMINISTRADOR',
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
      },
      {
        scope: 'CONSOLIDATED',
        access: 'READ_ONLY',
        usuarioId: admin.user.id,
        perfil: 'ADMINISTRADOR',
        empresaId: dados.empresa.id,
        filialId: null,
        activeFilialIds: [dados.filiais[0].id],
      },
    ]) {
      await expect(
        executor.read(
          context as unknown as TenantAuthorizationContext,
          prismaTransactionOperation(
            async (tx) =>
              tx.$executeRaw`UPDATE public.ordens_servico SET atualizada_em = now() WHERE id = ${osId}::UUID`,
          ),
          { sqlReadOnly: true },
        ),
      ).rejects.toThrow(/read.only|25006/i);
    }
  });

  it('REPEATABLE READ mantém count e página no mesmo snapshot enquanto outra conexão cria OS', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const context = {
      scope: 'FILIAL',
      access: 'READ_WRITE',
      usuarioId: admin.user.id,
      perfil: 'ADMINISTRADOR',
      empresaId: dados.empresa.id,
      filialId: dados.filiais[0].id,
    } as unknown as TenantAuthorizationContext;
    function deferred() {
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }
    const countFeito = deferred();
    const continuar = deferred();
    const executor = app.get(AuthorizedTenantTransactionExecutor);
    const listagem = executor.read(
      context,
      prismaTransactionOperation(async (tx) => {
        try {
          const [estado] = await tx.$queryRaw<
            Array<{ isolamento: string; somenteLeitura: string }>
          >`
          SELECT current_setting('transaction_isolation') AS isolamento,
                 current_setting('transaction_read_only') AS "somenteLeitura"
        `;
          const where = {
            empresaId: dados.empresa.id,
            filialId: dados.filiais[0].id,
          };
          const total = await tx.ordemServico.count({ where });
          countFeito.resolve();
          await continuar.promise;
          const itens = await tx.ordemServico.findMany({
            where,
            select: { id: true },
          });
          return { estado, total, itens };
        } catch (error) {
          countFeito.reject(error);
          throw error;
        }
      }),
      { sqlReadOnly: true, consistentSnapshot: true },
    );
    let criada;
    try {
      await countFeito.promise;
      criada = await post(
        admin.headers,
        url(dados.empresa.id, dados.filiais[0].id),
        recepcao(),
      );
      expect(criada.statusCode, criada.body).toBe(201);
    } finally {
      continuar.resolve();
    }
    const resultado = await listagem;
    expect(resultado.estado).toMatchObject({
      isolamento: 'repeatable read',
      somenteLeitura: 'on',
    });
    expect(resultado.total).toBe(0);
    expect(resultado.itens).toEqual([]);
    const novaRequisicao = await app.inject({
      method: 'GET',
      url: url(dados.empresa.id, dados.filiais[0].id),
      headers: admin.headers,
    });
    expect(novaRequisicao.statusCode).toBe(200);
    expect(novaRequisicao.json().total).toBe(1);
    expect(novaRequisicao.json().itens[0].id).toBe(
      criada?.json().ordemServico.id,
    );
  });

  it('RLS impede leitura consolidada por OPERACIONAL com contexto SQL forjado', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, base, recepcao());
    expect(criada.statusCode).toBe(201);
    const proposta = await post(
      admin.headers,
      `${base}/${criada.json().ordemServico.id}/propostas`,
      orcamento(),
    );
    expect(proposta.statusCode).toBe(201);
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      const autorizacao = await client.query<{ valido: boolean }>(
        `SELECT public.korus_authorization_contexto_valido($1::uuid, 'OPERACIONAL'::public.usuario_perfil, $2::uuid, NULL::uuid, 'READ_ONLY') AS valido`,
        [operacional.user.id, dados.empresa.id],
      );
      expect(autorizacao.rows[0].valido).toBe(false);
      await client.query(
        `SELECT set_config('app.current_usuario_id', $1, true),
        set_config('app.current_perfil', 'OPERACIONAL', true),
        set_config('app.current_empresa_id', $2, true),
        set_config('app.current_filial_id', '', true),
        set_config('app.current_access', 'READ_ONLY', true)`,
        [operacional.user.id, dados.empresa.id],
      );
      for (const tabela of [
        'ordens_servico',
        'ordens_servico_identificadores',
        'ordens_servico_checklist_itens',
        'ordens_servico_custodia_eventos',
        'ordens_servico_propostas',
        'ordens_servico_proposta_itens',
        'ordens_servico_recibo_eventos',
      ]) {
        const leitura = await client.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total FROM public.${tabela}`,
        );
        expect(leitura.rows[0].total, tabela).toBe(0);
      }
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  async function criarOsComProposta() {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, base, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const publicada = await post(admin.headers, `${base}/${osId}/propostas`, orcamento());
    expect(publicada.statusCode, publicada.body).toBe(201);
    const propostaId = publicada.json().proposta.id as string;
    return { dados, admin, base, osId, propostaId };
  }

  it('decisão presencial aprova versão exata com autoria, recibo, auditoria e replay', async () => {
    const { admin, base, osId, propostaId } = await criarOsComProposta();
    const comando = {
      chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA',
      clienteIdentificacao: 'João da Silva',
      referenciaManifestacao: 'Cliente confirmou presencialmente a proposta 1.',
    };
    const target = `${base}/${osId}/decisoes/presencial`;
    const primeira = await post(admin.headers, target, comando);
    expect(primeira.statusCode, primeira.body).toBe(201);
    expect(primeira.json()).toMatchObject({ numeroVersao: 1, situacao: 'AUTORIZADA', repetido: false });
    const repetida = await post(admin.headers, target, comando);
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json().repetido).toBe(true);
    const contraria = await post(admin.headers, target,
      { ...comando, chaveIdempotencia: randomUUID(), tipo: 'RECUSADA' });
    expect(contraria.statusCode).toBe(409);
    const chaveAlterada = await post(admin.headers, target,
      { ...comando, referenciaManifestacao: 'Outra manifestação' });
    expect(chaveAlterada.statusCode).toBe(409);
    expect((await database.ordemServicoProposta.findUniqueOrThrow({ where: { id: propostaId } })).situacao)
      .toBe('AUTORIZADA');
    expect(await database.ordemServicoDecisao.count()).toBe(1);
    const decisao = await database.ordemServicoDecisao.findFirstOrThrow();
    expect(decisao).toMatchObject({ usuarioId: admin.user.id,
      clienteIdentificacao: comando.clienteIdentificacao, origem: 'PRESENCIAL' });
    expect(await database.ordemServicoReciboEvento.count()).toBe(3);
    const audit = await database.eventoAuditoria.findFirstOrThrow({
      where: { entidadeId: osId, acao: 'DECIDIR_PROPOSTA_OS' },
    });
    expect(JSON.stringify(audit)).not.toContain(comando.clienteIdentificacao);
    expect(JSON.stringify(audit)).not.toContain(comando.referenciaManifestacao);
  });

  it('link consulta só proposta, GET não decide e POST consome com versão exata', async () => {
    const { admin, base, osId, propostaId } = await criarOsComProposta();
    const emitido = await post(admin.headers,
      `${base}/${osId}/propostas/${propostaId}/links`,
      { chaveIdempotencia: randomUUID() });
    expect(emitido.statusCode, emitido.body).toBe(201);
    const token = emitido.json().token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const link = await database.ordemServicoLinkDecisao.findFirstOrThrow();
    expect(link.tokenHash).not.toBe(token);
    expect(link.expiraEm.getTime() - link.emitidoEm.getTime()).toBe(48 * 60 * 60 * 1000);
    const publicTarget = '/publico/ordens-servico/proposta';
    const leitura = await app.inject({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': token } });
    expect(leitura.statusCode, leitura.body).toBe(200);
    expect(leitura.headers['cache-control']).toBe('no-store');
    expect(leitura.headers['referrer-policy']).toBe('no-referrer');
    expect(leitura.json()).toMatchObject({ propostaId, numeroVersao: 1 });
    expect(JSON.stringify(leitura.json())).not.toContain('52998224725');
    expect(JSON.stringify(leitura.json())).not.toContain('João da Silva');
    expect(await database.ordemServicoDecisao.count()).toBe(0);
    const leituraRepetida = await app.inject({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': token } });
    expect(leituraRepetida.statusCode).toBe(200);
    const comando = { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'RECUSADA' };
    const versaoErrada = await app.inject({ method: 'POST', url: `${publicTarget}/decisao`,
      headers: { origin, 'x-os-token': token }, payload: { ...comando, numeroVersao: 2 } });
    expect(versaoErrada.statusCode).toBe(404);
    const decidida = await app.inject({ method: 'POST', url: `${publicTarget}/decisao`,
      headers: { origin, 'x-os-token': token }, payload: comando });
    expect(decidida.statusCode, decidida.body).toBe(201);
    expect(decidida.json()).toMatchObject({ situacao: 'RECUSADA_AGUARDANDO_RETIRADA', repetido: false });
    expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao)
      .toBe('RECUSADA_AGUARDANDO_RETIRADA');
    expect((await database.ordemServicoLinkDecisao.findFirstOrThrow()).consumidoEm).not.toBeNull();
    const apos = await app.inject({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': token } });
    expect(apos.statusCode).toBe(404);
    const replay = await app.inject({ method: 'POST', url: `${publicTarget}/decisao`,
      headers: { origin, 'x-os-token': token }, payload: comando });
    expect(replay.statusCode).toBe(201);
    expect(replay.json().repetido).toBe(true);
    const reuso = await app.inject({ method: 'POST', url: `${publicTarget}/decisao`,
      headers: { origin, 'x-os-token': token },
      payload: { ...comando, chaveIdempotencia: randomUUID() } });
    expect(reuso.statusCode).toBe(409);
  });

  it('v2 revoga link antigo e reprova decisão da versão substituída', async () => {
    const { admin, base, osId, propostaId } = await criarOsComProposta();
    const emitido = await post(admin.headers,
      `${base}/${osId}/propostas/${propostaId}/links`,
      { chaveIdempotencia: randomUUID() });
    expect(emitido.statusCode).toBe(201);
    const nova = await post(admin.headers, `${base}/${osId}/propostas`,
      orcamento({ condicoes: 'Condições revistas para nova versão.' }));
    expect(nova.statusCode, nova.body).toBe(201);
    expect(nova.json().proposta.numeroVersao).toBe(2);
    expect((await database.ordemServicoLinkDecisao.findFirstOrThrow()).revogadoEm).not.toBeNull();
    const antiga = await app.inject({ method: 'POST', url: '/publico/ordens-servico/proposta/decisao',
      headers: { origin, 'x-os-token': emitido.json().token },
      payload: { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA' } });
    expect(antiga.statusCode).toBe(404);
    const presencialAntiga = await post(admin.headers,
      `${base}/${osId}/decisoes/presencial`,
      { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA',
        clienteIdentificacao: 'João', referenciaManifestacao: 'Confirmou' });
    expect(presencialAntiga.statusCode).toBe(404);
    expect(await database.ordemServicoDecisao.count()).toBe(0);
  });

  it('v1, decisão, v2, decisão e v3 mantêm recibos e auditorias vinculados à versão exata', async () => {
    const { admin, base, osId } = await criarOsComProposta();
    const decidir = (numeroVersao: number) => post(admin.headers,
      `${base}/${osId}/decisoes/presencial`, {
        chaveIdempotencia: randomUUID(), numeroVersao, tipo: 'AUTORIZADA',
        clienteIdentificacao: 'João', referenciaManifestacao: `Aceitou v${numeroVersao}`,
      });
    expect((await decidir(1)).statusCode).toBe(201);
    expect((await post(admin.headers, `${base}/${osId}/propostas`,
      orcamento({ condicoes: 'Condição v2.' }))).statusCode).toBe(201);
    expect((await decidir(2)).statusCode).toBe(201);
    expect((await post(admin.headers, `${base}/${osId}/propostas`,
      orcamento({ condicoes: 'Condição v3.' }))).statusCode).toBe(201);
    const recibos = await database.ordemServicoReciboEvento.findMany({
      where: { osId }, orderBy: { versao: 'asc' }, select: { versao: true },
    });
    expect(recibos.map((r) => r.versao)).toEqual([1, 2, 3, 4, 5, 6]);
    const publicacoes = await database.eventoAuditoria.findMany({
      where: { entidadeId: osId, acao: 'PUBLICAR_PROPOSTA_OS' },
    });
    expect(publicacoes).toHaveLength(3);
    expect(publicacoes.map((a) => {
      const depois = a.depois as { proposta: { numeroVersao: number };
        recibo?: { versao: number } };
      return { proposta: depois.proposta.numeroVersao,
        recibo: depois.recibo?.versao ?? null };
    }).sort((a, b) => a.proposta - b.proposta)).toEqual([
      { proposta: 1, recibo: null }, { proposta: 2, recibo: 4 },
      { proposta: 3, recibo: 6 },
    ]);
    await expect(pool.query('SELECT public.korus_os_conferir_agregado($1::UUID)', [osId]))
      .resolves.toBeDefined();
  });

  it('publicação v2 audita IDs de todos os links anteriores invalidados, sem token ou hash', async () => {
    const { admin, base, osId, propostaId } = await criarOsComProposta();
    const target = `${base}/${osId}/propostas/${propostaId}/links`;
    const primeiro = await post(admin.headers, target, { chaveIdempotencia: randomUUID() });
    expect(primeiro.statusCode).toBe(201);
    const emitidoEm = new Date(Date.now() - 49 * 60 * 60 * 1000);
    await database.ordemServicoLinkDecisao.update({ where: { id: primeiro.json().linkId },
      data: { emitidoEm, expiraEm: new Date(emitidoEm.getTime() + 48 * 60 * 60 * 1000) } });
    const segundo = await post(admin.headers, target, { chaveIdempotencia: randomUUID() });
    expect(segundo.statusCode).toBe(201);
    const nova = await post(admin.headers, `${base}/${osId}/propostas`,
      orcamento({ condicoes: 'Mudança de escopo.' }));
    expect(nova.statusCode, nova.body).toBe(201);
    const ids = [primeiro.json().linkId, segundo.json().linkId].sort((a, b) =>
      a.localeCompare(b));
    const links = await database.ordemServicoLinkDecisao.findMany({ where: { osId } });
    expect(links).toHaveLength(2);
    expect(links.every((l) => l.revogadaPorVersao === 2 && l.revogadoEm !== null)).toBe(true);
    const audit = await database.eventoAuditoria.findFirstOrThrow({ where: {
      entidadeId: osId, acao: 'PUBLICAR_PROPOSTA_OS',
      depois: { path: ['recibo', 'versao'], equals: 3 },
    } });
    expect((audit.depois as Record<string, unknown>).linksRevogados).toEqual(ids);
    const conteudo = JSON.stringify(audit);
    expect(conteudo).not.toContain(primeiro.json().token);
    expect(conteudo).not.toContain(segundo.json().token);
    expect(links.every((l) => !conteudo.includes(l.tokenHash))).toBe(true);
  });

  it('link vence em 48h, reemissão não reativa o anterior e revogação é auditada', async () => {
    const { admin, base, osId, propostaId } = await criarOsComProposta();
    const target = `${base}/${osId}/propostas/${propostaId}/links`;
    const primeira = await post(admin.headers, target, { chaveIdempotencia: randomUUID() });
    expect(primeira.statusCode).toBe(201);
    const primeiraId = primeira.json().linkId as string;
    const emitidoEm = new Date(Date.now() - 49 * 60 * 60 * 1000);
    await database.ordemServicoLinkDecisao.update({ where: { id: primeiraId }, data: {
      emitidoEm, expiraEm: new Date(emitidoEm.getTime() + 48 * 60 * 60 * 1000),
    } });
    const publicTarget = '/publico/ordens-servico/proposta';
    expect((await app.inject({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': primeira.json().token } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `${publicTarget}/decisao`,
      headers: { origin, 'x-os-token': primeira.json().token },
      payload: { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA' } })).statusCode)
      .toBe(404);
    const segunda = await post(admin.headers, target, { chaveIdempotencia: randomUUID() });
    expect(segunda.statusCode, segunda.body).toBe(201);
    expect((await app.inject({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': segunda.json().token } })).statusCode).toBe(200);
    const revogacao = await post(admin.headers,
      `${base}/${osId}/links/${segunda.json().linkId}/revogacao`,
      { chaveIdempotencia: randomUUID() });
    expect(revogacao.statusCode, revogacao.body).toBe(201);
    expect((await app.inject({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': segunda.json().token } })).statusCode).toBe(404);
    expect(await database.eventoAuditoria.count({ where: { acao: 'REVOGAR_LINK_OS' } })).toBe(1);
    expect(await database.ordemServicoDecisao.count()).toBe(0);
    expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao)
      .toBe('AGUARDANDO_DECISAO');
  });

  it('decisões concorrentes não duplicam recibo nem permitem resultados opostos', async () => {
    const { admin, base, osId } = await criarOsComProposta();
    const target = `${base}/${osId}/decisoes/presencial`;
    const comum = { numeroVersao: 1, clienteIdentificacao: 'João',
      referenciaManifestacao: 'Confirmação presencial registrada.' };
    const respostas = await Promise.all([
      post(admin.headers, target,
        { ...comum, tipo: 'AUTORIZADA', chaveIdempotencia: randomUUID() }),
      post(admin.headers, target,
        { ...comum, tipo: 'RECUSADA', chaveIdempotencia: randomUUID() }),
    ]);
    expect(respostas.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(await database.ordemServicoDecisao.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(3);
    expect(await database.eventoAuditoria.count({ where: { entidadeId: osId } })).toBe(3);
  });

  it('duas aprovações concorrentes com a mesma chave têm um único efeito', async () => {
    const { admin, base, osId } = await criarOsComProposta();
    const target = `${base}/${osId}/decisoes/presencial`;
    const comando = { chaveIdempotencia: randomUUID(), numeroVersao: 1,
      tipo: 'AUTORIZADA', clienteIdentificacao: 'João',
      referenciaManifestacao: 'Confirmação presencial da versão 1.' };
    const respostas = await Promise.all([
      post(admin.headers, target, comando), post(admin.headers, target, comando),
    ]);
    expect(respostas.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(respostas.map((r) => r.json().repetido).sort((a: boolean, b: boolean) =>
      Number(a) - Number(b))).toEqual([false, true]);
    expect(await database.ordemServicoDecisao.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(3);
    expect(await database.eventoAuditoria.count({ where: { entidadeId: osId } })).toBe(3);
  });

  it('sem token válido, Super Admin, tenant e filial inativa não obtêm proposta pública', async () => {
    const { dados, admin, base, osId, propostaId } = await criarOsComProposta();
    const emitir = `${base}/${osId}/propostas/${propostaId}/links`;
    const superAdmin = await session('SUPER_ADMIN', null);
    expect((await post(superAdmin.headers, emitir,
      { chaveIdempotencia: randomUUID() })).statusCode).toBe(403);
    const outro = await tenant();
    const outroAdmin = await session('ADMINISTRADOR', outro.empresa.id);
    expect((await post(outroAdmin.headers, emitir,
      { chaveIdempotencia: randomUUID() })).statusCode).toBe(403);
    const filialB = url(dados.empresa.id, dados.filiais[1].id);
    expect((await post(admin.headers,
      `${filialB}/${osId}/propostas/${propostaId}/links`,
      { chaveIdempotencia: randomUUID() })).statusCode).toBe(404);
    const emitido = await post(admin.headers, emitir,
      { chaveIdempotencia: randomUUID() });
    expect(emitido.statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/publico/ordens-servico/proposta' })).statusCode)
      .toBe(404);
    await database.filial.update({ where: { id: dados.filiais[0].id }, data: { ativa: false } });
    expect((await app.inject({ method: 'GET', url: '/publico/ordens-servico/proposta',
      headers: { 'x-os-token': emitido.json().token } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/publico/ordens-servico/proposta/decisao',
      headers: { origin, 'x-os-token': emitido.json().token },
      payload: { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA' } })).statusCode)
      .toBe(404);
  });

  it('validador interno exige autorização da versão vigente na mesma transação', async () => {
    const { dados, admin, base, osId } = await criarOsComProposta();
    const contexto = { scope: 'FILIAL', access: 'READ_WRITE',
      usuarioId: admin.user.id, perfil: 'ADMINISTRADOR',
      empresaId: dados.empresa.id, filialId: dados.filiais[0].id,
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    } as FilialAuthorizationContext;
    const repo = app.get(OrdensServicoRepository);
    const service = app.get(OrdensServicoService);
    await expect(repo.transaction(contexto, (tx) =>
      service.exigirVersaoVigenteAutorizada(tx, osId, 1)))
      .rejects.toMatchObject({ category: 'CONFLICT' });
    const decisao = await post(admin.headers, `${base}/${osId}/decisoes/presencial`,
      { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA',
        clienteIdentificacao: 'João', referenciaManifestacao: 'Aceitou' });
    expect(decisao.statusCode).toBe(201);
    await expect(repo.transaction(contexto, (tx) =>
      service.exigirVersaoVigenteAutorizada(tx, osId, 1))).resolves.toBeUndefined();
    const nova = await post(admin.headers, `${base}/${osId}/propostas`,
      orcamento({ condicoes: 'Escopo atualizado.' }));
    expect(nova.statusCode, nova.body).toBe(201);
    await expect(repo.transaction(contexto, (tx) =>
      service.exigirVersaoVigenteAutorizada(tx, osId, 1)))
      .rejects.toMatchObject({ category: 'CONFLICT' });
  });

  it('SQL runtime não lê links/decisões, não os insere e não executa o núcleo privado', async () => {
    const { dados, admin, osId } = await criarOsComProposta();
    for (const tabela of ['ordens_servico_decisoes','ordens_servico_links_decisao']) {
      const privileges = await runtime.query(
        "SELECT has_table_privilege(current_user,$1,'SELECT') AS s, has_table_privilege(current_user,$1,'INSERT') AS i, has_table_privilege(current_user,$1,'UPDATE') AS u",
        [tabela]);
      expect(privileges.rows[0]).toEqual({ s: false, i: false, u: false });
      await expect(withRuntimeContext(dados.empresa.id, dados.filiais[0].id,
        admin.user.id, (c) => c.query(`SELECT * FROM public.${tabela}`)))
        .rejects.toMatchObject({ code: '42501' });
    }
    const permission = await runtime.query(
      "SELECT has_function_privilege(current_user,'public.korus_os_decidir_nucleo(uuid,integer,text,uuid,text,text,text,uuid,character)','EXECUTE') AS pode",
    );
    expect(permission.rows[0].pode).toBe(false);
    expect(await database.ordemServicoDecisao.count()).toBe(0);
    expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao)
      .toBe('AGUARDANDO_DECISAO');
  });

  it('SQL runtime não combina policies para saltar RASCUNHO ou repetir transições', async () => {
    const { ctx, run } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    await expect(run(async (c) => {
      const propostaId = await inserirPropostaSql(c, ctx, osId, { rascunho: true });
      await c.query("UPDATE ordens_servico_propostas SET situacao='SUBSTITUIDA' WHERE id=$1",
        [propostaId]);
    })).rejects.toMatchObject({ code: '23514' });
    expect(await database.ordemServicoProposta.count()).toBe(0);

    const { dados, admin, osId: publicada } = await criarOsComProposta();
    await expect(withRuntimeContext(dados.empresa.id, dados.filiais[0].id,
      admin.user.id, (c) => c.query(
        "UPDATE ordens_servico_propostas SET situacao='AGUARDANDO_DECISAO' WHERE os_id=$1",
        [publicada]))).rejects.toMatchObject({ code: '23514' });
    await expect(withRuntimeContext(dados.empresa.id, dados.filiais[0].id,
      admin.user.id, (c) => c.query(
        "UPDATE ordens_servico SET situacao='AGUARDANDO_DECISAO' WHERE id=$1",
        [publicada]))).rejects.toMatchObject({ code: '23514' });
    expect((await database.ordemServico.findUniqueOrThrow({ where: { id: publicada } })).situacao)
      .toBe('AGUARDANDO_DECISAO');
  });

  it.each(['antes_nulo', 'depois_nulo', 'versao_errada', 'evento_duplicado'])(
    'conferidor rejeita auditoria de publicação adulterada: %s', async (modo) => {
      const { admin, base, osId } = await criarOsComProposta();
      expect((await post(admin.headers, `${base}/${osId}/propostas`,
        orcamento({ condicoes: 'Versão 2.' }))).statusCode).toBe(201);
      const auditoria = await pool.query<{ id: string }>(
        `SELECT id FROM eventos_auditoria WHERE entidade_id=$1
          AND acao='PUBLICAR_PROPOSTA_OS'
          AND depois #>> '{recibo,versao}' = '3'`, [osId]);
      const id = auditoria.rows[0].id;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (modo === 'evento_duplicado') {
          await client.query(`INSERT INTO eventos_auditoria
            (id,ator_tipo,ator_usuario_id,ator_identificador_tecnico,acao,entidade,
              entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
            SELECT gen_random_uuid(),ator_tipo,ator_usuario_id,ator_identificador_tecnico,
              acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois
              FROM eventos_auditoria WHERE id=$1`, [id]);
        } else if (modo === 'antes_nulo') {
          await client.query('UPDATE eventos_auditoria SET antes=NULL WHERE id=$1', [id]);
        } else if (modo === 'depois_nulo') {
          await client.query('UPDATE eventos_auditoria SET depois=NULL WHERE id=$1', [id]);
        } else {
          await client.query(`UPDATE eventos_auditoria
            SET depois=jsonb_set(depois,'{recibo,versao}','99'::jsonb) WHERE id=$1`, [id]);
        }
        await expect(client.query('SELECT public.korus_os_conferir_agregado($1::UUID)', [osId]))
          .rejects.toMatchObject({ code: '23514' });
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
      expect(await database.eventoAuditoria.count({ where: { entidadeId: osId } })).toBe(3);
    });

  it.each(['v1_duplicada', 'v3_vinculo_trocado'])(
    'conferidor rejeita associação ambígua entre publicação e recibo: %s', async (modo) => {
      const { admin, base, osId } = await criarOsComProposta();
      if (modo === 'v3_vinculo_trocado') {
        expect((await post(admin.headers, `${base}/${osId}/propostas`,
          orcamento({ condicoes: 'Versão 2.' }))).statusCode).toBe(201);
        expect((await post(admin.headers, `${base}/${osId}/propostas`,
          orcamento({ condicoes: 'Versão 3.' }))).statusCode).toBe(201);
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (modo === 'v1_duplicada') {
          await client.query(`INSERT INTO eventos_auditoria
            (id,ator_tipo,ator_usuario_id,ator_identificador_tecnico,acao,entidade,
              entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
            SELECT gen_random_uuid(),ator_tipo,ator_usuario_id,ator_identificador_tecnico,
              acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois
            FROM eventos_auditoria WHERE entidade_id=$1 AND acao='PUBLICAR_PROPOSTA_OS'
              AND NOT (depois ? 'recibo')`, [osId]);
        } else {
          await client.query(`UPDATE eventos_auditoria
            SET depois=jsonb_set(depois,'{recibo,versao}','3'::jsonb)
            WHERE entidade_id=$1 AND acao='PUBLICAR_PROPOSTA_OS'
              AND depois #>> '{recibo,versao}'='4'`, [osId]);
        }
        await expect(client.query('SELECT public.korus_os_conferir_agregado($1::UUID)', [osId]))
          .rejects.toMatchObject({ code: '23514' });
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });

  it('SQL runtime não forja revogação explícita durante invalidação automática', async () => {
    const { dados, admin, base, osId, propostaId } = await criarOsComProposta();
    const emitido = await post(admin.headers, `${base}/${osId}/propostas/${propostaId}/links`,
      { chaveIdempotencia: randomUUID() });
    expect(emitido.statusCode).toBe(201);
    await expect(withRuntimeContext(dados.empresa.id, dados.filiais[0].id,
      admin.user.id, async (c) => {
        await c.query(`SELECT public.korus_os_decidir_presencial($1::UUID,1,'AUTORIZADA',
          $2::UUID,'João','Aceitou')`, [osId, randomUUID()]);
        await c.query(`INSERT INTO eventos_auditoria
          (id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,resultado,escopo,
            empresa_id,filial_id,antes,depois)
          VALUES($1,'USUARIO',$2,'REVOGAR_LINK_OS','ORDEM_SERVICO_LINK',$3,
            'SUCESSO','OPERACIONAL',$4,$5,'{}',$6)`, [randomUUID(), admin.user.id,
          emitido.json().linkId, dados.empresa.id, dados.filiais[0].id,
          JSON.stringify({ token: emitido.json().token })]);
      })).rejects.toMatchObject({ code: '23514' });
    expect(await database.ordemServicoDecisao.count()).toBe(0);
    expect(await database.eventoAuditoria.count({ where: { acao: 'REVOGAR_LINK_OS' } })).toBe(0);
    expect((await database.ordemServicoLinkDecisao.findFirstOrThrow()).revogadoEm).toBeNull();
  });

  it('falha deliberada de auditoria reverte decisão, recibo, estado e chave', async () => {
    const { admin, base, osId, propostaId } = await criarOsComProposta();
    const chave = randomUUID();
    await pool.query(`CREATE FUNCTION public.test_os_decision_audit_failure() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'DECIDIR_PROPOSTA_OS' THEN
        RAISE EXCEPTION 'falha de auditoria de decisão' USING ERRCODE='23514'; END IF;
        RETURN NEW; END $$`);
    await pool.query(`CREATE TRIGGER test_os_decision_audit_failure
      BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW
      EXECUTE FUNCTION public.test_os_decision_audit_failure()`);
    try {
      const response = await post(admin.headers, `${base}/${osId}/decisoes/presencial`,
        { chaveIdempotencia: chave, numeroVersao: 1, tipo: 'AUTORIZADA',
          clienteIdentificacao: 'João', referenciaManifestacao: 'Aceitou' });
      expect(response.statusCode).toBe(500);
      expect(await database.ordemServicoDecisao.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(2);
      expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao)
        .toBe('AGUARDANDO_DECISAO');
      expect((await database.ordemServicoProposta.findUniqueOrThrow({ where: { id: propostaId } })).situacao)
        .toBe('AGUARDANDO_DECISAO');
      expect(await database.chaveOs.count({ where: { chave } })).toBe(0);
    } finally {
      await pool.query('DROP TRIGGER test_os_decision_audit_failure ON public.eventos_auditoria');
      await pool.query('DROP FUNCTION public.test_os_decision_audit_failure()');
    }
  });

  it('publicação v2 concorrente com decisão v1 termina em versão vigente pendente', async () => {
    const { admin, base, osId } = await criarOsComProposta();
    const resultados = await Promise.all([
      post(admin.headers, `${base}/${osId}/decisoes/presencial`,
        { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA',
          clienteIdentificacao: 'João', referenciaManifestacao: 'Aceitou' }),
      post(admin.headers, `${base}/${osId}/propostas`,
        orcamento({ condicoes: 'Novo escopo contratado.' })),
    ]);
    expect(resultados[1].statusCode, resultados[1].body).toBe(201);
    expect([201, 404]).toContain(resultados[0].statusCode);
    const propostas = await database.ordemServicoProposta.findMany({
      where: { osId }, orderBy: { numeroVersao: 'asc' },
    });
    expect(propostas.map((p) => p.situacao)).toEqual(['SUBSTITUIDA','AGUARDANDO_DECISAO']);
    expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao)
      .toBe('AGUARDANDO_DECISAO');
    expect(await database.ordemServicoDecisao.count()).toBe(resultados[0].statusCode === 201 ? 1 : 0);
    expect(await database.ordemServicoReciboEvento.count()).toBe(3 + (resultados[0].statusCode === 201 ? 1 : 0));
  });
});
