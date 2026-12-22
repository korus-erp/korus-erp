import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';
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
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { AuthorizedTenantTransactionExecutor } from '../src/authorization/authorized-transaction-executor.js';
import type { FilialAuthorizationContext } from '../src/authorization/authorization-context.js';
import { prismaTransactionOperation } from '../src/database/prisma-transaction-executors.js';
import { PrismaAuditRepositoryFactory } from '../src/audit/infrastructure/prisma-audit.repository.js';
import { PrismaUnidadesFisicasTransaction } from '../src/unidades-fisicas/prisma-unidades-fisicas.repository.js';
import { UnidadesFisicasService } from '../src/unidades-fisicas/unidades-fisicas.service.js';

const origin = 'http://localhost:3000';

describe('unidades físicas e IMEI HTTP/PostgreSQL', () => {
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
    await prepararSemEntregaConcorrente(app, async () => {
      await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
    });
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
    return `/empresas/${empresaId}/filiais/${filialId}/unidades-fisicas`;
  }

  async function contexto<T>(
    user: { id: string; perfil: UsuarioPerfil; empresaId: string | null },
    filialId: string | null,
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_usuario_id', $1, true), set_config('app.current_perfil', $2, true), set_config('app.current_empresa_id', $3, true), set_config('app.current_filial_id', $4, true), set_config('app.current_access', 'READ_WRITE', true)`,
        [user.id, user.perfil, user.empresaId ?? '', filialId ?? ''],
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

  async function produto(t: Awaited<ReturnType<typeof tenant>>, filial = 0) {
    return database.produto.create({
      data: {
        empresaId: t.empresa.id,
        filialId: t.filiais[filial].id,
        categoriaId: t.categoria.id,
        nome: 'Aparelho',
        controleEstoque: 'UNIDADES',
        precoVenda: '100.00',
      },
    });
  }

  it('cadastra múltiplos IMEIs normalizados, preserva zeros e admite unidade sem IMEI', async () => {
    const a = await tenant();
    const p = await produto(a);
    const { headers, user } = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, p.filialId);
    const created = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: {
        produtoId: p.id,
        imeis: [' 490154203237518 ', '000000000000018'],
      },
    });
    expect(created.statusCode).toBe(201);
    const unidade = created.json();
    expect(unidade).toMatchObject({
      id: expect.any(String),
      empresaId: a.empresa.id,
      filialId: p.filialId,
      produtoId: p.id,
      imeis: ['000000000000018', '490154203237518'],
    });
    const consulta = await app.inject({
      method: 'GET',
      url: `${base}/${unidade.id}`,
      headers,
    });
    expect(consulta.statusCode).toBe(200);
    expect(consulta.json()).toEqual(unidade);
    for (const extra of [{}, { imeis: [] }]) {
      const semImei = await app.inject({
        method: 'POST',
        url: base,
        headers,
        payload: { produtoId: p.id, ...extra },
      });
      expect(semImei.statusCode).toBe(201);
      expect(semImei.json().imeis).toEqual([]);
    }
    const lista = await app.inject({
      method: 'GET',
      url: `${base}?produtoId=${p.id}&limite=1&pagina=2`,
      headers,
    });
    expect(lista.json()).toMatchObject({
      total: 3,
      pagina: 2,
      limite: 1,
      itens: [expect.any(Object)],
    });
    const eventos = await database.eventoAuditoria.findMany({
      where: { entidade: { not: 'LOCAL_ESTOQUE' } },
    });
    expect(eventos).toHaveLength(3);
    expect(
      eventos.find((evento) => evento.entidadeId === unidade.id),
    ).toMatchObject({
      atorUsuarioId: user.id,
      acao: 'CRIAR_UNIDADE_FISICA',
      escopo: 'OPERACIONAL',
      empresaId: a.empresa.id,
      filialId: p.filialId,
      antes: null,
      depois: { produtoId: p.id, quantidadeImeis: 2 },
    });
    expect(JSON.stringify(eventos)).not.toContain('490154203237518');
    expect(JSON.stringify(eventos)).not.toContain('000000000000018');
  });

  it('rejeita entradas inválidas e IMEIs repetidos após normalização sem persistir efeitos', async () => {
    const a = await tenant();
    const p = await produto(a);
    const { headers } = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, p.filialId);
    for (const payload of [
      {},
      { produtoId: 'inválido' },
      { produtoId: p.id, imeis: null },
      { produtoId: p.id, imeis: ['490154203237519'] },
      { produtoId: p.id, imeis: ['490154203237518', ' 490154203237518 '] },
      { produtoId: p.id, imeis: [490154203237518] },
      { produtoId: p.id, empresaId: a.empresa.id },
    ])
      expect(
        (await app.inject({ method: 'POST', url: base, headers, payload }))
          .statusCode,
      ).toBe(400);
    for (const query of [
      'pagina=0',
      'limite=101',
      'produtoId=inválido',
      'imei=490154203237518',
    ])
      expect(
        (await app.inject({ method: 'GET', url: `${base}?${query}`, headers }))
          .statusCode,
      ).toBe(400);
    expect(await database.unidadeFisica.count()).toBe(0);
    expect(await database.identificadorImei.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('rejeita colisões globais entre tenants com o mesmo erro neutro e rollback integral', async () => {
    const a = await tenant();
    const b = await tenant();
    const pa = await produto(a);
    const pb = await produto(b);
    const sa = await session('ADMINISTRADOR', a.empresa.id);
    const sb = await session('ADMINISTRADOR', b.empresa.id);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: url(a.empresa.id, pa.filialId),
          headers: sa.headers,
          payload: { produtoId: pa.id, imeis: ['490154203237518'] },
        })
      ).statusCode,
    ).toBe(201);
    const erros = [];
    for (const [p, s] of [
      [pa, sa],
      [pb, sb],
    ] as const) {
      const resposta = await app.inject({
        method: 'POST',
        url: url(p.empresaId, p.filialId),
        headers: s.headers,
        payload: {
          produtoId: p.id,
          imeis: ['356938035643809', '490154203237518'],
        },
      });
      expect(resposta.statusCode).toBe(409);
      expect(resposta.body).not.toContain('490154203237518');
      expect(resposta.body).not.toContain(a.empresa.id);
      const { requestId: _requestId, ...erro } = resposta.json();
      erros.push(erro);
    }
    expect(erros[0]).toEqual(erros[1]);
    expect(await database.unidadeFisica.count()).toBe(1);
    expect(await database.identificadorImei.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
  });

  it('serializa colisão concorrente de IMEI entre tenants e confirma somente uma unidade', async () => {
    const a = await tenant();
    const b = await tenant();
    const pa = await produto(a);
    const pb = await produto(b);
    const sa = await session('ADMINISTRADOR', a.empresa.id);
    const sb = await session('ADMINISTRADOR', b.empresa.id);
    const resultados = await Promise.all(
      [
        { produto: pa, sessao: sa },
        { produto: pb, sessao: sb },
      ].map(({ produto: p, sessao: s }) =>
        app.inject({
          method: 'POST',
          url: url(p.empresaId, p.filialId),
          headers: s.headers,
          payload: {
            produtoId: p.id,
            imeis: ['490154203237518'],
          },
        }),
      ),
    );
    expect(resultados.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(await database.unidadeFisica.count()).toBe(1);
    expect(await database.identificadorImei.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
  });

  it('autoriza por perfil, tenant e filial; não revela unidades em consultas manipuladas', async () => {
    const a = await tenant();
    const b = await tenant();
    const pa = await produto(a);
    const outraFilial = await produto(a, 1);
    const pb = await produto(b);
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const op = await session('OPERACIONAL', a.empresa.id, pa.filialId);
    const sa = await session('SUPER_ADMIN', null);
    const created = await app.inject({
      method: 'POST',
      url: url(a.empresa.id, pa.filialId),
      headers: op.headers,
      payload: { produtoId: pa.id },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: url(a.empresa.id, pa.filialId),
          headers: sa.headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: url(a.empresa.id, pa.filialId) }))
        .statusCode,
    ).toBe(401);
    for (const base of [
      url(b.empresa.id, pb.filialId),
      url(a.empresa.id, b.filiais[0].id),
      url(a.empresa.id, a.filiais[2].id),
    ])
      expect(
        (await app.inject({ method: 'GET', url: base, headers: admin.headers }))
          .statusCode,
      ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: url(a.empresa.id, outraFilial.filialId),
          headers: op.headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${url(a.empresa.id, outraFilial.filialId)}/${id}`,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(404);
    const adminB = await session('ADMINISTRADOR', b.empresa.id);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${url(b.empresa.id, pb.filialId)}/${id}`,
          headers: adminB.headers,
        })
      ).statusCode,
    ).toBe(404);
    for (const produtoId of [outraFilial.id, pb.id])
      expect(
        (
          await app.inject({
            method: 'POST',
            url: url(a.empresa.id, pa.filialId),
            headers: admin.headers,
            payload: { produtoId },
          })
        ).statusCode,
      ).toBe(404);
    const reconciliacaoUrl = `/empresas/${a.empresa.id}/filiais/${pa.filialId}/estoque/reconciliacao/${pa.id}`;
    const diagnostico = (
      await app.inject({
        method: 'GET',
        url: reconciliacaoUrl,
        headers: admin.headers,
      })
    ).json();
    const conferencia = await app.inject({
      method: 'POST',
      url: reconciliacaoUrl,
      headers: admin.headers,
      payload: {
        base: diagnostico.base,
        chaveIdempotencia: randomUUID(),
        justificativa: 'Conferência sem estoque atual',
        locais: diagnostico.locais
          .filter((l: { ativo: boolean }) => l.ativo)
          .map((l: { id: string }) => ({
            localId: l.id,
            contagem: 0,
            unidadesIds: [],
            novas: [],
          })),
        naoEncontradas: diagnostico.unidades.map((u: { id: string }) => u.id),
      },
    });
    expect(conferencia.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/empresas/${a.empresa.id}/filiais/${pa.filialId}/produtos/${pa.id}`,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: url(a.empresa.id, pa.filialId),
          headers: admin.headers,
          payload: { produtoId: pa.id },
        })
      ).statusCode,
    ).toBe(404);
    // O histórico da unidade permanece acessível após exclusão lógica do produto.
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${url(a.empresa.id, pa.filialId)}/${id}`,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: url(a.empresa.id, pa.filialId),
          headers: { cookie: admin.headers.cookie },
          payload: { produtoId: pa.id },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('reverte unidade e IMEIs quando a auditoria falha no commit', async () => {
    const a = await tenant();
    const p = await produto(a);
    const { headers } = await session('ADMINISTRADOR', a.empresa.id);
    await pool.query(
      `CREATE FUNCTION public.test_unidade_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha privada de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_unidade_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_unidade_audit_failure()`,
    );
    try {
      const resposta = await app.inject({
        method: 'POST',
        url: url(a.empresa.id, p.filialId),
        headers,
        payload: { produtoId: p.id, imeis: ['490154203237518'] },
      });
      expect(resposta.statusCode).toBe(500);
      expect(resposta.body).not.toContain('falha privada');
      expect(await database.unidadeFisica.count()).toBe(0);
      expect(await database.identificadorImei.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_unidade_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_unidade_audit_failure()');
    }
  });

  it('participa da transação externa e reverte cadastro e auditoria quando o chamador falha', async () => {
    const a = await tenant();
    const p = await produto(a);
    const { user } = await session('ADMINISTRADOR', a.empresa.id);
    // Fixtures persistidas; o executor real revalida todos os vínculos no banco.
    const context = {
      scope: 'FILIAL',
      access: 'READ_WRITE',
      perfil: 'ADMINISTRADOR',
      usuarioId: user.id,
      empresaId: a.empresa.id,
      filialId: p.filialId,
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    } as FilialAuthorizationContext;
    const executor = app.get(AuthorizedTenantTransactionExecutor);
    const service = app.get(UnidadesFisicasService);
    const audit = app.get(PrismaAuditRepositoryFactory);
    await expect(
      executor.write(
        context,
        prismaTransactionOperation(async (tx) => {
          const participante = new PrismaUnidadesFisicasTransaction(
            tx,
            context.empresaId,
            context.filialId,
            audit,
          );
          await service.registrarNaTransacao(participante, context, {
            produtoId: p.id,
            imeis: ['490154203237518'],
          });
          expect(await tx.unidadeFisica.count()).toBe(1);
          expect(await tx.identificadorImei.count()).toBe(1);
          throw new Error('falha do chamador');
        }),
      ),
    ).rejects.toThrow('falha do chamador');
    expect(await database.unidadeFisica.count()).toBe(0);
    expect(await database.identificadorImei.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('reforça Luhn, unicidade global e vínculos compostos no PostgreSQL', async () => {
    const a = await tenant();
    const b = await tenant();
    const pa = await produto(a);
    const pb = await produto(b);
    const unidade = await database.unidadeFisica.create({
      data: {
        empresaId: a.empresa.id,
        filialId: pa.filialId,
        produtoId: pa.id,
      },
    });
    const outra = await database.unidadeFisica.create({
      data: {
        empresaId: b.empresa.id,
        filialId: pb.filialId,
        produtoId: pb.id,
      },
    });
    for (const imei of [
      '490154203237519',
      '4901542032375180',
      '49015420323751',
      '４９０１５４２０３２３７５１８',
      ' 490154203237518',
    ])
      await expect(
        database.identificadorImei.create({
          data: {
            imei,
            unidadeId: unidade.id,
            empresaId: a.empresa.id,
            filialId: pa.filialId,
          },
        }),
      ).rejects.toThrow();
    await database.identificadorImei.create({
      data: {
        imei: '490154203237518',
        unidadeId: unidade.id,
        empresaId: a.empresa.id,
        filialId: pa.filialId,
      },
    });
    await expect(
      database.identificadorImei.create({
        data: {
          imei: '490154203237518',
          unidadeId: outra.id,
          empresaId: b.empresa.id,
          filialId: pb.filialId,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      database.identificadorImei.create({
        data: {
          imei: '356938035643809',
          unidadeId: unidade.id,
          empresaId: b.empresa.id,
          filialId: pb.filialId,
        },
      }),
    ).rejects.toThrow();
    await expect(
      database.unidadeFisica.create({
        data: {
          empresaId: a.empresa.id,
          filialId: pa.filialId,
          produtoId: pb.id,
        },
      }),
    ).rejects.toThrow();
    await expect(
      database.unidadeFisica.delete({ where: { id: unidade.id } }),
    ).rejects.toThrow();
  });

  it('aplica RLS real nas duas tabelas, sem bypass ou privilégios de alteração do runtime', async () => {
    const a = await tenant();
    const b = await tenant();
    const pa = await produto(a);
    const pb = await produto(b);
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const created = await app.inject({
      method: 'POST',
      url: url(a.empresa.id, pa.filialId),
      headers: admin.headers,
      payload: { produtoId: pa.id, imeis: ['490154203237518'] },
    });
    const id = created.json().id as string;
    const outra = await database.unidadeFisica.create({
      data: {
        empresaId: b.empresa.id,
        filialId: pb.filialId,
        produtoId: pb.id,
      },
    });
    await database.identificadorImei.create({
      data: {
        imei: '356938035643809',
        unidadeId: outra.id,
        empresaId: b.empresa.id,
        filialId: pb.filialId,
      },
    });
    for (const tabela of ['unidades_fisicas', 'identificadores_imei']) {
      expect(
        (await runtime.query(`SELECT * FROM public.${tabela}`)).rows,
      ).toEqual([]);
      const protecao = await pool.query(
        'SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = $1::regclass',
        [`public.${tabela}`],
      );
      expect(protecao.rows).toEqual([
        { relrowsecurity: true, relforcerowsecurity: true },
      ]);
      const permissoes = await runtime.query(
        `SELECT rolsuper, rolbypassrls, has_table_privilege(current_user, $1, 'UPDATE') AS alterar, has_table_privilege(current_user, $1, 'DELETE') AS excluir FROM pg_roles WHERE rolname = current_user`,
        [`public.${tabela}`],
      );
      expect(permissoes.rows).toEqual([
        {
          rolsuper: false,
          rolbypassrls: false,
          alterar: false,
          excluir: false,
        },
      ]);
    }
    await contexto(admin.user, pa.filialId, async (client) => {
      expect(
        (await client.query('SELECT id FROM public.unidades_fisicas')).rows,
      ).toEqual([{ id }]);
      expect(
        (await client.query('SELECT imei FROM public.identificadores_imei'))
          .rows,
      ).toEqual([{ imei: '490154203237518' }]);
    });
    await contexto(admin.user, a.filiais[1].id, async (client) => {
      expect(
        (await client.query('SELECT * FROM public.unidades_fisicas')).rows,
      ).toEqual([]);
      expect(
        (await client.query('SELECT * FROM public.identificadores_imei')).rows,
      ).toEqual([]);
    });
    await expect(
      runtime.query(
        'INSERT INTO public.unidades_fisicas (id, empresa_id, filial_id, produto_id) VALUES ($1,$2,$3,$4)',
        [randomUUID(), a.empresa.id, pa.filialId, pa.id],
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      runtime.query(
        'INSERT INTO public.identificadores_imei (imei, unidade_id, empresa_id, filial_id) VALUES ($1,$2,$3,$4)',
        ['000000000000018', id, a.empresa.id, pa.filialId],
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      contexto(admin.user, pa.filialId, (client) =>
        client.query(
          'INSERT INTO public.identificadores_imei (imei, unidade_id, empresa_id, filial_id) VALUES ($1,$2,$3,$4)',
          ['000000000000018', outra.id, b.empresa.id, pb.filialId],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    expect(
      (await runtime.query('SELECT * FROM public.identificadores_imei')).rows,
    ).toEqual([]);
  });
});
