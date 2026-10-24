import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
    await database.$executeRaw`TRUNCATE TABLE public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes,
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

  async function produto(dados: Tenant, indice = 0, nome = 'Produto de teste') {
    return database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[indice].id,
        categoriaId: dados.categoria.id,
        nome,
        controleEstoque: 'QUANTIDADE',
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

  function entrada(produtoId: string, extra: Record<string, unknown> = {}) {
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
    payload: Record<string, unknown>,
  ) {
    if (
      payload.classificacao === 'PROPRIO_LOJA' &&
      payload.localId === undefined
    ) {
      const filialId = target.split('/')[4];
      const local = await database.localEstoque.findFirstOrThrow({
        where: { filialId, protegido: true },
      });
      payload = { ...payload, localId: local.id };
    }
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

  async function prepararLocais() {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const p = await produto(dados);
    const base = `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/locais`;
    const inicial = await database.localEstoque.findFirstOrThrow({
      where: { filialId: dados.filiais[0].id, protegido: true },
    });
    const response = await post(admin.headers, base, {
      codigo: ' balcao ',
      descricao: 'Balcão',
    });
    expect(response.statusCode).toBe(201);
    return {
      dados,
      admin,
      p,
      base,
      inicial,
      balcao: response.json() as { id: string },
    };
  }

  it('locais: código imutável, descrição repetível, estados e permissões reais', async () => {
    const { dados, admin, base, inicial, balcao } = await prepararLocais();
    expect(
      (
        await post(admin.headers, base, {
          codigo: 'BALCAO',
          descricao: 'Outro',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(admin.headers, base, {
          codigo: 'OUTRO',
          descricao: 'Balcão',
        })
      ).statusCode,
    ).toBe(201);
    const patch = (id: string, payload: object) =>
      app.inject({
        method: 'PATCH',
        url: `${base}/${id}`,
        headers: admin.headers,
        payload,
      });
    expect((await patch(balcao.id, { codigo: 'OUTRO2' })).statusCode).toBe(400);
    expect((await patch(inicial.id, { descricao: 'Outro' })).statusCode).toBe(
      409,
    );
    expect(
      (await patch(balcao.id, { descricao: 'Novo balcão', ativo: false }))
        .statusCode,
    ).toBe(200);
    expect(
      (await get(admin.headers, `${base}?ativo=false&busca=Novo`)).json().total,
    ).toBe(1);
    expect((await patch(balcao.id, { ativo: true })).statusCode).toBe(200);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    expect(
      (
        await post(operacional.headers, base, {
          codigo: 'VEDADO',
          descricao: 'Vedado',
        })
      ).statusCode,
    ).toBe(403);
    expect((await get(operacional.headers, base)).statusCode).toBe(200);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'CRIAR_LOCAL_PADRAO', empresaId: dados.empresa.id },
      }),
    ).toBe(3);
    const outro = await tenant();
    expect(
      (
        await get(
          admin.headers,
          `/empresas/${outro.empresa.id}/filiais/${outro.filiais[0].id}/locais`,
        )
      ).statusCode,
    ).toBe(403);
    const superAdmin = await session('SUPER_ADMIN', null);
    expect((await get(superAdmin.headers, base)).statusCode).toBe(403);
    expect(
      (await runtime.query('SELECT id FROM public.locais_estoque')).rows,
    ).toEqual([]);
    expect(
      (await runtime.query('SELECT produto_id FROM public.saldos_locais')).rows,
    ).toEqual([]);
    await expect(
      runtime.query('UPDATE public.movimentos_locais SET quantidade = 0'),
    ).rejects.toThrow(/permission denied/i);
  });

  it('locais: movimentos e correções preservam total e usam descrição atual, sem duplicação', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    const estoque = url(dados.empresa.id, dados.filiais[0].id);
    expect(
      (
        await post(
          admin.headers,
          `${estoque}/movimentos`,
          entrada(p.id, { quantidade: 10 }),
        )
      ).statusCode,
    ).toBe(201);
    const comando = {
      produtoId: p.id,
      origemLocalId: inicial.id,
      destinoLocalId: balcao.id,
      quantidade: 4,
      chaveIdempotencia: randomUUID(),
    };
    const primeiro = await post(admin.headers, `${base}/movimentos`, comando);
    expect(primeiro.statusCode).toBe(201);
    expect(
      (await post(admin.headers, `${base}/movimentos`, comando)).json(),
    ).toMatchObject({
      repetido: true,
      movimento: { id: primeiro.json().movimento.id },
    });
    expect(
      (
        await post(admin.headers, `${base}/movimentos`, {
          ...comando,
          quantidade: 3,
        })
      ).statusCode,
    ).toBe(409);
    const saida = {
      tipo: 'SAIDA',
      produtoId: p.id,
      classificacao: 'PROPRIO_LOJA',
      localId: balcao.id,
      quantidade: 5,
      destino: 'Descarte',
      chaveIdempotencia: randomUUID(),
    };
    expect(
      (await post(admin.headers, `${estoque}/movimentos`, saida)).statusCode,
    ).toBe(409);
    expect(
      (
        await post(admin.headers, `${base}/movimentos`, {
          ...comando,
          quantidade: 1,
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await post(admin.headers, `${estoque}/movimentos`, saida)).statusCode,
    ).toBe(201);
    const correcao = {
      ...comando,
      quantidade: 1,
      movimentoOriginalId: primeiro.json().movimento.id,
      justificativa: 'Conferência',
      chaveIdempotencia: randomUUID(),
    };
    expect(
      (await post(admin.headers, `${base}/movimentos`, correcao)).statusCode,
    ).toBe(201);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${base}/${balcao.id}`,
          headers: admin.headers,
          payload: { descricao: 'Balcão novo' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await get(admin.headers, `${base}/movimentos?localId=${balcao.id}`)
      ).json().itens[0],
    ).toMatchObject({
      destino: 'Balcão novo',
      movimentoOriginalId: primeiro.json().movimento.id,
    });
    expect(
      (await get(admin.headers, `${estoque}/saldos/${p.id}`)).json()[0]
        .disponivel,
    ).toBe(5);
    expect(
      (await get(admin.headers, `${base}/saldos`))
        .json()
        .itens.reduce(
          (s: number, row: { quantidade: number }) => s + row.quantidade,
          0,
        ),
    ).toBe(5);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${base}/${balcao.id}`,
          headers: admin.headers,
          payload: { ativo: false },
        })
      ).statusCode,
    ).toBe(409);
    // A chave é global por empresa, inclusive entre operações de tipos diferentes.
    expect(
      (
        await post(
          admin.headers,
          `${estoque}/movimentos`,
          entrada(p.id, { chaveIdempotencia: comando.chaveIdempotencia }),
        )
      ).statusCode,
    ).toBe(409);
  });

  it('locais: concorrência e inativação não perdem quantidade nem produzem negativo', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    const estoque = url(dados.empresa.id, dados.filiais[0].id);
    await post(
      admin.headers,
      `${estoque}/movimentos`,
      entrada(p.id, { quantidade: 5 }),
    );
    const comando = {
      produtoId: p.id,
      origemLocalId: inicial.id,
      destinoLocalId: balcao.id,
      quantidade: 4,
    };
    const resultados = await Promise.all(
      [1, 2].map(() =>
        post(admin.headers, `${base}/movimentos`, {
          ...comando,
          chaveIdempotencia: randomUUID(),
        }),
      ),
    );
    expect(resultados.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const movimento = {
      ...comando,
      quantidade: 1,
      chaveIdempotencia: randomUUID(),
    };
    const [m, inativo] = await Promise.all([
      post(admin.headers, `${base}/movimentos`, movimento),
      app.inject({
        method: 'PATCH',
        url: `${base}/${balcao.id}`,
        headers: admin.headers,
        payload: { ativo: false },
      }),
    ]);
    expect(m.statusCode).toBe(201);
    expect(inativo.statusCode).toBe(409);
    expect(
      (await get(admin.headers, `${base}/saldos`))
        .json()
        .itens.reduce(
          (s: number, row: { quantidade: number }) => s + row.quantidade,
          0,
        ),
    ).toBe(5);
  });

  it('locais: falha de auditoria reverte saldos, chave e movimento na confirmação', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    await post(
      admin.headers,
      `${url(dados.empresa.id, dados.filiais[0].id)}/movimentos`,
      entrada(p.id, { quantidade: 3 }),
    );
    await pool.query(
      `CREATE FUNCTION public.test_local_rollback() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'MOVIMENTAR_ENTRE_LOCAIS' THEN RAISE EXCEPTION 'forced rollback'; END IF; RETURN NEW; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_local_rollback AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_local_rollback()`,
    );
    const comando = {
      produtoId: p.id,
      origemLocalId: inicial.id,
      destinoLocalId: balcao.id,
      quantidade: 2,
      chaveIdempotencia: randomUUID(),
    };
    try {
      expect(
        (await post(admin.headers, `${base}/movimentos`, comando)).statusCode,
      ).toBe(500);
      expect(await database.movimentoLocal.count()).toBe(0);
      expect(
        (
          await database.saldoLocal.findMany({ where: { produtoId: p.id } })
        ).map((s) => s.quantidade),
      ).toEqual([3]);
    } finally {
      await pool.query(
        'DROP TRIGGER test_local_rollback ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_local_rollback()');
    }
    expect(
      (await post(admin.headers, `${base}/movimentos`, comando)).statusCode,
    ).toBe(201);
  });

  it('locais: produtos por unidades não aceitam comandos apenas por quantidade nem modo implícito', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    const produtos = `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/produtos`;
    const campos = {
      categoriaId: dados.categoria.id,
      nome: 'Aparelho',
      precoVenda: '100.00',
    };
    expect((await post(admin.headers, produtos, campos)).statusCode).toBe(400);
    const novo = await post(admin.headers, produtos, {
      ...campos,
      controleEstoque: 'UNIDADES',
    });
    expect(novo.statusCode).toBe(201);
    const estoque = url(dados.empresa.id, dados.filiais[0].id);
    expect(
      (
        await post(
          admin.headers,
          `${estoque}/movimentos`,
          entrada(novo.json().id),
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(admin.headers, `${base}/movimentos`, {
          produtoId: novo.json().id,
          origemLocalId: inicial.id,
          destinoLocalId: balcao.id,
          quantidade: 1,
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${produtos}/${p.id}`,
          headers: admin.headers,
          payload: { controleEstoque: 'UNIDADES' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('locais: migra saldos existentes sem entrada fictícia e classifica produtos legados', async () => {
    const { dados, admin, p } = await prepararLocais();
    await post(
      admin.headers,
      `${url(dados.empresa.id, dados.filiais[0].id)}/movimentos`,
      entrada(p.id, { quantidade: 7 }),
    );
    const aparelho = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome: 'Legado individualizado',
        precoVenda: '100',
        controleEstoque: 'UNIDADES',
      },
    });
    await database.unidadeFisica.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        produtoId: aparelho.id,
      },
    });
    const client = await pool.connect();
    try {
      const db = await client.query<{ name: string }>(
        'SELECT current_database() AS name',
      );
      if (!/^korus_test_[a-f0-9]+$/.test(db.rows[0].name))
        throw new Error(
          'Prova de upgrade exige banco descartável do runner isolado.',
        );
      await client.query('BEGIN');
      // Reconstitui a versão anterior somente dentro da transação descartável.
      // ROLLBACK restaura o schema e todos os dados, inclusive em falha de teste.
      await client.query(`
        DROP FUNCTION public.korus_criar_local_padrao() CASCADE;
        DROP FUNCTION public.korus_reservar_chave_estoque() CASCADE;
        DROP FUNCTION public.korus_proteger_local() CASCADE;
        DROP FUNCTION public.korus_proteger_controle_produto() CASCADE;
        DROP FUNCTION public.korus_validar_saldo_local() CASCADE;
        DROP TABLE public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.chaves_estoque CASCADE;
        ALTER TABLE public.produtos DROP COLUMN controle_estoque;
        ALTER TABLE public.movimentos_estoque DROP COLUMN local_id;
      `);
      const migration = readFileSync(
        new URL(
          '../prisma/migrations/20261024020000_locais_estoque/migration.sql',
          import.meta.url,
        ),
        'utf8',
      )
        .replace(/^BEGIN;\s*/, '')
        .replace(/COMMIT;\s*$/, '');
      await client.query(migration);
      const saldos = await client.query(
        'SELECT quantidade FROM public.saldos_locais WHERE produto_id = $1',
        [p.id],
      );
      expect(saldos.rows).toEqual([{ quantidade: 7 }]);
      expect(
        (
          await client.query(
            'SELECT count(*)::int AS total FROM public.movimentos_estoque',
          )
        ).rows[0].total,
      ).toBe(1);
      expect(
        (await client.query('SELECT local_id FROM public.movimentos_estoque'))
          .rows[0].local_id,
      ).toBeNull();
      expect(
        (
          await client.query(
            'SELECT controle_estoque FROM public.produtos WHERE id = $1',
            [p.id],
          )
        ).rows[0].controle_estoque,
      ).toBe('QUANTIDADE');
      expect(
        (
          await client.query(
            'SELECT controle_estoque FROM public.produtos WHERE id = $1',
            [aparelho.id],
          )
        ).rows[0].controle_estoque,
      ).toBe('UNIDADES');
      expect(
        (
          await client.query(
            "SELECT count(*)::int AS total FROM public.eventos_auditoria WHERE ator_identificador_tecnico = 'korus.migration.62' AND acao = 'ALOCAR_ESTOQUE_INICIAL'",
          )
        ).rows[0].total,
      ).toBe(3);
      expect(
        (
          await client.query(
            'SELECT count(*)::int AS total FROM public.unidades_fisicas',
          )
        ).rows[0].total,
      ).toBe(1);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('locais: exige escolha explícita e rejeita locais de outra filial ou empresa', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    const outro = await tenant();
    for (const filial of [dados.filiais[1], outro.filiais[0]]) {
      const local = await database.localEstoque.findFirstOrThrow({
        where: { filialId: filial.id, protegido: true },
      });
      expect(
        (
          await post(admin.headers, `${base}/movimentos`, {
            produtoId: p.id,
            origemLocalId: inicial.id,
            destinoLocalId: local.id,
            quantidade: 1,
            chaveIdempotencia: randomUUID(),
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `${base}/${local.id}`,
            headers: admin.headers,
            payload: { ativo: false },
          })
        ).statusCode,
      ).toBe(404);
    }
    // Não usar o helper que seleciona explicitamente o local da fixture.
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${url(dados.empresa.id, dados.filiais[0].id)}/movimentos`,
          headers: admin.headers,
          payload: entrada(p.id),
        })
      ).statusCode,
    ).toBe(400);
    expect(await database.movimentoLocal.count()).toBe(0);
    expect(await database.saldoLocal.count()).toBe(0);
    expect(
      (await get(admin.headers, `${base}/saldos?localId=${balcao.id}`)).json()
        .total,
    ).toBe(0);
  });

  it('locais: RLS real isola consultas sem filtro e impede gestão pelo operacional', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    await tenant();
    await post(
      admin.headers,
      `${url(dados.empresa.id, dados.filiais[0].id)}/movimentos`,
      entrada(p.id, { quantidade: 2 }),
    );
    await post(admin.headers, `${base}/movimentos`, {
      produtoId: p.id,
      origemLocalId: inicial.id,
      destinoLocalId: balcao.id,
      quantidade: 1,
      chaveIdempotencia: randomUUID(),
    });
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    await contexto(operacional.user, dados.filiais[0].id, async (client) => {
      for (const tabela of [
        'locais_estoque',
        'saldos_locais',
        'movimentos_locais',
      ]) {
        const rows = await client.query(
          `SELECT DISTINCT empresa_id, filial_id FROM public.${tabela}`,
        );
        expect(rows.rows).toEqual([
          { empresa_id: dados.empresa.id, filial_id: dados.filiais[0].id },
        ]);
      }
      expect(
        (
          await client.query(
            'UPDATE public.locais_estoque SET ativo = false WHERE id = $1',
            [balcao.id],
          )
        ).rowCount,
      ).toBe(0);
      expect(
        (
          await client.query(
            'SELECT id FROM public.locais_estoque WHERE id = $1',
            [balcao.id],
          )
        ).rows,
      ).toHaveLength(1);
    });
    await expect(
      contexto(operacional.user, dados.filiais[0].id, (client) =>
        client.query(
          'INSERT INTO public.locais_estoque (empresa_id, filial_id, codigo, descricao) VALUES ($1, $2, $3, $4)',
          [dados.empresa.id, dados.filiais[0].id, 'VEDADO', 'Vedado'],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      runtime.query('DELETE FROM public.movimentos_locais'),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      runtime.query('DELETE FROM public.locais_estoque'),
    ).rejects.toThrow(/permission denied/i);
  });

  it('locais: entrada e inativação simultâneas em local vazio não deixam estoque inativo', async () => {
    const { dados, admin, p, base, balcao } = await prepararLocais();
    const [entradaResponse, inativacao] = await Promise.all([
      post(
        admin.headers,
        `${url(dados.empresa.id, dados.filiais[0].id)}/movimentos`,
        entrada(p.id, { localId: balcao.id }),
      ),
      app.inject({
        method: 'PATCH',
        url: `${base}/${balcao.id}`,
        headers: admin.headers,
        payload: { ativo: false },
      }),
    ]);
    expect([
      [201, 409],
      [409, 200],
    ]).toContainEqual([entradaResponse.statusCode, inativacao.statusCode]);
    const local = await database.localEstoque.findUniqueOrThrow({
      where: { id: balcao.id },
    });
    const saldos = await database.saldoLocal.findMany({
      where: { localId: balcao.id },
    });
    expect({
      ativo: local.ativo,
      quantidade: saldos.reduce((total, saldo) => total + saldo.quantidade, 0),
    }).toEqual(
      entradaResponse.statusCode === 201
        ? { ativo: true, quantidade: 1 }
        : { ativo: false, quantidade: 0 },
    );
  });

  it('locais: movimentos opostos e repetição simultânea preservam saldos e histórico', async () => {
    const { dados, admin, p, base, inicial, balcao } = await prepararLocais();
    const estoque = `${url(dados.empresa.id, dados.filiais[0].id)}/movimentos`;
    await post(admin.headers, estoque, entrada(p.id, { quantidade: 5 }));
    await post(
      admin.headers,
      estoque,
      entrada(p.id, { quantidade: 5, localId: balcao.id }),
    );
    const ida = {
      produtoId: p.id,
      origemLocalId: inicial.id,
      destinoLocalId: balcao.id,
      quantidade: 2,
      chaveIdempotencia: randomUUID(),
    };
    const volta = {
      ...ida,
      origemLocalId: balcao.id,
      destinoLocalId: inicial.id,
      chaveIdempotencia: randomUUID(),
    };
    const responses = await Promise.all(
      [ida, volta].map((payload) =>
        post(admin.headers, `${base}/movimentos`, payload),
      ),
    );
    expect(responses.map((response) => response.statusCode)).toEqual([
      201, 201,
    ]);
    const antes = await database.saldoLocal.findMany({
      where: { produtoId: p.id },
    });
    expect(antes.map((saldo) => saldo.quantidade)).toEqual([5, 5]);
    const repetido = { ...ida, chaveIdempotencia: randomUUID() };
    const retries = await Promise.all(
      [1, 2].map(() => post(admin.headers, `${base}/movimentos`, repetido)),
    );
    expect(retries.map((response) => response.statusCode)).toEqual([201, 201]);
    expect(
      retries
        .map((response) => response.json().repetido)
        .sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    expect(retries[0].json().movimento.id).toBe(retries[1].json().movimento.id);
    const depois = await database.saldoLocal.findMany({
      where: { produtoId: p.id },
    });
    expect(
      depois.find((saldo) => saldo.localId === inicial.id)?.quantidade,
    ).toBe(3);
    expect(
      depois.find((saldo) => saldo.localId === balcao.id)?.quantidade,
    ).toBe(7);
    expect(await database.movimentoLocal.count()).toBe(3);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'MOVIMENTAR_ENTRE_LOCAIS' },
      }),
    ).toBe(3);
  });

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

    const detalhe = await get(admin.headers, `${base}/saldos/${p.id}`);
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
      (
        await post(
          admin.headers,
          `${base}/movimentos`,
          entrada(p.id, {
            quantidade: 5,
          }),
        )
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(
          admin.headers,
          `${base}/movimentos`,
          entrada(p.id, {
            quantidade: 2,
            classificacao: 'PROPRIO_TERCEIRO',
          }),
        )
      ).statusCode,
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
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id)))
        .statusCode,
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
      (
        await database.saldoEstoque.findFirst({
          where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
        })
      )?.quantidadeDisponivel,
    ).toBe(1);
    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);

    expect(
      (
        await post(
          admin.headers,
          `${base}/movimentos`,
          ajuste(p.id, 'REDUCAO', 1),
        )
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(admin.headers, `${base}/movimentos`, {
          tipo: 'SAIDA',
          produtoId: p.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          destino: 'Descarte',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(2);
  });

  it('registra ajustes de aumento e redução com justificativa', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);
    expect(
      (
        await post(
          admin.headers,
          `${base}/movimentos`,
          entrada(p.id, {
            quantidade: 2,
          }),
        )
      ).statusCode,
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
      (
        await post(admin.headers, `${base}/movimentos`, {
          tipo: 'AJUSTE',
          sentido: 'REDUCAO',
          produtoId: p.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(400);
    expect(await database.movimentoEstoque.count()).toBe(3);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(3);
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

    const outroAtor = await post(
      outroAdmin.headers,
      `${base}/movimentos`,
      payload,
    );
    expect(outroAtor.statusCode).toBe(409);

    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
    expect(
      (
        await database.saldoEstoque.findFirst({
          where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
        })
      )?.quantidadeDisponivel,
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
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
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
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id)))
        .statusCode,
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
    expect(saques.map((item) => item.statusCode).sort((a, b) => a - b)).toEqual(
      [201, 409],
    );
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(2);
    expect(
      (
        await database.saldoEstoque.findFirst({
          where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
        })
      )?.quantidadeDisponivel,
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
      bodies.map((item) => item.repetido).sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    expect(await database.movimentoEstoque.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
    expect(
      (
        await database.saldoEstoque.findFirst({
          where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
        })
      )?.quantidadeDisponivel,
    ).toBe(7);
  });

  it('serializa duas primeiras entradas simultâneas no mesmo saldo', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await produto(a);
    const base = url(a.empresa.id, a.filiais[0].id);

    const responses = await Promise.all([
      post(
        admin.headers,
        `${base}/movimentos`,
        entrada(p.id, { quantidade: 2 }),
      ),
      post(
        admin.headers,
        `${base}/movimentos`,
        entrada(p.id, { quantidade: 3 }),
      ),
    ]);

    expect(responses.map((item) => item.statusCode)).toEqual([201, 201]);
    expect(await database.movimentoEstoque.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(2);
    expect(
      (
        await database.saldoEstoque.findFirst({
          where: { produtoId: p.id, classificacao: 'PROPRIO_LOJA' },
        })
      )?.quantidadeDisponivel,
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
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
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
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(1);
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
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(0);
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
      (await post(admin.headers, `${base}/movimentos`, entrada(p.id)))
        .statusCode,
    ).toBe(201);

    expect(
      (await runtime.query('SELECT produto_id FROM public.saldos_estoque'))
        .rows,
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
        (await client.query('SELECT produto_id FROM public.saldos_estoque'))
          .rows,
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
      (
        await post(
          operacionalCentro.headers,
          `${centro}/movimentos`,
          entrada(p.id),
        )
      ).statusCode,
    ).toBe(201);
    expect(
      (await post(admin.headers, `${centro}/movimentos`, entrada(p.id)))
        .statusCode,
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
    expect((await get(admin.headers, `${centro}/saldos`)).json()).toMatchObject(
      { total: 0, itens: [] },
    );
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
      (await post(admin.headers, `${base}/movimentos`, entrada(p1.id)))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await post(
          admin.headers,
          `${base}/movimentos`,
          entrada(p2.id, {
            classificacao: 'PROPRIO_TERCEIRO',
          }),
        )
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(admin.headers, `${base}/movimentos`, {
          tipo: 'SAIDA',
          produtoId: p1.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          destino: 'Descarte',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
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
      (
        await get(admin.headers, `${base}/movimentos?produtoId=${p1.id}`)
      ).json(),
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
    ).toMatchObject({
      total: 1,
      itens: [{ classificacao: 'PROPRIO_TERCEIRO' }],
    });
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
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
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

    const inserirMovimento = (
      overrides: {
        quantidade?: number;
        tipo?: string;
        sentido?: string;
        justificativa?: string | null;
        disponivelPosterior?: number;
        chave?: string;
      } = {},
    ) => {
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
    await expect(inserirMovimento({ disponivelPosterior: 2 })).rejects.toThrow(
      /check constraint/i,
    );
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
    await expect(inserirMovimento({ chave })).rejects.toThrow(/duplicate key/i);
  });
});
