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

const origin = 'http://localhost:3000';
describe('categorias e contexto de filial HTTP/PostgreSQL', () => {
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
      return { empresa, filiais };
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
  function base(empresaId: string, filialId: string) {
    return `/empresas/${empresaId}/filiais/${filialId}`;
  }
  async function contexto<T>(
    user: { id: string; perfil: UsuarioPerfil; empresaId: string | null },
    filialId: string | null,
    operation: (client: PoolClient) => Promise<T>,
    access = 'READ_WRITE',
  ) {
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_usuario_id', $1, true), set_config('app.current_perfil', $2, true), set_config('app.current_empresa_id', $3, true), set_config('app.current_filial_id', $4, true), set_config('app.current_access', $5, true)`,
        [user.id, user.perfil, user.empresaId ?? '', filialId ?? '', access],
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
  it('administrador cria categoria compartilhada e troca filial com a mesma sessão', async () => {
    const { empresa, filiais } = await tenant();
    const { headers } = await session('ADMINISTRADOR', empresa.id);
    const created = await app.inject({
      method: 'POST',
      url: `${base(empresa.id, filiais[0].id)}/categorias`,
      headers,
      payload: { nome: ' Acessórios ' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      nome: 'Acessórios',
      empresaId: empresa.id,
    });
    const list = await app.inject({
      method: 'GET',
      url: `${base(empresa.id, filiais[1].id)}/categorias`,
      headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      itens: [{ id: created.json().id, nome: 'Acessórios' }],
      total: 1,
      pagina: 1,
      limite: 20,
    });
  });

  it('lista somente filiais ativas e permite alternar o contexto sem relogin', async () => {
    const { empresa, filiais } = await tenant();
    await tenant();
    const { headers } = await session('ADMINISTRADOR', empresa.id);
    const list = await app.inject({
      method: 'GET',
      url: `/empresas/${empresa.id}/filiais`,
      headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual(
      filiais.slice(0, 2).map(({ id, nome }) => ({ id, nome })),
    );
    for (const filial of filiais.slice(0, 2)) {
      const result = await app.inject({
        method: 'GET',
        url: `${base(empresa.id, filial.id)}/contexto`,
        headers,
      });
      expect(result.statusCode).toBe(200);
      expect(result.json()).toMatchObject({
        scope: 'FILIAL',
        access: 'READ_WRITE',
        empresaId: empresa.id,
        filialId: filial.id,
      });
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${base(empresa.id, filiais[2].id)}/contexto`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
  });

  it('operacional consulta e seleciona categoria somente na filial vinculada, sem criar ou editar', async () => {
    const { empresa, filiais } = await tenant();
    const admin = await session('ADMINISTRADOR', empresa.id);
    const operacional = await session('OPERACIONAL', empresa.id, filiais[0].id);
    const url = `${base(empresa.id, filiais[0].id)}/categorias`;
    const created = await app.inject({
      method: 'POST',
      url,
      headers: admin.headers,
      payload: { nome: 'Capas' },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    const selected = await app.inject({
      method: 'GET',
      url: `${url}/${id}`,
      headers: operacional.headers,
    });
    expect(selected.statusCode).toBe(200);
    expect(selected.json()).toMatchObject({ id, nome: 'Capas' });
    expect(
      (
        await app.inject({ method: 'GET', url, headers: operacional.headers })
      ).json(),
    ).toMatchObject({ total: 1 });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${base(empresa.id, filiais[0].id)}/contexto`,
          headers: operacional.headers,
        })
      ).statusCode,
    ).toBe(200);
    for (const method of ['POST', 'PATCH'] as const) {
      expect(
        (
          await app.inject({
            method,
            url: method === 'POST' ? url : `${url}/${id}`,
            headers: operacional.headers,
            payload: { nome: 'Proibido' },
          })
        ).statusCode,
      ).toBe(403);
    }
    for (const suffix of ['contexto', 'categorias']) {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `${base(empresa.id, filiais[1].id)}/${suffix}`,
            headers: operacional.headers,
          })
        ).statusCode,
      ).toBe(403);
    }
  });

  it('nega outro tenant, filial inativa, Super Admin e ausência de sessão', async () => {
    const a = await tenant(),
      b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const superAdmin = await session('SUPER_ADMIN', null);
    const url = `${base(a.empresa.id, a.filiais[0].id)}/categorias`;
    const other = await database.categoria.create({
      data: { empresaId: b.empresa.id, nome: 'Privado' },
    });
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    const forbiddenUrls = [
      `${base(b.empresa.id, b.filiais[0].id)}/categorias`,
      `${base(a.empresa.id, b.filiais[0].id)}/categorias`,
      `${base(a.empresa.id, a.filiais[2].id)}/categorias`,
      `/empresas/${b.empresa.id}/filiais`,
    ];
    for (const target of forbiddenUrls)
      expect(
        (
          await app.inject({
            method: 'GET',
            url: target,
            headers: admin.headers,
          })
        ).statusCode,
      ).toBe(403);
    for (const target of [
      url,
      `/empresas/${a.empresa.id}/categorias`,
      `/empresas/${a.empresa.id}/filiais`,
      `${base(a.empresa.id, a.filiais[0].id)}/contexto`,
    ])
      expect(
        (
          await app.inject({
            method: 'GET',
            url: target,
            headers: superAdmin.headers,
          })
        ).statusCode,
      ).toBe(403);
    for (const method of ['GET', 'PATCH'] as const) {
      const response = await app.inject({
        method,
        url: `${url}/${other.id}`,
        headers: admin.headers,
        ...(method === 'PATCH' ? { payload: { nome: 'Ataque' } } : {}),
      });
      expect(response.statusCode).toBe(404);
    }
    expect(
      (await app.inject({ method: 'GET', url, headers: admin.headers })).json(),
    ).toMatchObject({ total: 0, itens: [] });
  });

  it('edita com auditoria empresarial, busca literal e paginação após isolamento', async () => {
    const { empresa, filiais } = await tenant();
    const { user, headers } = await session('ADMINISTRADOR', empresa.id);
    const url = `${base(empresa.id, filiais[0].id)}/categorias`;
    const created = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { nome: 'Capas' },
    });
    const id = created.json().id as string;
    expect(created.statusCode).toBe(201);
    const updated = await app.inject({
      method: 'PATCH',
      url: `${url}/${id}`,
      headers,
      payload: { nome: ' Cabos 100% ' },
    });
    expect(updated.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { nome: 'Carregadores' },
    });
    const result = await app.inject({
      method: 'GET',
      url: `${url}?busca=ca&limite=1&pagina=2`,
      headers,
    });
    expect(result.json()).toMatchObject({
      itens: [{ nome: 'Carregadores' }],
      total: 2,
      pagina: 2,
      limite: 1,
    });
    const literal = await app.inject({
      method: 'GET',
      url: `${url}?busca=%25`,
      headers,
    });
    expect(literal.json()).toMatchObject({
      itens: [{ nome: 'Cabos 100%' }],
      total: 1,
    });
    const consolidado = await app.inject({
      method: 'GET',
      url: `/empresas/${empresa.id}/categorias`,
      headers,
    });
    expect(consolidado.statusCode).toBe(200);
    expect(consolidado.json()).toMatchObject({ total: 2 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/empresas/${empresa.id}/categorias`,
          headers,
          payload: { nome: 'Sem filial' },
        })
      ).statusCode,
    ).toBe(404);
    const events = await database.eventoAuditoria.findMany({
      where: { entidadeId: id },
      orderBy: { ocorridoEm: 'asc' },
    });
    expect(events).toMatchObject([
      {
        atorTipo: 'USUARIO',
        atorUsuarioId: user.id,
        acao: 'CRIAR_CATEGORIA',
        escopo: 'OPERACIONAL',
        empresaId: empresa.id,
        filialId: null,
        antes: null,
        depois: { nome: 'Capas' },
      },
      {
        atorUsuarioId: user.id,
        acao: 'EDITAR_CATEGORIA',
        filialId: null,
        antes: { nome: 'Capas' },
        depois: { nome: 'Cabos 100%' },
      },
    ]);
  });

  it('valida campos, IDs e paginação sem persistir alterações ou eventos', async () => {
    const { empresa, filiais } = await tenant();
    const { headers } = await session('ADMINISTRADOR', empresa.id);
    const url = `${base(empresa.id, filiais[0].id)}/categorias`;
    for (const payload of [
      {},
      { nome: '' },
      { nome: ' ' },
      { nome: 123 },
      { nome: 'Capas', empresaId: empresa.id },
      { nome: 'Capas', filialId: filiais[0].id },
    ]) {
      expect(
        (await app.inject({ method: 'POST', url, headers, payload }))
          .statusCode,
      ).toBe(400);
    }
    for (const query of [
      'pagina=0',
      'pagina=1.5',
      'pagina=100001',
      'limite=101',
      'limite=-1',
      'busca=',
      'empresaId=outro',
      'busca=a&busca=b',
    ])
      expect(
        (await app.inject({ method: 'GET', url: `${url}?${query}`, headers }))
          .statusCode,
      ).toBe(400);
    expect(
      (await app.inject({ method: 'GET', url: `${url}/invalido`, headers }))
        .statusCode,
    ).toBe(400);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: { not: 'LOCAL_ESTOQUE' } },
      }),
    ).toBe(0);
    expect(
      (await app.inject({ method: 'GET', url, headers })).json(),
    ).toMatchObject({ total: 0 });
  });

  it('RLS nega acesso sem contexto e mutações operacionais, sem ampliar privilégios', async () => {
    const a = await tenant(),
      b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      a.empresa.id,
      a.filiais[0].id,
    );
    const categoria = await database.categoria.create({
      data: { empresaId: a.empresa.id, nome: 'Capas' },
    });
    await database.categoria.create({
      data: { empresaId: b.empresa.id, nome: 'Privada' },
    });
    expect(
      (await runtime.query('SELECT * FROM public.categorias')).rows,
    ).toEqual([]);
    await expect(
      runtime.query(
        'INSERT INTO public.categorias (id, empresa_id, nome, updated_at) VALUES ($1, $2, $3, now())',
        [randomUUID(), a.empresa.id, 'Sem contexto'],
      ),
    ).rejects.toThrow(/row-level security/);
    await contexto(admin.user, a.filiais[0].id, async (client) => {
      expect(
        (await client.query('SELECT id FROM public.categorias')).rows,
      ).toEqual([{ id: categoria.id }]);
      expect(
        (
          await client.query(
            'UPDATE public.categorias SET nome = $1 WHERE empresa_id = $2',
            ['Ataque', b.empresa.id],
          )
        ).rowCount,
      ).toBe(0);
    });
    await contexto(operacional.user, a.filiais[0].id, async (client) => {
      expect(
        (await client.query('SELECT id FROM public.categorias')).rows,
      ).toEqual([{ id: categoria.id }]);
      expect(
        (
          await client.query('UPDATE public.categorias SET nome = $1', [
            'Ataque',
          ])
        ).rowCount,
      ).toBe(0);
    });
    await expect(
      contexto(operacional.user, a.filiais[0].id, (client) =>
        client.query(
          'INSERT INTO public.categorias (id, empresa_id, nome, updated_at) VALUES ($1, $2, $3, now())',
          [randomUUID(), a.empresa.id, 'Ataque'],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await contexto(admin.user, a.filiais[2].id, async (client) => {
      expect(
        (await client.query('SELECT * FROM public.categorias')).rows,
      ).toEqual([]);
    });
    await contexto(
      admin.user,
      null,
      async (client) => {
        expect(
          (
            await client.query('UPDATE public.categorias SET nome = $1', [
              'Sem filial',
            ])
          ).rowCount,
        ).toBe(0);
      },
      'READ_ONLY',
    );
    expect(
      (await runtime.query('SELECT * FROM public.categorias')).rows,
    ).toEqual([]);
    const privileges = await runtime.query(
      `SELECT rolsuper, rolbypassrls, has_table_privilege(current_user, 'public.categorias', 'DELETE') AS can_delete, has_table_privilege(current_user, 'public.eventos_auditoria', 'SELECT') AS can_read_audit FROM pg_roles WHERE rolname = current_user`,
    );
    expect(privileges.rows).toEqual([
      {
        rolsuper: false,
        rolbypassrls: false,
        can_delete: false,
        can_read_audit: false,
      },
    ]);
  });

  it('reverte criação, edição e eventos quando auditoria falha no commit', async () => {
    const { empresa, filiais } = await tenant();
    const { headers } = await session('ADMINISTRADOR', empresa.id);
    const url = `${base(empresa.id, filiais[0].id)}/categorias`;
    const created = await app.inject({
      method: 'POST',
      url,
      headers,
      payload: { nome: 'Original' },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    await pool.query(
      `CREATE FUNCTION public.test_categoria_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de auditoria de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_categoria_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_categoria_audit_failure()`,
    );
    try {
      const failedCreate = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { nome: 'Reverter' },
      });
      expect(failedCreate.statusCode).toBe(500);
      const failedEdit = await app.inject({
        method: 'PATCH',
        url: `${url}/${id}`,
        headers,
        payload: { nome: 'Reverter edição' },
      });
      expect(failedEdit.statusCode).toBe(500);
      expect(failedEdit.body).not.toContain('falha de auditoria');
      expect(
        (await app.inject({ method: 'GET', url, headers })).json(),
      ).toMatchObject({ itens: [{ id, nome: 'Original' }], total: 1 });
      expect(
        await database.eventoAuditoria.count({
          where: { entidade: { not: 'LOCAL_ESTOQUE' } },
        }),
      ).toBe(1);
    } finally {
      await pool.query(
        'DROP TRIGGER test_categoria_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_categoria_audit_failure()');
    }
  });
});
