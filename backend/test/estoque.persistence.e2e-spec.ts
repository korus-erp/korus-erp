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

const origin = 'http://localhost:3000';

describe('estoque HTTP/PostgreSQL', () => {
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
    await database.$executeRaw`TRUNCATE TABLE public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes,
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

  type Tenant = Awaited<ReturnType<typeof tenant>>;

  async function produto(
    dados: Tenant,
    indice = 0,
    nome = 'Produto de teste',
  ) {
    return database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[indice].id,
        categoriaId: dados.categoria.id,
        nome,
        precoVenda: '100.00',
      },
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
    return `/empresas/${empresaId}/filiais/${filialId}/estoque`;
  }

  function entrada(
    produtoId: string,
    extra: Record<string, unknown> = {},
  ) {
    return {
      tipo: 'ENTRADA',
      produtoId,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 1,
      custoUnitario: '10.00',
      origem: 'Compra',
      chaveIdempotencia: randomUUID(),
      ...extra,
    };
  }

  function ajuste(
    produtoId: string,
    sentido: 'AUMENTO' | 'REDUCAO',
    quantidade: number,
    extra: Record<string, unknown> = {},
  ) {
    return {
      tipo: 'AJUSTE',
      sentido,
      produtoId,
      classificacao: 'PROPRIO_LOJA',
      quantidade,
      justificativa: 'Inventário',
      chaveIdempotencia: randomUUID(),
      ...extra,
    };
  }

  async function post(
    headers: Record<string, string>,
    target: string,
    payload: object,
  ) {
    return app.inject({ method: 'POST', url: target, headers, payload });
  }

  async function get(headers: Record<string, string>, target: string) {
    return app.inject({ method: 'GET', url: target, headers });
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

  it('entrada aumenta o saldo uma vez e grava movimento e auditoria juntos', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);

    const response = await post(admin.headers, `${base}/movimentos`, {
      ...entrada(p.id, {
        quantidade: 3,
        custoUnitario: '1200.5',
        origem: '  Compra fornecedor  ',
        observacao: 'Lote inicial',
      }),
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body).toMatchObject({
      repetido: false,
      movimento: {
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        tipo: 'ENTRADA',
        sentido: 'AUMENTO',
        quantidade: 3,
        custoUnitario: '1200.50',
        origem: 'Compra fornecedor',
        destino: null,
        justificativa: null,
        observacao: 'Lote inicial',
        disponivelAnterior: 0,
        disponivelPosterior: 3,
        atorUsuarioId: admin.user.id,
      },
      saldo: {
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        disponivel: 3,
        reservado: 0,
        emTransito: 0,
      },
    });

    const lista = await get(admin.headers, `${base}/saldos`);
    expect(lista.json()).toMatchObject({
      total: 1,
      itens: [
        {
          produtoId: p.id,
          classificacao: 'PROPRIO_LOJA',
          disponivel: 3,
          produto: { id: p.id, nome: p.nome },
        },
      ],
    });

    const detalhe = await get(
      admin.headers,
      `${base}/saldos/${p.id}`,
    );
    expect(detalhe.json()).toEqual([
      {
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        disponivel: 3,
        reservado: 0,
        emTransito: 0,
        atualizadoEm: expect.any(String),
      },
      {
        produtoId: p.id,
        classificacao: 'PROPRIO_TERCEIRO',
        disponivel: 0,
        reservado: 0,
        emTransito: 0,
        atualizadoEm: null,
      },
    ]);

    const eventos = await database.eventoAuditoria.findMany({
      where: { entidade: 'MOVIMENTO_ESTOQUE', entidadeId: body.movimento.id },
    });
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({
      acao: 'REGISTRAR_ENTRADA_ESTOQUE',
      atorUsuarioId: admin.user.id,
      empresaId: a.empresa.id,
      filialId: a.filiais[0].id,
      antes: { disponivel: 0, reservado: 0, emTransito: 0 },
      depois: {
        disponivel: 3,
        reservado: 0,
        emTransito: 0,
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        tipo: 'ENTRADA',
        sentido: 'AUMENTO',
        quantidade: 3,
      },
    });
  });

  it('mantém loja e terceiros separados; saída afeta somente a classificação escolhida', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);

    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id, {
        quantidade: 5,
      }))).statusCode,
    ).toBe(201);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id, {
        quantidade: 2,
        classificacao: 'PROPRIO_TERCEIRO',
      }))).statusCode,
    ).toBe(201);

    const lista = await get(admin.headers, `${base}/saldos`);
    expect(lista.json()).toMatchObject({
      total: 2,
      itens: [
        { classificacao: 'PROPRIO_LOJA', disponivel: 5 },
        { classificacao: 'PROPRIO_TERCEIRO', disponivel: 2 },
      ],
    });

    const saida = await post(admin.headers, `${base}/movimentos`, {
      tipo: 'SAIDA',
      produtoId: p.id,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 3,
      destino: 'Descarte',
      chaveIdempotencia: randomUUID(),
    });
    expect(saida.statusCode).toBe(201);
    expect(saida.json()).toMatchObject({
      movimento: { tipo: 'SAIDA', sentido: 'REDUCAO', destino: 'Descarte' },
      saldo: { classificacao: 'PROPRIO_LOJA', disponivel: 2 },
    });

    const detalhe = await get(admin.headers, `${base}/saldos/${p.id}`);
    expect(detalhe.json()).toMatchObject([
      { classificacao: 'PROPRIO_LOJA', disponivel: 2 },
      { classificacao: 'PROPRIO_TERCEIRO', disponivel: 2 },
    ]);
  });

  it('não permite saída ou ajuste abaixo de zero', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id))).statusCode,
    ).toBe(201);

    const saida = await post(admin.headers, `${base}/movimentos`, {
      tipo: 'SAIDA',
      produtoId: p.id,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 2,
      destino: 'Descarte',
      chaveIdempotencia: randomUUID(),
    });
    expect(saida.statusCode).toBe(409);

    const ajusteNegativo = await post(
      admin.headers,
      `${base}/movimentos`,
      ajuste(p.id, 'REDUCAO', 2),
    );
    expect(ajusteNegativo.statusCode).toBe(409);

    expect(
      (await database.saldoEstoque.findFirst({
        where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
      }))?.quantidadeDisponivel,
    ).toBe(1);
    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(await database.eventoAuditoria.count()).toBe(1);

    expect(
      (await post(admin.headers, `${base}/movimentos`, ajuste(p.id, 'REDUCAO', 1)))
        .statusCode,
    ).toBe(201);
    expect((await post(admin.headers, `${base}/movimentos`, {
      tipo: 'SAIDA',
      produtoId: p.id,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 1,
      destino: 'Descarte',
      chaveIdempotencia: randomUUID(),
    })).statusCode).toBe(409);
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(await database.eventoAuditoria.count()).toBe(2);
  });

  it('registra ajustes de aumento e redução com justificativa', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id, {
        quantidade: 2,
      }))).statusCode,
    ).toBe(201);

    const aumento = await post(
      admin.headers,
      `${base}/movimentos`,
      ajuste(p.id, 'AUMENTO', 3),
    );
    expect(aumento.statusCode).toBe(201);
    expect(aumento.json()).toMatchObject({
      movimento: {
        tipo: 'AJUSTE',
        sentido: 'AUMENTO',
        justificativa: 'Inventário',
        disponivelAnterior: 2,
        disponivelPosterior: 5,
      },
      saldo: { disponivel: 5 },
    });

    const reducao = await post(
      admin.headers,
      `${base}/movimentos`,
      ajuste(p.id, 'REDUCAO', 4),
    );
    expect(reducao.statusCode).toBe(201);
    expect(reducao.json()).toMatchObject({
      movimento: { disponivelAnterior: 5, disponivelPosterior: 1 },
      saldo: { disponivel: 1 },
    });

    expect(
      (await post(admin.headers, `${base}/movimentos`, {
        tipo: 'AJUSTE',
        sentido: 'REDUCAO',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        chaveIdempotencia: randomUUID(),
      })).statusCode,
    ).toBe(400);
    expect(await database.movimentoEstoque.count()).toBe(3);
    expect(await database.eventoAuditoria.count()).toBe(3);
  });

  it('replay idempotente não duplica movimento, saldo ou auditoria', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const outroAdmin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    const operacaoVinculadaId = randomUUID();
    const payload = {
      ...entrada(p.id, { quantidade: 4, operacaoVinculadaId }),
    };

    const first = await post(admin.headers, `${base}/movimentos`, payload);
    expect(first.statusCode).toBe(201);
    const movementId = first.json().movimento.id;
    expect(first.json()).toMatchObject({
      repetido: false,
      saldo: { disponivel: 4 },
    });

    const replay = await post(admin.headers, `${base}/movimentos`, {
      ...payload,
      produtoId: p.id.toUpperCase(),
      operacaoVinculadaId: operacaoVinculadaId.toUpperCase(),
      chaveIdempotencia: payload.chaveIdempotencia.toUpperCase(),
    });
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toMatchObject({
      repetido: true,
      movimento: {
        id: movementId,
        produtoId: p.id,
        operacaoVinculadaId,
      },
      saldo: { disponivel: 4 },
    });

    const divergente = await post(admin.headers, `${base}/movimentos`, {
      ...payload,
      quantidade: 5,
    });
    expect(divergente.statusCode).toBe(409);

    const outroAtor = await post(outroAdmin.headers, `${base}/movimentos`, payload);
    expect(outroAtor.statusCode).toBe(409);

    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(await database.eventoAuditoria.count()).toBe(1);
    expect(
      (await database.saldoEstoque.findFirst({
        where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
      }))?.quantidadeDisponivel,
    ).toBe(4);
  });

  it('rejeita a mesma chave idempotente em outra filial da mesma empresa', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const pCentro = await produto(a, 0);
    const pNorte = await produto(a, 1);
    const centro = url(a.empresa.id, a.filiais[0].id);
    const norte = url(a.empresa.id, a.filiais[1].id);
    const chave = randomUUID();

    const first = await post(admin.headers, `${centro}/movimentos`, {
      ...entrada(pCentro.id),
      chaveIdempotencia: chave,
    });
    expect(first.statusCode).toBe(201);

    const second = await post(admin.headers, `${norte}/movimentos`, {
      ...entrada(pNorte.id),
      chaveIdempotencia: chave,
    });
    expect(second.statusCode).toBe(409);
    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(await database.eventoAuditoria.count()).toBe(1);
    expect(
      await database.saldoEstoque.count({ where: { produtoId: pNorte.id } }),
    ).toBe(0);
  });

  it('duas saídas simultâneas não deixam saldo negativo', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id))).statusCode,
    ).toBe(201);

    const saques = await Promise.all([
      post(admin.headers, `${base}/movimentos`, {
        tipo: 'SAIDA',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        destino: 'Descarte',
        chaveIdempotencia: randomUUID(),
      }),
      post(admin.headers, `${base}/movimentos`, {
        tipo: 'SAIDA',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        destino: 'Descarte',
        chaveIdempotencia: randomUUID(),
      }),
    ]);
    expect(saques.map((item) => item.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(await database.eventoAuditoria.count()).toBe(2);
    expect(
      (await database.saldoEstoque.findFirst({
        where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
      }))?.quantidadeDisponivel,
    ).toBe(0);
  });

  it('duas requisições simultâneas com a mesma chave geram um único movimento', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    const operacaoVinculadaId = randomUUID();
    const payload = entrada(p.id, { quantidade: 7, operacaoVinculadaId });

    const responses = await Promise.all([
      post(admin.headers, `${base}/movimentos`, payload),
      post(admin.headers, `${base}/movimentos`, {
        ...payload,
        produtoId: p.id.toUpperCase(),
        operacaoVinculadaId: operacaoVinculadaId.toUpperCase(),
        chaveIdempotencia: payload.chaveIdempotencia.toUpperCase(),
      }),
    ]);
    expect(responses.map((item) => item.statusCode)).toEqual([201, 201]);
    const bodies = responses.map((item) => item.json());
    expect(bodies[0].movimento.id).toBe(bodies[1].movimento.id);
    expect(
      bodies
        .map((item) => item.repetido)
        .sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(await database.eventoAuditoria.count()).toBe(1);
    expect(
      (await database.saldoEstoque.findFirst({
        where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
      }))?.quantidadeDisponivel,
    ).toBe(7);
  });

  it('serializa duas primeiras entradas simultâneas no mesmo saldo', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);

    const responses = await Promise.all([
      post(admin.headers, `${base}/movimentos`, entrada(p.id, { quantidade: 2 })),
      post(admin.headers, `${base}/movimentos`, entrada(p.id, { quantidade: 3 })),
    ]);

    expect(responses.map((item) => item.statusCode)).toEqual([201, 201]);
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(await database.eventoAuditoria.count()).toBe(2);
    expect(
      (await database.saldoEstoque.findFirst({
        where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
      }))?.quantidadeDisponivel,
    ).toBe(5);
  });

  it('reverte saldo, movimento e chave quando a auditoria falha, permitindo retry', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    const payload = entrada(p.id);
    await pool.query(
      `CREATE FUNCTION public.test_estoque_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de auditoria de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_estoque_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_estoque_audit_failure()`,
    );
    try {
      const failed = await post(admin.headers, `${base}/movimentos`, payload);
      expect(failed.statusCode).toBe(500);
      expect(failed.body).not.toContain('falha de auditoria');
      expect(await database.movimentoEstoque.count()).toBe(0);
      expect(await database.saldoEstoque.count()).toBe(0);
      expect(await database.eventoAuditoria.count()).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_estoque_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_estoque_audit_failure()');
    }

    const retry = await post(admin.headers, `${base}/movimentos`, payload);
    expect(retry.statusCode).toBe(201);
    expect(retry.json()).toMatchObject({ saldo: { disponivel: 1 } });
    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(await database.eventoAuditoria.count()).toBe(1);
  });

  it('reverte o saldo quando a inserção do movimento falha', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    await pool.query(
      `CREATE FUNCTION public.test_estoque_movimento_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de movimento de teste'; END $$`,
    );
    await pool.query(
      `CREATE TRIGGER test_estoque_movimento_failure AFTER INSERT ON public.movimentos_estoque FOR EACH ROW EXECUTE FUNCTION public.test_estoque_movimento_failure()`,
    );
    try {
      const failed = await post(
        admin.headers,
        `${base}/movimentos`,
        entrada(p.id),
      );
      expect(failed.statusCode).toBe(500);
      expect(failed.body).not.toContain('falha de movimento');
      expect(await database.saldoEstoque.count()).toBe(0);
      expect(await database.movimentoEstoque.count()).toBe(0);
      expect(await database.eventoAuditoria.count()).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_estoque_movimento_failure ON public.movimentos_estoque',
      );
      await pool.query('DROP FUNCTION public.test_estoque_movimento_failure()');
    }
  });

  it('aplica RLS e limita o runtime a SELECT/INSERT', async () => {
    const a = await tenant();
    const b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const pb = await produto(b);
    const base = url(a.empresa.id, a.filiais[0].id);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id))).statusCode,
    ).toBe(201);

    expect(
      (await runtime.query('SELECT produto_id FROM public.saldos_estoque')).rows,
    ).toEqual([]);
    expect(
      (await runtime.query('SELECT id FROM public.movimentos_estoque')).rows,
    ).toEqual([]);
    await expect(
      contexto(admin.user, a.filiais[0].id, (client) =>
        client.query(
          `INSERT INTO public.saldos_estoque
            (empresa_id, filial_id, produto_id, classificacao)
           VALUES ($1, $2, $3, 'PROPRIO_LOJA')`,
          [b.empresa.id, b.filiais[0].id, pb.id],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      contexto(admin.user, a.filiais[0].id, (client) =>
        client.query(
          `INSERT INTO public.movimentos_estoque
            (id, empresa_id, filial_id, produto_id, classificacao, tipo, sentido,
             quantidade, origem, chave_idempotencia, hash_conteudo,
             disponivel_anterior, disponivel_posterior, ator_usuario_id)
           VALUES ($1, $2, $3, $4, 'PROPRIO_LOJA', 'ENTRADA', 'AUMENTO', 1,
             'Compra', $5, $6, 0, 1, $7)`,
          [
            randomUUID(),
            b.empresa.id,
            b.filiais[0].id,
            pb.id,
            randomUUID(),
            'a'.repeat(64),
            admin.user.id,
          ],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      runtime.query('UPDATE public.movimentos_estoque SET quantidade = 1'),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      runtime.query('DELETE FROM public.movimentos_estoque'),
    ).rejects.toThrow(/permission denied/i);

    await contexto(admin.user, a.filiais[0].id, async (client) => {
      expect(
        (await client.query('SELECT produto_id FROM public.saldos_estoque')).rows,
      ).toHaveLength(1);
      expect(
        (await client.query('SELECT id FROM public.movimentos_estoque')).rows,
      ).toHaveLength(1);
      expect(
        (
          await client.query(
            'SELECT produto_id FROM public.saldos_estoque WHERE empresa_id = $1',
            [b.empresa.id],
          )
        ).rows,
      ).toEqual([]);
    });
  });

  it('aplica perfis, tenant e filial inativa', async () => {
    const a = await tenant();
    const b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const operacionalCentro = await session(
      'OPERACIONAL',
      a.empresa.id,
      a.filiais[0].id,
    );
    const operacionalNorte = await session(
      'OPERACIONAL',
      a.empresa.id,
      a.filiais[1].id,
    );
    const superAdmin = await session('SUPER_ADMIN', null);
    const p = await produto(a);
    const pb = await produto(b);
    const centro = url(a.empresa.id, a.filiais[0].id);
    const inativa = url(a.empresa.id, a.filiais[2].id);
    const outroTenant = url(b.empresa.id, b.filiais[0].id);

    for (const [headers, target, produtoId] of [
      [admin.headers, inativa, p.id],
      [admin.headers, outroTenant, pb.id],
      [superAdmin.headers, centro, p.id],
      [operacionalNorte.headers, centro, p.id],
    ] as const)
      expect(
        (await post(headers, `${target}/movimentos`, entrada(produtoId)))
          .statusCode,
      ).toBe(403);
    expect((await get(admin.headers, `${outroTenant}/saldos`)).statusCode).toBe(
      403,
    );

    expect(
      (await post(operacionalCentro.headers, `${centro}/movimentos`, entrada(p.id)))
        .statusCode,
    ).toBe(201);
    expect(
      (await post(admin.headers, `${centro}/movimentos`, entrada(p.id))).statusCode,
    ).toBe(201);
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(
      (
        await database.movimentoEstoque.findMany({
          select: { filialId: true, atorUsuarioId: true },
        })
      ).every((item) => item.filialId === a.filiais[0].id),
    ).toBe(true);
  });

  it('vincula produto à empresa/filial e preserva histórico após exclusão lógica', async () => {
    const a = await tenant();
    const b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const pNorte = await produto(a, 1, 'Produto Norte');
    const pOutroTenant = await produto(b, 0, 'Produto outro tenant');
    const pCentro = await produto(a, 0, 'Produto Centro');
    const centro = url(a.empresa.id, a.filiais[0].id);

    for (const produtoId of [pNorte.id, pOutroTenant.id])
      expect(
        (await post(admin.headers, `${centro}/movimentos`, entrada(produtoId)))
          .statusCode,
      ).toBe(404);

    expect(
      (await post(admin.headers, `${centro}/movimentos`, entrada(pCentro.id)))
        .statusCode,
    ).toBe(201);
    await database.produto.update({
      where: { id: pCentro.id },
      data: { excluidoEm: new Date() },
    });
    expect(
      (await post(admin.headers, `${centro}/movimentos`, entrada(pCentro.id)))
        .statusCode,
    ).toBe(404);
    expect(
      (await get(admin.headers, `${centro}/saldos`)).json(),
    ).toMatchObject({ total: 0, itens: [] });
    expect(
      (await get(admin.headers, `${centro}/saldos/${pCentro.id}`)).statusCode,
    ).toBe(404);
    const historico = await get(admin.headers, `${centro}/movimentos`);
    expect(historico.json()).toMatchObject({
      total: 1,
      itens: [{ produtoId: pCentro.id, produto: { id: pCentro.id } }],
    });
  });

  it('consulta histórico com filtros, paginação e sem campos internos', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p1 = await produto(a, 0, 'Produto 1');
    const p2 = await produto(a, 0, 'Produto 2');
    const base = url(a.empresa.id, a.filiais[0].id);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p1.id))).statusCode,
    ).toBe(201);
    expect(
      (await post(admin.headers, `${base}/movimentos`, entrada(p2.id, {
        classificacao: 'PROPRIO_TERCEIRO',
      }))).statusCode,
    ).toBe(201);
    expect(
      (await post(admin.headers, `${base}/movimentos`, {
        tipo: 'SAIDA',
        produtoId: p1.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        destino: 'Descarte',
        chaveIdempotencia: randomUUID(),
      })).statusCode,
    ).toBe(201);

    const todos = await get(admin.headers, `${base}/movimentos`);
    expect(todos.json()).toMatchObject({ total: 3, pagina: 1, limite: 20 });
    expect(todos.json().itens).toHaveLength(3);
    for (const item of todos.json().itens) {
      expect(item).not.toHaveProperty('hashConteudo');
      expect(item).not.toHaveProperty('chaveIdempotencia');
      expect(item.produto).toMatchObject({ id: expect.any(String) });
    }
    expect(
      (await get(admin.headers, `${base}/movimentos?produtoId=${p1.id}`)).json(),
    ).toMatchObject({ total: 2 });
    expect(
      (await get(admin.headers, `${base}/movimentos?tipo=SAIDA`)).json(),
    ).toMatchObject({ total: 1, itens: [{ tipo: 'SAIDA' }] });
    expect(
      (
        await get(
          admin.headers,
          `${base}/movimentos?classificacao=PROPRIO_TERCEIRO`,
        )
      ).json(),
    ).toMatchObject({ total: 1, itens: [{ classificacao: 'PROPRIO_TERCEIRO' }] });
    expect(
      (await get(admin.headers, `${base}/movimentos?pagina=2&limite=1`)).json(),
    ).toMatchObject({ total: 3, pagina: 2, limite: 1 });
    expect(
      (await get(admin.headers, `${base}/movimentos?pagina=2&limite=1`)).json()
        .itens,
    ).toHaveLength(1);

    for (const query of [
      'pagina=0',
      'limite=101',
      'tipo=TRANSFERENCIA',
      'classificacao=CLIENTE',
      'campo=1',
    ])
      expect(
        (await get(admin.headers, `${base}/movimentos?${query}`)).statusCode,
      ).toBe(400);
  });

  it('rejeita payloads inválidos e classificação de custódia sem efeitos', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    const validos = entrada(p.id);
    const invalidos = [
      { ...validos, tipo: undefined },
      { ...validos, tipo: 'TRANSFERENCIA' },
      { ...validos, classificacao: 'CLIENTE' },
      { ...validos, classificacao: 'TERCEIROS' },
      { ...validos, quantidade: 0 },
      { ...validos, quantidade: '2' },
      { ...validos, quantidade: 2.5 },
      { ...validos, origem: undefined },
      { ...validos, destino: 'Descarte' },
      { ...validos, custoUnitario: '1.999' },
      { ...validos, produtoId: 'produto' },
      { ...validos, chaveIdempotencia: 'chave' },
      { ...validos, operacaoVinculadaId: 'operacao' },
      { ...validos, campoDesconhecido: true },
      {
        tipo: 'SAIDA',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        chaveIdempotencia: randomUUID(),
      },
      {
        tipo: 'SAIDA',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        origem: 'Loja',
        destino: 'Descarte',
        chaveIdempotencia: randomUUID(),
      },
      {
        tipo: 'SAIDA',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        destino: 'Descarte',
        custoUnitario: '10.00',
        chaveIdempotencia: randomUUID(),
      },
      {
        tipo: 'AJUSTE',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        justificativa: 'Inventário',
        chaveIdempotencia: randomUUID(),
      },
      {
        tipo: 'AJUSTE',
        sentido: 'AUMENTO',
        produtoId: p.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        chaveIdempotencia: randomUUID(),
      },
    ];
    for (const payload of invalidos)
      expect(
        (await post(admin.headers, `${base}/movimentos`, payload)).statusCode,
      ).toBe(400);

    for (const query of [
      'pagina=0',
      'limite=101',
      'classificacao=CLIENTE',
      'campo=1',
    ])
      expect(
        (await get(admin.headers, `${base}/saldos?${query}`)).statusCode,
      ).toBe(400);

    expect(await database.movimentoEstoque.count()).toBe(0);
    expect(await database.saldoEstoque.count()).toBe(0);
    expect(await database.eventoAuditoria.count()).toBe(0);
  });

  it('reforça restrições de saldo, movimento e chave no PostgreSQL', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    await expect(
      pool.query(
        `INSERT INTO public.saldos_estoque
          (empresa_id, filial_id, produto_id, classificacao, quantidade_disponivel)
         VALUES ($1, $2, $3, 'PROPRIO_LOJA', -1)`,
        [a.empresa.id, a.filiais[0].id, p.id],
      ),
    ).rejects.toThrow(/check constraint/i);

    const inserirMovimento = (overrides: {
      quantidade?: number;
      tipo?: string;
      sentido?: string;
      justificativa?: string | null;
      disponivelPosterior?: number;
      chave?: string;
    } = {}) => {
      const tipo = overrides.tipo ?? 'ENTRADA';
      return pool.query(
        `INSERT INTO public.movimentos_estoque
          (id, empresa_id, filial_id, produto_id, classificacao, tipo, sentido,
           quantidade, origem, destino, justificativa, chave_idempotencia,
           hash_conteudo, disponivel_anterior, disponivel_posterior,
           ator_usuario_id)
         VALUES ($1, $2, $3, $4, 'PROPRIO_LOJA', $5, $6, $7, $8, $9, $10, $11,
           $12, 0, $13, $14)`,
        [
          randomUUID(),
          a.empresa.id,
          a.filiais[0].id,
          p.id,
          tipo,
          overrides.sentido ?? 'AUMENTO',
          overrides.quantidade ?? 1,
          tipo === 'ENTRADA' ? 'Compra' : null,
          tipo === 'SAIDA' ? 'Descarte' : null,
          overrides.justificativa ?? null,
          overrides.chave ?? randomUUID(),
          'b'.repeat(64),
          overrides.disponivelPosterior ?? 1,
          admin.user.id,
        ],
      );
    };

    await expect(inserirMovimento({ quantidade: 0 })).rejects.toThrow(
      /check constraint/i,
    );
    await expect(
      inserirMovimento({ disponivelPosterior: 2 }),
    ).rejects.toThrow(/check constraint/i);
    await expect(
      inserirMovimento({
        tipo: 'AJUSTE',
        sentido: 'REDUCAO',
        justificativa: null,
        disponivelPosterior: 0,
      }),
    ).rejects.toThrow(/check constraint/i);

    const chave = randomUUID();
    await inserirMovimento({ chave });
    await expect(inserirMovimento({ chave })).rejects.toThrow(
      /duplicate key/i,
    );
  });
});
