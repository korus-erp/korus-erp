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

describe('produtos por filial HTTP/PostgreSQL', () => {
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
    await database.$executeRaw`TRUNCATE TABLE public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas`;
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
    return `/empresas/${empresaId}/filiais/${filialId}/produtos`;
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

  it('mantém catálogos e preços separados por filial e valida escopo de perfil/tenant', async () => {
    const a = await tenant();
    const b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      a.empresa.id,
      a.filiais[0].id,
    );
    const superAdmin = await session('SUPER_ADMIN', null);

    const primeiro = await app.inject({
      method: 'POST',
      url: url(a.empresa.id, a.filiais[0].id),
      headers: admin.headers,
      payload: {
        nome: 'Telefone X',
        categoriaId: a.categoria.id,
        controleEstoque: 'QUANTIDADE',
        precoVenda: '1200.5',
        precoCusto: '1000.00',
        marca: 'Marca',
        modelo: 'X',
        cor: 'Preto',
        armazenamento: '128 GB',
        condicao: 'NOVO',
        bateria: '100%',
        garantia: '12 meses',
        codigoBarras: '7891234567890',
      },
    });
    expect(primeiro.statusCode).toBe(201);
    expect(primeiro.json()).toMatchObject({
      nome: 'Telefone X',
      empresaId: a.empresa.id,
      filialId: a.filiais[0].id,
      categoriaId: a.categoria.id,
      controleEstoque: 'QUANTIDADE',
      precoVenda: '1200.50',
      precoCusto: '1000.00',
      condicao: 'NOVO',
    });

    const segundo = await app.inject({
      method: 'POST',
      url: url(a.empresa.id, a.filiais[1].id),
      headers: admin.headers,
      payload: {
        nome: 'Telefone X',
        categoriaId: a.categoria.id,
        controleEstoque: 'QUANTIDADE',
        precoVenda: '1300.00',
      },
    });
    expect(segundo.statusCode).toBe(201);
    expect(segundo.json()).toMatchObject({
      filialId: a.filiais[1].id,
      controleEstoque: 'QUANTIDADE',
      precoVenda: '1300.00',
      precoCusto: null,
    });

    const operacionalProduto = await app.inject({
      method: 'POST',
      url: url(a.empresa.id, a.filiais[0].id),
      headers: operacional.headers,
      payload: {
        nome: 'Cabo USB',
        categoriaId: a.categoria.id,
        controleEstoque: 'QUANTIDADE',
        precoVenda: '19.99',
      },
    });
    expect(operacionalProduto.statusCode).toBe(201);

    const listaFilialA = await app.inject({
      method: 'GET',
      url: url(a.empresa.id, a.filiais[0].id),
      headers: admin.headers,
    });
    expect(listaFilialA.json()).toMatchObject({
      total: 2,
      itens: [
        { nome: 'Cabo USB', precoVenda: '19.99' },
        { nome: 'Telefone X', precoVenda: '1200.50' },
      ],
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: url(a.empresa.id, a.filiais[1].id),
          headers: admin.headers,
        })
      ).json(),
    ).toMatchObject({
      total: 1,
      itens: [{ precoVenda: '1300.00' }],
    });

    for (const target of [
      url(b.empresa.id, b.filiais[0].id),
      url(a.empresa.id, b.filiais[0].id),
      url(a.empresa.id, a.filiais[2].id),
    ]) {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: target,
            headers: admin.headers,
          })
        ).statusCode,
      ).toBe(403);
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: url(a.empresa.id, a.filiais[0].id),
          headers: superAdmin.headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: url(b.empresa.id, b.filiais[0].id),
          headers: operacional.headers,
          payload: {
            nome: 'Manipulado',
            categoriaId: b.categoria.id,
            controleEstoque: 'QUANTIDADE',
            precoVenda: '1.00',
          },
        })
      ).statusCode,
    ).toBe(403);

    const categoriaOutroTenant = await app.inject({
      method: 'POST',
      url: url(a.empresa.id, a.filiais[0].id),
      headers: admin.headers,
      payload: {
        nome: 'Categoria indevida',
        categoriaId: b.categoria.id,
        controleEstoque: 'QUANTIDADE',
        precoVenda: '1.00',
      },
    });
    expect(categoriaOutroTenant.statusCode).toBe(404);
    expect(await database.produto.count()).toBe(3);
  });

  it('busca, filtra, edita e exclui logicamente com histórico auditado', async () => {
    const a = await tenant();
    const { user, headers } = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id);
    const created = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: {
        nome: 'Telefone 100%',
        categoriaId: a.categoria.id,
        controleEstoque: 'QUANTIDADE',
        precoVenda: '899.90',
        precoCusto: '700.00',
        marca: 'Marca',
        modelo: 'M1',
        codigoBarras: 'BARCODE-100',
        condicao: 'SEMINOVO',
      },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${base}?busca=%25&condicao=SEMINOVO&categoriaId=${a.categoria.id}`,
          headers,
        })
      ).json(),
    ).toMatchObject({ total: 1, itens: [{ id, nome: 'Telefone 100%' }] });

    const edited = await app.inject({
      method: 'PATCH',
      url: `${base}/${id}`,
      headers,
      payload: {
        precoVenda: '999999999.99',
        precoCusto: null,
        garantia: '6 meses',
      },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({
      controleEstoque: 'QUANTIDADE',
      precoVenda: '999999999.99',
      precoCusto: null,
      garantia: '6 meses',
    });

    const deleted = await app.inject({
      method: 'DELETE',
      url: `${base}/${id}`,
      headers,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toMatchObject({ id });
    expect(deleted.json().excluidoEm).toEqual(expect.any(String));
    expect(
      (await app.inject({ method: 'GET', url: base, headers })).json(),
    ).toMatchObject({ total: 0, itens: [] });
    for (const method of ['GET', 'PATCH', 'DELETE'] as const)
      expect(
        (
          await app.inject({
            method,
            url: `${base}/${id}`,
            headers,
            ...(method === 'PATCH' ? { payload: { nome: 'Novo nome' } } : {}),
          })
        ).statusCode,
      ).toBe(404);

    const persisted = await database.produto.findUnique({
      where: { id },
    });
    expect(persisted?.excluidoEm).toBeInstanceOf(Date);
    const events = await database.eventoAuditoria.findMany({
      where: { entidade: 'PRODUTO', entidadeId: id },
      orderBy: { ocorridoEm: 'asc' },
    });
    expect(events).toHaveLength(3);
    expect(events.map((event) => event.acao)).toEqual([
      'CRIAR_PRODUTO',
      'EDITAR_PRODUTO',
      'EXCLUIR_LOGICAMENTE_PRODUTO',
    ]);
    expect(events[0]).toMatchObject({
      atorUsuarioId: user.id,
      empresaId: a.empresa.id,
      filialId: a.filiais[0].id,
      antes: null,
      depois: { precoVenda: '899.90' },
    });
    expect(events[1]).toMatchObject({
      antes: { precoVenda: '899.90', precoCusto: '700.00' },
      depois: { precoVenda: '999999999.99', precoCusto: null },
    });
    expect(events[2]).toMatchObject({
      antes: { excluidoEm: null },
      depois: { excluidoEm: expect.any(String) },
    });
  });

  it('rejeita campos e decimais inválidos sem criar auditoria', async () => {
    const a = await tenant();
    const { headers } = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id);
    const valido = {
      nome: 'Produto',
      categoriaId: a.categoria.id,
      controleEstoque: 'QUANTIDADE',
      precoVenda: '10.00',
    };
    const invalidos = [
      { categoriaId: a.categoria.id, precoVenda: '10.00' },
      { nome: 'Produto', precoVenda: '10.00' },
      { nome: 'Produto', categoriaId: a.categoria.id },
      { ...valido, precoVenda: 10 },
      { ...valido, precoVenda: '10.001' },
      { ...valido, precoVenda: '-1.00' },
      { ...valido, precoVenda: '1000000000.00' },
      { ...valido, condicao: 'USADO' },
      { ...valido, bateria: 'b'.repeat(101) },
      { ...valido, garantia: 'g'.repeat(101) },
      { ...valido, empresaId: a.empresa.id },
    ];
    for (const payload of invalidos)
      expect(
        (await app.inject({ method: 'POST', url: base, headers, payload }))
          .statusCode,
      ).toBe(400);

    for (const query of [
      'pagina=0',
      'limite=101',
      'condicao=RECONDICIONADO',
      'categoriaId=inválida',
      'empresaId=manipulada',
      'busca=',
    ])
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `${base}?${query}`,
            headers,
          })
        ).statusCode,
      ).toBe(400);

    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${base}/00000000-0000-0000-0000-000000000001`,
          headers,
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(await database.produto.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
  });

  it('reverte produto e auditoria juntos quando o commit de auditoria falha', async () => {
    const a = await tenant();
    const { headers } = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id);
    const created = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: {
        nome: 'Produto original',
        categoriaId: a.categoria.id,
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
      },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    await pool.query(
      `CREATE FUNCTION public.test_produto_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de auditoria de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_produto_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_produto_audit_failure()`,
    );
    try {
      const failedCreate = await app.inject({
        method: 'POST',
        url: base,
        headers,
        payload: {
          nome: 'Produto revertido',
          categoriaId: a.categoria.id,
          controleEstoque: 'QUANTIDADE',
          precoVenda: '20.00',
        },
      });
      expect(failedCreate.statusCode).toBe(500);
      const failedEdit = await app.inject({
        method: 'PATCH',
        url: `${base}/${id}`,
        headers,
        payload: { precoVenda: '30.00' },
      });
      expect(failedEdit.statusCode).toBe(500);
      const failedDelete = await app.inject({
        method: 'DELETE',
        url: `${base}/${id}`,
        headers,
      });
      expect(failedDelete.statusCode).toBe(500);
      expect(failedCreate.body).not.toContain('falha de auditoria');
      const persisted = await database.produto.findUnique({ where: { id } });
      expect(persisted?.nome).toBe('Produto original');
      expect(persisted?.precoVenda.toFixed(2)).toBe('10.00');
      expect(persisted?.excluidoEm).toBeNull();
      expect(await database.produto.count()).toBe(1);
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(1);
    } finally {
      await pool.query(
        'DROP TRIGGER test_produto_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_produto_audit_failure()');
    }
  });

  it('aplica RLS com credencial runtime sem contexto e restringe filial/tenant', async () => {
    const a = await tenant();
    const b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const produto = await database.produto.create({
      data: {
        empresaId: a.empresa.id,
        filialId: a.filiais[0].id,
        categoriaId: a.categoria.id,
        nome: 'Privado',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
      },
    });
    await database.produto.create({
      data: {
        empresaId: b.empresa.id,
        filialId: b.filiais[0].id,
        categoriaId: b.categoria.id,
        nome: 'Outro tenant',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '20.00',
      },
    });

    expect(
      (await runtime.query('SELECT id FROM public.produtos')).rows,
    ).toEqual([]);
    await expect(
      runtime.query(
        `INSERT INTO public.produtos
          (id, empresa_id, filial_id, categoria_id, nome, preco_venda, controle_estoque, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'QUANTIDADE', now())`,
        [
          randomUUID(),
          a.empresa.id,
          a.filiais[0].id,
          a.categoria.id,
          'Sem contexto',
          '1.00',
        ],
      ),
    ).rejects.toThrow(/row-level security/i);

    await contexto(admin.user, a.filiais[0].id, async (client) => {
      expect(
        (await client.query('SELECT id FROM public.produtos')).rows,
      ).toEqual([{ id: produto.id }]);
    });
    await expect(
      contexto(admin.user, a.filiais[0].id, (client) =>
        client.query(
          `INSERT INTO public.produtos
            (id, empresa_id, filial_id, categoria_id, nome, preco_venda, controle_estoque, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'QUANTIDADE', now())`,
          [
            randomUUID(),
            b.empresa.id,
            b.filiais[0].id,
            b.categoria.id,
            'Outro tenant',
            '1.00',
          ],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await contexto(admin.user, a.filiais[0].id, async (client) => {
      const hidden = await client.query(
        'SELECT id FROM public.produtos WHERE empresa_id = $1',
        [b.empresa.id],
      );
      expect(hidden.rows).toEqual([]);
    });
  });
});
