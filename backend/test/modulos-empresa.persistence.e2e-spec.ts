import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { CriarEmpresaService } from '../src/empresas/application/criar-empresa.service.js';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import {
  cadastroEmpresaParaTeste,
  cadastroPersistidoParaTeste,
} from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';
const senha = 'senha-local-para-teste';
const defaults = {
  CATALOGO: true,
  ESTOQUE: true,
  CLIENTES: true,
  VENDAS_CAIXA: true,
  ORDENS_SERVICO: false,
  ORCAMENTOS: false,
  ENCOMENDAS: false,
  ENTREGAS: false,
  FISCAL: false,
  WHITE_LABEL: false,
};
const primeiraFilial = (cnpj: string) => ({
  cnpj,
  nome: 'Matriz',
  endereco: 'Endereço sintético',
  contato: 'Contato sintético',
});

describe('fundação modular via Fastify e PostgreSQL restrito', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let runtime: Pool;
  let db: PrismaClient;
  let senhaHash: string;

  beforeAll(async () => {
    const { TEST_DATABASE_URL, TEST_MIGRATION_DATABASE_URL } = process.env;
    if (!TEST_DATABASE_URL || !TEST_MIGRATION_DATABASE_URL) {
      throw new Error('Conexões descartáveis de teste obrigatórias.');
    }
    pool = new Pool({ connectionString: TEST_MIGRATION_DATABASE_URL });
    runtime = new Pool({ connectionString: TEST_DATABASE_URL });
    db = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha(senha);
    const auth = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(auth)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureAuthHttp(app, auth);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  function criarEmpresa(status: 'ATIVA' | 'BLOQUEADA' = 'ATIVA') {
    const cadastro = cadastroPersistidoParaTeste();
    return db.empresa.create({
      data: {
        ...cadastro,
        status,
        filiais: { create: primeiraFilial(cadastro.cnpj) },
      },
      include: { filiais: true },
    });
  }

  async function sessao(
    perfil: UsuarioPerfil,
    empresaId: string | null = null,
    filialId: string | null = null,
  ) {
    const usuario = await db.usuario.create({
      data: {
        nome: 'Ator sintético',
        email: randomUUID() + '@modulos.test',
        perfil,
        estado: 'ATIVA',
        habilitada: true,
        empresaId,
        filialId,
        credencial: { create: { senhaHash } },
      },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: usuario.email, senha },
    });
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((item) => item.name === 'korus_session');
    if (!cookie) throw new Error('Sessão de teste esperada.');
    return {
      headers: { origin, cookie: 'korus_session=' + cookie.value },
      usuario,
    };
  }

  function get(empresaId: string, headers?: Record<string, string>) {
    return app.inject({
      method: 'GET',
      url: '/super-admin/empresas/' + empresaId + '/modulos',
      headers,
    });
  }

  function patch(
    empresaId: string,
    headers: Record<string, string>,
    versaoEsperada: string,
    alteracoes: Array<{ codigo: string; habilitado: boolean }>,
    justificativa = 'Revisão modular',
  ) {
    return app.inject({
      method: 'PATCH',
      url: '/super-admin/empresas/' + empresaId + '/modulos',
      headers,
      payload: { versaoEsperada, alteracoes, justificativa },
    });
  }

  async function configuracao(empresaId: string) {
    const { versao, modulos } =
      await db.empresaConfiguracaoModular.findUniqueOrThrow({
        where: { empresaId },
        include: { modulos: true },
      });
    return {
      versao,
      modulos: Object.fromEntries(
        modulos.map((modulo) => [modulo.codigo, modulo.habilitado]),
      ),
    };
  }

  function eventos(empresaId: string) {
    return db.eventoAuditoria.findMany({
      where: { empresaId, acao: 'ALTERAR_MODULOS_EMPRESA' },
    });
  }

  function criarViaHttp(
    headers: Record<string, string>,
    cnpj: string,
    segmento?: string,
  ) {
    return app.inject({
      method: 'POST',
      url: '/super-admin/empresas',
      headers,
      payload: {
        ...cadastroEmpresaParaTeste(cnpj),
        primeiraFilial: primeiraFilial(cnpj),
        administrador: {
          nome: 'Admin de teste',
          email: randomUUID() + '@empresa.test',
        },
        ...(segmento === undefined ? {} : { segmento }),
      },
    });
  }

  it('inicializa o catálogo e cria empresa, segmento e primeira filial no fluxo administrativo', async () => {
    const { headers } = await sessao('SUPER_ADMIN');
    const criada = await criarViaHttp(headers, 'M0DUL4R2000102', '  Móveis  ');
    expect(criada.statusCode).toBe(201);
    expect(criada.json().segmento).toBe('Móveis');
    const empresaId: string = criada.json().id;
    expect(await db.filial.count({ where: { empresaId } })).toBe(1);
    expect(await configuracao(empresaId)).toEqual({
      versao: 1n,
      modulos: defaults,
    });

    const response = await get(empresaId, headers);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toMatchObject({
      empresaId,
      versao: '1',
      modulos: expect.arrayContaining([
        expect.objectContaining({
          codigo: 'ORDENS_SERVICO',
          disponivel: true,
          habilitado: false,
        }),
        expect.objectContaining({
          codigo: 'CLIENTES',
          impedimentosDesativacao: [],
        }),
        expect.objectContaining({
          codigo: 'ESTOQUE',
          impedimentosDesativacao: [
            { tipo: 'DEPENDENTE_HABILITADO', codigo: 'VENDAS_CAIXA' },
          ],
        }),
        expect.objectContaining({
          codigo: 'FISCAL',
          disponivel: false,
          impedimentosAtivacao: [{ tipo: 'INDISPONIVEL' }],
        }),
      ]),
    });
    expect(response.json().modulos).toHaveLength(10);

    const editada = await app.inject({
      method: 'PATCH',
      url: '/super-admin/empresas/' + empresaId,
      headers,
      payload: { segmento: null },
    });
    expect(editada.statusCode).toBe(200);
    expect(editada.json().segmento).toBeNull();
    const longa = await app.inject({
      method: 'PATCH',
      url: '/super-admin/empresas/' + empresaId,
      headers,
      payload: { segmento: 'a'.repeat(81) },
    });
    expect(longa.statusCode).toBe(400);
    expect(await configuracao(empresaId)).toEqual({
      versao: 1n,
      modulos: defaults,
    });
    expect(await eventos(empresaId)).toHaveLength(0);
  });

  it('libera White-label no catálogo e permite habilitação auditada por empresa', async () => {
    const empresa = await criarEmpresa();
    const outra = await criarEmpresa();
    const { headers, usuario } = await sessao('SUPER_ADMIN');
    const consultar = (empresaId: string, habilitado: boolean) =>
      get(empresaId, headers).then((resposta) => {
        expect(resposta.statusCode).toBe(200);
        expect(resposta.json().modulos).toEqual(expect.arrayContaining([
          expect.objectContaining({ codigo: 'WHITE_LABEL', disponivel: true, habilitado }),
        ]));
      });

    await consultar(empresa.id, false);
    const alterada = await patch(empresa.id, headers, '1', [
      { codigo: 'WHITE_LABEL', habilitado: true },
    ]);
    expect(alterada.statusCode, alterada.body).toBe(200);
    await consultar(empresa.id, true);
    await consultar(outra.id, false);
    expect(await eventos(empresa.id)).toMatchObject([{
      atorUsuarioId: usuario.id,
      antes: { modulos: { WHITE_LABEL: false } },
      depois: { modulos: { WHITE_LABEL: true } },
    }]);
  });

  it('aplica a mesma inicialização pelo caminho interno', async () => {
    const cnpj = 'M0DUL4R3000149';
    const criada = await app.get(CriarEmpresaService).execute({
      ...cadastroEmpresaParaTeste(cnpj),
      primeiraFilial: primeiraFilial(cnpj),
    });
    expect(criada.primeiraFilial.empresaId).toBe(criada.empresa.id);
    expect(await configuracao(criada.empresa.id)).toEqual({
      versao: 1n,
      modulos: defaults,
    });
  });

  it('protege GET e PATCH por sessão, perfil e Origin', async () => {
    const empresa = await criarEmpresa();
    const { headers } = await sessao('SUPER_ADMIN');
    const admin = await sessao('ADMINISTRADOR', empresa.id);
    const operador = await sessao(
      'OPERACIONAL',
      empresa.id,
      empresa.filiais[0].id,
    );
    const change = [{ codigo: 'CLIENTES', habilitado: false }];
    const anon = await get(empresa.id);
    expect(anon.statusCode).toBe(401);
    expect(anon.json()).toMatchObject({ code: 'AUTHENTICATION' });
    for (const tenant of [admin, operador]) {
      for (const negado of [
        await get(empresa.id, tenant.headers),
        await patch(empresa.id, tenant.headers, '1', change),
      ]) {
        expect(negado.statusCode).toBe(403);
        expect(negado.json()).toMatchObject({ code: 'AUTHORIZATION' });
      }
    }
    expect((await get(randomUUID(), headers)).statusCode).toBe(404);
    expect(
      (
        await patch(
          empresa.id,
          { ...headers, origin: 'http://localhost:3001' },
          '1',
          change,
        )
      ).statusCode,
    ).toBe(403);
    expect(await configuracao(empresa.id)).toEqual({
      versao: 1n,
      modulos: defaults,
    });
  });

  it('valida o estado integral, aceita lote explícito e respeita empresa bloqueada', async () => {
    const empresa = await criarEmpresa('BLOQUEADA');
    const outra = await criarEmpresa();
    const { headers, usuario } = await sessao('SUPER_ADMIN');
    await db.filial.create({
      data: {
        ...primeiraFilial(empresa.cnpj.slice(0, 8) + '000200'),
        empresaId: empresa.id,
      },
    });
    expect(await db.filial.count({ where: { empresaId: empresa.id } })).toBe(2);
    for (const change of [
      [{ codigo: 'ORCAMENTOS', habilitado: true }],
      [{ codigo: 'CATALOGO', habilitado: false }],
    ]) {
      const conflito = await patch(empresa.id, headers, '1', change);
      expect(conflito.statusCode).toBe(409);
      expect(conflito.json()).toMatchObject({
        code: 'CONFLICT',
        requestId: expect.any(String),
      });
    }
    const desconhecido = await patch(empresa.id, headers, '1', [
      { codigo: 'FUNDACAO', habilitado: false },
    ]);
    expect(desconhecido.statusCode).toBe(400);
    expect(desconhecido.json()).toMatchObject({ code: 'VALIDATION' });

    const changes = [
      { codigo: 'CATALOGO', habilitado: false },
      { codigo: 'ESTOQUE', habilitado: false },
      { codigo: 'VENDAS_CAIXA', habilitado: false },
    ];
    const editada = await patch(
      empresa.id,
      headers,
      '1',
      changes,
      ' Revisão token=segredo 11.222.333/0001-81; Authorization: Bearer credencial.sintetica-01 ',
    );
    expect(editada.statusCode).toBe(200);
    expect(editada.json()).toMatchObject({ versao: '2' });
    expect(await configuracao(empresa.id)).toMatchObject({
      versao: 2n,
      modulos: {
        CATALOGO: false,
        ESTOQUE: false,
        VENDAS_CAIXA: false,
        CLIENTES: true,
      },
    });
    const [evento] = await eventos(empresa.id);
    expect(evento).toMatchObject({
      atorUsuarioId: usuario.id,
      entidadeId: empresa.id,
      filialId: null,
      escopo: 'ADMINISTRATIVO',
      antes: {
        versao: '1',
        modulos: { CATALOGO: true, ESTOQUE: true, VENDAS_CAIXA: true },
      },
      depois: {
        versao: '2',
        modulos: { CATALOGO: false, ESTOQUE: false, VENDAS_CAIXA: false },
        justificativa: 'Revisão [SEGREDO OMITIDO] [CNPJ OMITIDO]; [SEGREDO OMITIDO]',
      },
    });
    expect((await patch(empresa.id, headers, '1', changes)).statusCode).toBe(
      409,
    );
    expect((await patch(empresa.id, headers, '2', changes)).json().versao).toBe(
      '2',
    );
    expect(await eventos(empresa.id)).toHaveLength(1);
    expect(await configuracao(outra.id)).toEqual({
      versao: 1n,
      modulos: defaults,
    });
    expect(
      (await db.empresa.findUniqueOrThrow({ where: { id: empresa.id } }))
        .status,
    ).toBe('BLOQUEADA');
  });

  it('audita habilitação e desabilitação confirmadas sem justificativa', async () => {
    const empresa = await criarEmpresa();
    const { headers, usuario } = await sessao('SUPER_ADMIN');
    for (const [versao, habilitado] of [['1', false], ['2', true]] as const) {
      const resposta = await app.inject({
        method: 'PATCH',
        url: `/super-admin/empresas/${empresa.id}/modulos`,
        headers,
        payload: { versaoEsperada: versao, alteracoes: [{ codigo: 'CLIENTES', habilitado }] },
      });
      expect(resposta.statusCode, resposta.body).toBe(200);
      expect(resposta.json().versao).toBe(String(Number(versao) + 1));
    }
    const auditados = await eventos(empresa.id);
    expect(auditados).toHaveLength(2);
    for (const evento of auditados) {
      expect(evento.atorUsuarioId).toBe(usuario.id);
      expect(evento.depois).not.toHaveProperty('justificativa');
    }
    expect(auditados).toEqual(expect.arrayContaining([
      expect.objectContaining({
        antes: { versao: '1', modulos: { CLIENTES: true } },
        depois: { versao: '2', modulos: { CLIENTES: false } },
      }),
      expect.objectContaining({
        antes: { versao: '2', modulos: { CLIENTES: false } },
        depois: { versao: '3', modulos: { CLIENTES: true } },
      }),
    ]));
  });

  it('permite somente um PATCH concorrente e preserva sessões comerciais existentes', async () => {
    const empresa = await criarEmpresa();
    const a = await sessao('SUPER_ADMIN');
    const b = await sessao('SUPER_ADMIN');
    const tenant = await sessao('ADMINISTRADOR', empresa.id);
    const resultados = await Promise.all([
      patch(empresa.id, a.headers, '1', [
        { codigo: 'CLIENTES', habilitado: false },
      ]),
      patch(empresa.id, b.headers, '1', [
        { codigo: 'ORDENS_SERVICO', habilitado: true },
      ]),
    ]);
    expect(
      resultados.map((result) => result.statusCode).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    const estado = await configuracao(empresa.id);
    expect(estado.versao).toBe(2n);
    expect(estado.modulos.CLIENTES).toBe(estado.modulos.ORDENS_SERVICO);
    expect(await eventos(empresa.id)).toHaveLength(1);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/auth/session',
          headers: tenant.headers,
        })
      ).statusCode,
    ).toBe(200);
  });

  it('reverte criação e alteração se qualquer etapa transacional falhar', async () => {
    const { headers } = await sessao('SUPER_ADMIN');
    const empresa = await criarEmpresa();
    const cnpj = 'M0DUL4R4000193';
    await pool.query(`CREATE FUNCTION public.teste_modulos_falhar() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Falha sintética'; END $$;
      CREATE TRIGGER teste_modulos_insert_falhar BEFORE INSERT ON public.empresas_modulos
      FOR EACH ROW EXECUTE FUNCTION public.teste_modulos_falhar();`);
    try {
      expect((await criarViaHttp(headers, cnpj)).statusCode).toBe(500);
      expect(await db.empresa.count({ where: { cnpj } })).toBe(0);
      expect(await db.filial.count({ where: { cnpj } })).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER teste_modulos_insert_falhar ON public.empresas_modulos',
      );
    }
    await pool.query(`CREATE TRIGGER teste_modulos_filial_falhar BEFORE INSERT ON public.filiais
      FOR EACH ROW EXECUTE FUNCTION public.teste_modulos_falhar();`);
    try {
      const antes = await db.empresaConfiguracaoModular.count();
      expect((await criarViaHttp(headers, cnpj)).statusCode).toBe(500);
      expect(await db.empresa.count({ where: { cnpj } })).toBe(0);
      expect(await db.empresaConfiguracaoModular.count()).toBe(antes);
    } finally {
      await pool.query(
        'DROP TRIGGER teste_modulos_filial_falhar ON public.filiais',
      );
    }
    await pool.query(`CREATE TRIGGER teste_modulos_audit_falhar BEFORE INSERT ON public.eventos_auditoria
      FOR EACH ROW WHEN (NEW.acao IN ('CRIAR_EMPRESA', 'ALTERAR_MODULOS_EMPRESA'))
      EXECUTE FUNCTION public.teste_modulos_falhar();`);
    try {
      const configs = await db.empresaConfiguracaoModular.count();
      expect((await criarViaHttp(headers, cnpj)).statusCode).toBe(500);
      expect(await db.empresa.count({ where: { cnpj } })).toBe(0);
      expect(await db.filial.count({ where: { cnpj } })).toBe(0);
      expect(await db.empresaConfiguracaoModular.count()).toBe(configs);
      const resposta = await patch(empresa.id, headers, '1', [
        { codigo: 'CLIENTES', habilitado: false },
      ]);
      expect(resposta.statusCode).toBe(500);
      expect(resposta.json()).toMatchObject({ code: 'INTERNAL' });
      expect(await configuracao(empresa.id)).toEqual({
        versao: 1n,
        modulos: defaults,
      });
      expect(await eventos(empresa.id)).toHaveLength(0);
    } finally {
      await pool.query(
        'DROP TRIGGER teste_modulos_audit_falhar ON public.eventos_auditoria; DROP FUNCTION public.teste_modulos_falhar()',
      );
    }
  });

  it('nega acesso SQL direto do runtime, preserva as FKs e falha com configuração incompleta', async () => {
    const empresa = await criarEmpresa();
    const { headers } = await sessao('SUPER_ADMIN');
    const flags = await pool.query(`SELECT relrowsecurity, relforcerowsecurity
      FROM pg_catalog.pg_class WHERE oid IN ('public.empresas_modulos'::regclass,
        'public.empresas_configuracoes_modulares'::regclass)`);
    expect(flags.rows).toEqual(
      Array.from({ length: 2 }, () => ({
        relrowsecurity: true,
        relforcerowsecurity: true,
      })),
    );
    expect(
      (
        await runtime.query(
          'SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user',
        )
      ).rows,
    ).toEqual([{ rolbypassrls: false }]);
    for (const sql of [
      'SELECT * FROM public.modulos_catalogo',
      'SELECT * FROM public.empresas_modulos',
      'SELECT * FROM public.empresas_configuracoes_modulares',
      'UPDATE public.empresas_modulos SET habilitado = true',
      'SELECT public.korus_backfill_modulos()',
    ]) {
      await expect(runtime.query(sql)).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      runtime.query('SELECT public.korus_admin_consultar_modulos($1)', [
        empresa.id,
      ]),
    ).rejects.toMatchObject({ code: 'K0403' });
    await expect(
      pool.query(
        "DELETE FROM public.modulos_catalogo WHERE codigo = 'CATALOGO'",
      ),
    ).rejects.toMatchObject({
      code: '23001',
      constraint: 'empresas_modulos_codigo_fkey',
    });
    await pool.query(
      "DELETE FROM public.empresas_modulos WHERE empresa_id=$1 AND codigo='CATALOGO'",
      [empresa.id],
    );
    expect((await get(empresa.id, headers)).statusCode).toBe(500);
    expect(
      (
        await patch(empresa.id, headers, '1', [
          { codigo: 'CATALOGO', habilitado: true },
        ])
      ).statusCode,
    ).toBe(500);
    expect(await eventos(empresa.id)).toHaveLength(0);
  });
});
