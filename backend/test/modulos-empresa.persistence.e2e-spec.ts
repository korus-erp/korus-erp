import { ExpirarVendasService } from '../src/vendas/expirar-vendas.service.js';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { inventario, preencher } from './postman.fixture.js';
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
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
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

  let origemTeste = 0;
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
      remoteAddress: '192.0.2.' + (++origemTeste),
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
      [{ codigo: 'ENCOMENDAS', habilitado: true }],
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

  it('Orçamentos requer apenas Catálogo e conserva a fotografia das sessões', async () => {
    const {
      id,
      filiais: [filial],
    } = await criarEmpresa();
    const url = '/empresas/' + id + '/filiais/' + filial.id + '/orcamentos';
    const admin = await sessao('SUPER_ADMIN');
    const antiga = await sessao('OPERACIONAL', id, filial.id);
    const desligar = ['VENDAS_CAIXA', 'ESTOQUE', 'CLIENTES'].map((codigo) => ({
      codigo,
      habilitado: false,
    }));
    const ativar = { codigo: 'ORCAMENTOS', habilitado: true };
    expect(
      (
        await patch(id, admin.headers, '1', [
          ...desligar,
          ativar,
          { codigo: 'CATALOGO', habilitado: false },
        ])
      ).statusCode,
    ).toBe(409);
    expect(
      (await patch(id, admin.headers, '1', [...desligar, ativar])).statusCode,
    ).toBe(200);
    const nova = await sessao('OPERACIONAL', id, filial.id);
    const listar = (s: typeof nova) =>
      app.inject({ method: 'GET', url, headers: s.headers });
    expect((await listar(antiga)).json().code).toBe('MODULE_DISABLED');
    expect((await listar(admin)).statusCode).toBe(403);
    expect((await listar(nova)).json()).toEqual({
      itens: [],
      total: 0,
      pagina: 1,
      limite: 20,
    });
    expect(
      (await patch(id, admin.headers, '2', [{ ...ativar, habilitado: false }]))
        .statusCode,
    ).toBe(200);
    expect((await listar(nova)).statusCode).toBe(200);
    expect((await listar(await sessao('ADMINISTRADOR', id))).json().code).toBe(
      'MODULE_DISABLED',
    );
  });

  async function cenarioOrcamento() {
    const {
      id: empresaId,
      filiais: [{ id: filialId }],
    } = await criarEmpresa();
    const admin = await sessao('SUPER_ADMIN');
    expect(
      (
        await patch(empresaId, admin.headers, '1', [
          { codigo: 'ORCAMENTOS', habilitado: true },
        ])
      ).statusCode,
    ).toBe(200);
    const vendedor = await sessao('OPERACIONAL', empresaId, filialId);
    const colega = await sessao('OPERACIONAL', empresaId, filialId);
    const url =
      '/empresas/' + empresaId + '/filiais/' + filialId + '/orcamentos';
    const categoria = await db.categoria.create({
      data: { empresaId, nome: 'Teste' },
    });
    const produto = (controleEstoque: string, precoVenda: string) =>
      db.produto.create({
        data: {
          empresaId,
          filialId,
          categoriaId: categoria.id,
          nome: controleEstoque,
          controleEstoque,
          precoVenda,
          precoCusto: '42.12',
        },
      });
    const a = await produto('UNIDADES', '2499.90'),
      b = await produto('QUANTIDADE', '649.95');
    const dados = {
      chaveIdempotencia: randomUUID(),
      itens: [
        { produtoId: a.id, quantidade: 1 },
        { produtoId: b.id, quantidade: 2 },
      ],
      frete: '150.00',
      observacoes: 'texto reservado',
    };
    const criar = (payload: object = dados) =>
      app.inject({ method: 'POST', url, headers: vendedor.headers, payload });
    return { empresaId, filialId, vendedor, colega, url, a, b, dados, criar };
  }
  async function prepararConversao(apenasCadeiras = false, precoCadeira = '200.00') {
    const c = await cenarioOrcamento();
    const { empresaId, filialId, a, b } = c;
    const where = { empresaId, filialId };
    const admin = await sessao('ADMINISTRADOR', empresaId);
    const caixas =
      '/empresas/' + empresaId + '/filiais/' + filialId + '/caixas';
    const abertura = await app.inject({
      method: 'POST',
      url: caixas,
      headers: admin.headers,
      payload: { chaveIdempotencia: randomUUID(), fundoInicial: '0.00' },
    });
    expect(abertura.statusCode, abertura.body).toBe(201);
    const caixa = abertura.json().caixa;
    const local = (codigo: string) =>
      db.localEstoque.create({ data: { ...where, codigo, descricao: codigo } });
    const sala = await local('SALAO');
    const deposito = await local('DEPOSITO');
    await db.produto.update({
      where: { id: b.id },
      data: {
        nome: 'Cadeira',
        ...(apenasCadeiras && { precoVenda: precoCadeira }),
      },
    });
    for (const [produtoId, quantidadeDisponivel] of [
      [a.id, 1],
      [b.id, 6],
    ] as const)
      await db.saldoEstoque.create({
        data: {
          ...where,
          produtoId,
          quantidadeDisponivel,
          classificacao: 'PROPRIO_LOJA',
        },
      });
    await db.saldoLocal.createMany({
      data: [
        { ...where, produtoId: a.id, localId: sala.id, quantidade: 1 },
        {
          ...where,
          produtoId: b.id,
          localId: sala.id,
          quantidade: apenasCadeiras ? 6 : 2,
        },
        ...(apenasCadeiras
          ? []
          : [
              {
                ...where,
                produtoId: b.id,
                localId: deposito.id,
                quantidade: 4,
              },
            ]),
      ],
    });
    const unidade = await db.unidadeFisica.create({
      data: {
        ...where,
        produtoId: a.id,
        localAtualId: sala.id,
        conferida: true,
        classificacaoAtual: 'PROPRIO_LOJA',
      },
    });
    await db.reconciliacaoEstoque.create({
      data: {
        ...where,
        produtoId: a.id,
        atorUsuarioId: admin.usuario.id,
        chaveIdempotencia: randomUUID(),
        hashConteudo: 'a'.repeat(64),
        resultado: {},
      },
    });
    const cliente = await db.cliente.create({
      data: { empresaId, cpf: '52998224725', nome: 'Lia' },
    });
    const emitir = async (frete: string) => {
      const salvo = (
        await c.criar({
          ...c.dados,
          frete,
          clienteId: cliente.id,
          chaveIdempotencia: randomUUID(),
          itens: apenasCadeiras
            ? [{ produtoId: b.id, quantidade: 4 }]
            : [c.dados.itens[0], { produtoId: b.id, quantidade: 6 }],
        })
      ).json();
      const url = c.url + '/' + salvo.id;
      const headers = c.vendedor.headers;
      const { janelaValidade, conferenciaPrecos } = (
        await app.inject({ method: 'GET', url, headers })
      ).json();
      const resposta = await app.inject({
        method: 'POST',
        url: url + '/emitir',
        headers,
        payload: {
          versaoEsperada: 1,
          chaveIdempotencia: randomUUID(),
          validade: janelaValidade.minima,
          itens: conferenciaPrecos.itens.map(
            (i: { produtoId: string; vigente: { referencia: string } }) => ({
              produtoId: i.produtoId,
              referencia: i.vigente.referencia,
            }),
          ),
        },
      });
      expect(resposta.statusCode).toBe(201);
      return salvo.id as string;
    };
    const id = await emitir('0.00');
    const comFrete = await emitir('0.01');
    await db.produto.update({
      where: { id: b.id },
      data: { precoVenda: apenasCadeiras ? '250.00' : '700.00' },
    });
    const versoes = { versaoEsperada: 1, comercialEsperada: 1 };
    const distribuicao = apenasCadeiras
      ? [
          {
            produtoId: b.id,
            localId: sala.id,
            quantidade: 4,
            unidades: undefined,
          },
        ]
      : [
          {
            produtoId: a.id,
            localId: sala.id,
            quantidade: 1,
            unidades: [unidade.id],
          },
          { produtoId: b.id, localId: sala.id, quantidade: 2 },
          { produtoId: b.id, localId: deposito.id, quantidade: 4 },
        ];
    const conferir = (
      payload: object = { ...versoes, caixaId: caixa.id, distribuicao },
      alvo = id,
      headers = c.colega.headers,
    ) =>
      app.inject({
        method: 'POST',
        url: c.url + '/' + alvo + '/conferir',
        headers,
        payload,
      });
    const efeitos = async () => ({
      vendas: await db.venda.count({ where }),
      reservas: await db.reservaVenda.count({ where }),
      movimentos: await db.caixaMovimento.count({ where }),
      saldos: await db.saldoLocal.findMany({
        where,
        orderBy: [{ produtoId: 'asc' }, { localId: 'asc' }],
      }),
      estoque: await db.saldoEstoque.findMany({
        where,
        orderBy: { produtoId: 'asc' },
      }),
      fisica: await db.unidadeFisica.findMany({ where }),
    });
    const payload = {
      ...versoes,
      caixaId: caixa.id,
      distribuicao,
      chaveIdempotencia: randomUUID(),
      confirmado: true,
    };
    const converter = (
      alvo = id,
      dados: object = payload,
      headers = c.colega.headers,
    ) =>
      app.inject({
        method: 'POST',
        url: c.url + '/' + alvo + '/converter',
        headers,
        payload: dados,
      });
    return {
      c,
      where,
      admin,
      caixas,
      caixa,
      sala,
      deposito,
      unidade,
      cliente,
      emitir,
      id,
      comFrete,
      versoes,
      distribuicao,
      conferir,
      efeitos,
      payload,
      converter,
    };
  }
  it('B04 protege cada linha física inclusive contra o administrador e a troca de UUID', async () => {
    const { c, converter, admin } = await prepararConversao();
    const { vendaId } = (await converter()).json();
    const url = c.url.replace('/orcamentos', '/vendas/') + vendaId;
    const headers = c.colega.headers;
    const consultar = async () =>
      (await app.inject({ method: 'GET', url, headers })).json();
    const original = await consultar();
    expect(original.itens).toHaveLength(3);
    for (const item of original.itens) {
      const alvo = url + '/itens/' + item.id;
      const edicao = await app.inject({
        method: 'PATCH',
        url: alvo,
        headers,
        payload: {
          versaoEsperada: original.versao,
          chaveIdempotencia: randomUUID(),
          quantidade: 1,
          ...(item.unidadesIds.length ? { unidadesIds: [randomUUID()] } : {}),
        },
      });
      expect(edicao.statusCode, edicao.body).toBe(409);
      const remocao = await app.inject({
        method: 'DELETE',
        url: alvo,
        headers: {
          ...admin.headers,
          'Idempotency-Key': randomUUID(),
          'X-Versao-Esperada': String(original.versao),
        },
      });
      expect(remocao.statusCode, remocao.body).toBe(409);
      expect(item.origem).toBe('ORCAMENTO');
    }
    expect(await consultar()).toMatchObject({
      versao: original.versao,
      itens: original.itens,
      expiraEm: original.expiraEm,
    });
  });

  it('B04 reserva extras a preço atual sem agrupar as quatro cadeiras da proposta nem renovar o prazo', async () => {
    const { c, converter, sala, admin, unidade, where } =
      await prepararConversao(true);
    const resposta = await converter();
    expect(resposta.statusCode, resposta.body).toBe(201);
    const { vendaId } = resposta.json();
    const url = c.url.replace('/orcamentos', '/vendas/') + vendaId;
    const headers = c.colega.headers;
    const consultar = async () =>
      (await app.inject({ method: 'GET', url, headers })).json();
    const original = await consultar();
    const { expiraEm } = original;
    expect(original).toMatchObject({
      subtotal: '800.00',
      itens: [{ origem: 'ORCAMENTO', quantidade: 4, precoUnitario: '200.00' }],
    });
    const saldo = async (livre: number, reservado: number) => {
      expect(
        await db.saldoEstoque.findFirstOrThrow({
          where: { ...where, produtoId: c.b.id },
        }),
      ).toMatchObject({
        quantidadeDisponivel: livre,
        quantidadeReservada: reservado,
      });
    };
    const dados = {
      versaoEsperada: original.versao,
      chaveIdempotencia: randomUUID(),
      produtoId: c.b.id,
      localId: sala.id,
      quantidade: 2,
    };
    const incluir = (payload: object, autor = headers) =>
      app.inject({
        method: 'POST',
        url: url + '/itens',
        headers: autor,
        payload,
      });
    expect((await incluir(dados, c.vendedor.headers)).statusCode).toBe(403);
    expect((await incluir({ ...dados, quantidade: 3 })).statusCode).toBe(409);
    expect(
      (await incluir({ ...dados, precoUnitario: '200.00' })).statusCode,
    ).toBe(400);
    expect(await consultar()).toMatchObject({
      itens: original.itens,
      versao: original.versao,
      expiraEm,
    });
    await saldo(2, 4);
    const inclusao = await incluir(dados);
    expect(inclusao.statusCode, inclusao.body).toBe(201);
    const { venda, carrinho } = inclusao.json();
    expect((await incluir(dados)).json()).toMatchObject({
      repetida: true,
      carrinho,
    });
    expect(venda.expiraEm).toBe(expiraEm);
    expect(carrinho).toMatchObject({
      subtotal: '1300.00',
      itens: [
        { id: original.itens[0].id, origem: 'ORCAMENTO', quantidade: 4 },
        {
          id: carrinho.itemId,
          origem: 'ADICIONAL',
          quantidade: 2,
          precoUnitario: '250.00',
          reservas: [{ estado: 'ATIVA', quantidade: 2, expiraEm }],
        },
      ],
    });
    const { obter } = inventario();
    const comparar = (nome: string, atual: unknown) => {
      const exemplo = JSON.parse(obter(nome).response[0].body);
      const { subtotal, itens } = exemplo.carrinho ?? exemplo;
      expect(atual).toMatchObject({
        subtotal,
        itens: itens.map(({ origem, quantidade, precoUnitario }: Record<string, unknown>) =>
          ({ origem, quantidade, precoUnitario })),
      });
    };
    comparar('Consultar venda', await consultar());
    comparar('Incluir item da venda', carrinho);
    await saldo(0, 6);
    const alvo = url + '/itens/' + carrinho.itemId;
    const editar = async (quantidade: number, versaoEsperada: number) => {
      const edicao = await app.inject({
        method: 'PATCH',
        url: alvo,
        headers: admin.headers,
        payload: {
          chaveIdempotencia: randomUUID(),
          versaoEsperada,
          quantidade,
        },
      });
      expect(edicao.statusCode, edicao.body).toBe(200);
      expect(edicao.json().venda.expiraEm).toBe(expiraEm);
      if (quantidade === 1) comparar('Alterar item da venda', edicao.json().carrinho);
      return edicao.json().venda.versao;
    };
    const reduzida = await editar(1, venda.versao);
    await saldo(1, 5);
    const ampliada = await editar(2, reduzida);
    await saldo(0, 6);
    const remover = await app.inject({
      method: 'DELETE',
      url: alvo,
      headers: {
        ...headers,
        'Idempotency-Key': randomUUID(),
        'X-Versao-Esperada': String(ampliada),
      },
    });
    expect(remover.statusCode, remover.body).toBe(200);
    comparar('Remover item da venda', remover.json().carrinho);
    expect(await consultar()).toMatchObject({
      itens: original.itens,
      expiraEm,
      subtotal: '800.00',
    });
    await saldo(2, 4);
    const extra = {
      ...dados,
      chaveIdempotencia: randomUUID(),
      versaoEsperada: remover.json().venda.versao,
      produtoId: c.a.id,
      quantidade: 1,
      unidadesIds: [unidade.id],
    };
    const fisica = await incluir(extra);
    expect(fisica.statusCode, fisica.body).toBe(201);
    expect(fisica.json().carrinho.itens[1]).toMatchObject({
      origem: 'ADICIONAL',
      unidadesIds: [unidade.id],
      reservas: [{ expiraEm, unidadeId: unidade.id }],
    });
    expect(
      (
        await incluir({
          ...extra,
          chaveIdempotencia: randomUUID(),
          versaoEsperada: fisica.json().venda.versao,
        })
      ).statusCode,
    ).toBe(409);
    expect((await consultar()).itens[0]).toEqual(original.itens[0]);
  });

  it('B04 bloqueia extras durante aprovação e invalida a decisão após inclusão material', async () => {
    const { c, converter, sala, admin } = await prepararConversao(true);
    const { vendaId } = (await converter()).json();
    const url = c.url.replace('/orcamentos', '/vendas/') + vendaId;
    const headers = c.colega.headers;
    const controle = (versaoEsperada: number) => ({
      versaoEsperada,
      chaveIdempotencia: randomUUID(),
    });
    const ajuste = await app.inject({
      method: 'PUT',
      url: url + '/ajuste-comercial',
      headers,
      payload: {
        ...controle(2),
        tipo: 'DESCONTO',
        modalidade: 'PERCENTUAL',
        valor: '10.00',
      },
    });
    expect(ajuste.statusCode, ajuste.body).toBe(200);
    const pedido = await app.inject({
      method: 'POST',
      url: url + '/aprovacoes',
      headers,
      payload: { ...controle(3), justificativa: 'Condição comercial' },
    });
    expect(pedido.statusCode, pedido.body).toBe(201);
    const incluir = (versao: number) =>
      app.inject({
        method: 'POST',
        url: url + '/itens',
        headers,
        payload: {
          ...controle(versao),
          produtoId: c.b.id,
          localId: sala.id,
          quantidade: 1,
        },
      });
    expect((await incluir(4)).statusCode).toBe(409);
    const decisao = await app.inject({
      method: 'POST',
      url:
        url + '/aprovacoes/' + pedido.json().carrinho.aprovacaoId + '/decisao',
      headers: admin.headers,
      payload: {
        ...controle(4),
        decisao: 'APROVAR',
        justificativa: 'Conferência',
      },
    });
    expect(decisao.statusCode, decisao.body).toBe(200);
    const extra = await incluir(5);
    expect(extra.statusCode, extra.body).toBe(201);
    expect(extra.json().carrinho.comercial).toMatchObject({
      estadoAprovacao: 'INVALIDADA',
      aprovacaoId: null,
      elegivelComercialmente: false,
    });
  });

  async function prepararAjuste(catalogo: string, proprio = false) {
    const { c, admin, converter, id, payload, sala } = await prepararConversao(true, '1125.00');
    const headers = proprio ? admin.headers : c.colega.headers;
    const preco = (precoVenda: string) =>
      db.produto.update({ where: { id: c.b.id }, data: { precoVenda } });
    await preco(catalogo);
    const resposta = await converter(id, payload, headers);
    expect(resposta.statusCode, resposta.body).toBe(201);
    const { vendaId } = resposta.json();
    const vendas = c.url.replace('/orcamentos', '/vendas');
    const url = vendas + '/' + vendaId;
    const consultar = async () => (await app.inject({ method: 'GET', url, headers })).json();
    const politica = async (versaoEsperada = 0) => {
      const r = await app.inject({
        method: 'PUT', url: vendas + '/politica', headers: admin.headers,
        payload: {
          chaveIdempotencia: randomUUID(), versaoEsperada, escopo: 'FILIAL',
          limiteDescontoPercentual: '10.00', limiteAcrescimoPercentual: '10.00',
        },
      });
      expect(r.statusCode, r.body).toBe(200);
    };
    await politica();
    const comando = (caminho: string, versaoEsperada: number, dados: object, autor = headers) =>
      app.inject({
        method: caminho === 'ajuste-comercial' ? 'PUT' : 'POST',
        url: url + '/' + caminho, headers: autor,
        payload: { chaveIdempotencia: randomUUID(), versaoEsperada, ...dados },
      });
    const solicitar = async (versao: number) => {
      const r = await comando('aprovacoes', versao, { justificativa: 'Oferta de balcão' });
      expect(r.statusCode, r.body).toBe(201);
      return r.json().carrinho.aprovacaoId as string;
    };
    const decidir = (pedido: string, versao: number, decisao = 'APROVAR', autor = admin.headers) =>
      comando('aprovacoes/' + pedido + '/decisao', versao, { decisao, justificativa: 'Conferência' }, autor);
    const concluir = (versao: number, valorRecebido: string) =>
      comando('conclusao', versao, { pagamentos: [{ meio: 'DINHEIRO', valorRecebido }] });
    const fila = async (estado: string) => {
      // Exercita o relay do frontend sem abrir porta HTTP pública.
      const caminho = '../../frontend/src/features/empresa/vendas/services/pdv-relay.ts';
      const { relayPdv } = await import(new URL(caminho, import.meta.url).href);
      const enviar = async (destino: URL, opcoes: RequestInit) => {
        const r = await app.inject({
          method: 'GET',
          url: destino.pathname + destino.search,
          headers: Object.fromEntries(new Headers(opcoes.headers)),
        });
        return new Response(r.body, { status: r.statusCode, headers: { 'Content-Type': 'application/json' } });
      };
      const urlFila = origin + '/api/empresa/pdv/aprovacoes?filialId=' + c.filialId + '&estado=' + estado;
      const r: Response = await relayPdv(
        new Request(urlFila, { headers: admin.headers }), origin, ['aprovacoes'], enviar,
      );
      expect(r.status).toBe(200);
      return r.json();
    };
    const adicionar = (versao: number) =>
      comando('itens', versao, { produtoId: c.b.id, localId: sala.id, quantidade: 1 });
    return { c, admin, id, preco, consultar, comando, solicitar, decidir, concluir, fila, headers, politica, vendaId, adicionar };
  }

  it('B05 preserva R$ 4.500 frente a R$ 5.000 e conclui por R$ 4.050 somente após decisão', async () => {
    const f = await prepararAjuste('1250.00');
    const { expiraEm, comercial } = await f.consultar();
    expect(comercial).toMatchObject({ exigeAprovacao: false, elegivelComercialmente: true });
    await f.preco('1125.00');
    const ajuste = await f.comando('ajuste-comercial', 2, {
      tipo: 'DESCONTO', modalidade: 'PERCENTUAL', valor: '10.00',
    });
    expect(ajuste.statusCode, ajuste.body).toBe(200);
    const calculo = {
      subtotal: '4500.00', totalLiquido: '4050.00', valorMonetario: '450.00',
      limite: '10.00', exigeAprovacao: true, divergenciaPrecoOrcamento: true,
    };
    const { obter } = inventario();
    const exemplo = (nome: string) => JSON.parse(obter(nome).response[0].body);
    for (const nome of ['Definir ajuste comercial', 'Solicitar aprovação', 'Decidir aprovação'])
      expect(exemplo(nome).carrinho).toMatchObject(calculo);
    expect(exemplo('Consultar fila de aprovações').itens[0].fotografia).toMatchObject(calculo);
    expect(ajuste.json().carrinho).toMatchObject({ ...calculo, elegivelComercialmente: false });
    expect((await f.concluir(3, '4050.00')).statusCode).toBe(409);
    const pedido = await f.solicitar(3);
    const fila = await f.fila('PENDENTE');
    const documentada = exemplo('Consultar fila de aprovações').itens[0];
    expect(Object.keys(fila.itens[0]).sort()).toEqual(Object.keys(documentada).sort());
    expect(fila).toMatchObject({
      itens: [{ id: pedido, fotografia: calculo, justificativa: 'Oferta de balcão' }],
    });
    expect((await f.decidir(pedido, 4, 'APROVAR', f.headers)).statusCode).toBe(403);
    expect((await f.decidir(pedido, 4)).statusCode).toBe(200);
    expect(await f.consultar()).toMatchObject({
      expiraEm, itens: [{ precoUnitario: '1125.00' }],
      comercial: { ...calculo, estadoAprovacao: 'APROVADA', elegivelComercialmente: true },
    });
    const fim = await f.concluir(5, '4050.00');
    expect(fim.statusCode, fim.body).toBe(200);
    expect(fim.json().carrinho.comercial).toMatchObject({ ...calculo, aprovacaoId: pedido });
  });

  it('B05 bloqueia inclusão na espera e invalida a aprovação excepcional após mudança de itens', async () => {
    const f = await prepararAjuste('1250.00');
    await f.comando('ajuste-comercial', 2, {
      tipo: 'DESCONTO', modalidade: 'PERCENTUAL', valor: '10.00',
    });
    const pedido = await f.solicitar(3);
    expect((await f.adicionar(4)).statusCode).toBe(409);
    expect((await f.decidir(pedido, 4)).statusCode).toBe(200);
    const extra = await f.adicionar(5);
    expect(extra.statusCode, extra.body).toBe(201);
    expect(extra.json().carrinho.comercial).toMatchObject({
      estadoAprovacao: 'INVALIDADA', elegivelComercialmente: false, exigeAprovacao: true,
      subtotal: '5750.00', valorMonetario: '575.00', totalLiquido: '5175.00',
    });
    expect((await f.concluir(6, '5175.00')).statusCode).toBe(409);
  });

  it('B06 nega conferência e confirmação em outra filial ou empresa mesmo ao administrador', async () => {
    const { c, id, payload, versoes, efeitos } = await prepararConversao();
    const filial = await db.filial.create({
      data: { ...primeiraFilial(cadastroPersistidoParaTeste().cnpj), empresaId: c.empresaId },
    });
    const outra = await cenarioOrcamento();
    const antes = await efeitos();
    for (const alvo of [{ empresaId: c.empresaId, url: c.url.replace(c.filialId, filial.id) }, outra]) {
      const { headers } = await sessao('ADMINISTRADOR', alvo.empresaId);
      for (const rota of ['conferir', 'converter']) {
        const r = await app.inject({
          method: 'POST', url: alvo.url + '/' + id + '/' + rota,
          headers, payload: rota === 'converter' ? payload : versoes,
        });
        expect(r.statusCode, r.body).toBe(404);
        expect(r.body).not.toContain(c.a.id);
      }
    }
    expect(await efeitos()).toEqual(antes);
  });

  it('B06 separa autoria e protege a retomada e a conclusão mista após nova aprovação', async () => {
    const f = await prepararAjuste('1250.00');
    const { c, admin, vendaId, id } = f;
    const proposta = async (headers: typeof c.colega.headers) => {
      const resposta = await app.inject({ method: 'GET', url: c.url + '/' + id, headers });
      expect(resposta.statusCode).toBe(200);
      return resposta.json();
    };
    expect((await proposta(c.vendedor.headers)).tentativas[0]).not.toHaveProperty('podeRetomar');
    for (const headers of [c.colega.headers, admin.headers]) {
      expect((await proposta(headers)).tentativas[0]).toMatchObject({ vendaId, podeRetomar: true });
    }
    const ajuste = { tipo: 'DESCONTO', modalidade: 'PERCENTUAL', valor: '10.00' };
    expect((await f.comando('ajuste-comercial', 2, ajuste, c.vendedor.headers)).statusCode).toBe(403);
    expect((await f.comando('ajuste-comercial', 2, ajuste)).statusCode).toBe(200);
    expect((await f.decidir(await f.solicitar(3), 4)).statusCode).toBe(200);
    expect((await f.adicionar(5)).statusCode).toBe(201);
    expect((await f.concluir(6, '5175.00')).statusCode).toBe(409);
    expect((await f.decidir(await f.solicitar(6), 7)).statusCode).toBe(200);
    const dados = {
      chaveIdempotencia: randomUUID(),
      pagamentos: [
        { meio: 'PIX', valor: '4000.00', confirmadoManualmente: true },
        { meio: 'DINHEIRO', valorRecebido: '1200.00' },
      ],
    };
    const concluir = () => f.comando('conclusao', 8, dados, admin.headers);
    const respostas = await Promise.all([concluir(), concluir()]);
    for (const r of respostas) {
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().venda.estado).toBe('CONCLUIDA');
    }
    expect(respostas.map(r => r.json().repetida).sort((a, b) => Number(a) - Number(b))).toEqual([false, true]);
    expect(await proposta(c.colega.headers)).toMatchObject({
      estado: 'CONVERTIDO', tentativas: [{ estado: 'CONCLUIDA', situacaoVenda: 'CONCLUIDA' }],
    });
    expect(await db.orcamento.findUniqueOrThrow({ where: { id } })).toMatchObject({ vendedorId: c.vendedor.usuario.id });
    const venda = await db.venda.findUniqueOrThrow({ where: { id: vendaId } });
    expect(venda).toMatchObject({ vendedorId: c.colega.usuario.id, concluidaPor: admin.usuario.id });
    expect(venda.troco?.toFixed(2)).toBe('25.00');
    expect(await db.pagamentoVenda.count({ where: { vendaId } })).toBe(2);
    expect(await db.reservaVenda.count({ where: { vendaId, estado: 'CONSUMIDA' } })).toBe(2);
    const saldo = await db.saldoLocal.findFirstOrThrow({ where: { produtoId: c.b.id } });
    expect(saldo.quantidade).toBe(1);
    const ledger = await db.caixaMovimento.findMany({ where: { vendaId } });
    expect(ledger.map(l => [l.tipo, l.meio, l.valor.toFixed(2)]).sort(([a, meioA], [b, meioB]) => a.localeCompare(b) || meioA.localeCompare(meioB))).toEqual([
      ['PAGAMENTO_VENDA', 'DINHEIRO', '1175.00'], ['PAGAMENTO_VENDA', 'PIX', '4000.00'],
    ]);
  }, 45000);

  it('B05 aplica a política comum quando a divergência só surge depois da conversão', async () => {
    const f = await prepararAjuste('1125.00');
    await f.preco('1250.00');
    const ajuste = await f.comando('ajuste-comercial', 2, {
      tipo: 'DESCONTO', modalidade: 'FIXO', valor: '450.00',
    });
    expect(ajuste.json().carrinho).toMatchObject({
      exigeAprovacao: false, elegivelComercialmente: true,
    });
    expect((await f.concluir(3, '4050.00')).statusCode).toBe(200);
  });

  it('B05 rejeita acréscimo abaixo do limite e exige nova decisão explícita do administrador vendedor', async () => {
    const f = await prepararAjuste('1000.00', true);
    const ajuste = await f.comando('ajuste-comercial', 2, {
      tipo: 'ACRESCIMO', modalidade: 'FIXO', valor: '0.01',
    });
    expect(ajuste.json().carrinho).toMatchObject({ exigeAprovacao: true, totalLiquido: '4500.01' });
    const primeiro = await f.solicitar(3);
    expect((await f.decidir(primeiro, 4, 'REJEITAR')).statusCode).toBe(200);
    expect((await f.concluir(5, '4500.01')).statusCode).toBe(409);
    const segundo = await f.solicitar(5);
    expect((await f.decidir(segundo, 6)).json().carrinho.autoaprovacao).toBe(true);
    expect(await f.fila('REJEITADA')).toMatchObject({
      itens: [{ id: primeiro, justificativaDecisao: 'Conferência' }],
    });
    const eventos = await db.eventoAuditoria.findMany({
      where: { entidadeId: f.vendaId, acao: { in: ['APROVAR_AJUSTE', 'REJEITAR_AJUSTE'] } },
    });
    expect(eventos.map((e) => e.acao).sort()).toEqual(['APROVAR_AJUSTE', 'REJEITAR_AJUSTE']);
    expect(JSON.stringify(eventos)).not.toContain('Conferência');
    expect((await f.concluir(7, '4500.01')).statusCode).toBe(200);
  });

  it('B05 invalida por versão de política e bloqueia decisão após expiração', async () => {
    const f = await prepararAjuste('1250.00');
    await f.comando('ajuste-comercial', 2, {
      tipo: 'ACRESCIMO', modalidade: 'PERCENTUAL', valor: '10.00',
    });
    const primeiro = await f.solicitar(3);
    expect((await f.decidir(primeiro, 4)).statusCode).toBe(200);
    await f.politica(1);
    expect((await f.concluir(5, '4950.00')).statusCode).toBe(409);
    expect((await f.consultar()).comercial.estadoAprovacao).toBe('INVALIDADA');
    const segundo = await f.solicitar(5);
    await pool.query(
      "UPDATE vendas SET expira_em=clock_timestamp()-interval '1 second' WHERE id=$1",
      [f.vendaId],
    );
    await pool.query(
      'UPDATE reservas_venda SET expira_em=v.expira_em FROM vendas v WHERE v.id=venda_id AND v.id=$1',
      [f.vendaId],
    );
    expect((await f.decidir(segundo, 6)).statusCode).toBe(409);
    expect((await f.fila('INVALIDADA')).total).toBe(2);
  });

  it('B02 confirma uma única venda, reserva integralmente e abre o carrinho no PDV pelo preço histórico', async () => {
    const { c, where, cliente, id, converter, payload, efeitos } =
      await prepararConversao();
    const antes = await efeitos();
    const [resposta, repetida] = await Promise.all([converter(), converter()]);
    expect(repetida.json()).toEqual(resposta.json());
    expect(resposta.statusCode, resposta.body).toBe(201);
    const { vendaId } = resposta.json();
    expect(resposta.json()).toEqual({ vendaId, estado: 'EM_ANDAMENTO' });
    const exemplo = JSON.parse(inventario().obter('Converter em venda').response[0].body);
    expect(resposta.json()).toEqual({ ...exemplo, vendaId });
    expect((await converter()).json()).toEqual(resposta.json());
    expect(
      (await converter(id, { ...payload, chaveIdempotencia: randomUUID() }))
        .statusCode,
    ).toBe(409);
    const carrinho = await app.inject({
      method: 'GET',
      url: c.url.replace('/orcamentos', '/vendas/') + vendaId,
      headers: c.colega.headers,
    });
    expect(carrinho.statusCode, carrinho.body).toBe(200);
    expect(carrinho.json()).toMatchObject({
      vendedorId: c.colega.usuario.id,
      clienteId: cliente.id,
      estado: 'EM_ANDAMENTO',
      subtotal: '6399.60',
    });
    expect(carrinho.json().itens).toHaveLength(3);
    const reservas = await db.reservaVenda.findMany({ where });
    expect(reservas).toHaveLength(3);
    expect(new Set(reservas.map((r) => r.expiraEm.toISOString()))).toEqual(
      new Set([carrinho.json().expiraEm]),
    );
    expect(await efeitos()).toMatchObject({
      vendas: 1,
      reservas: 3,
      movimentos: antes.movimentos,
      saldos: antes.saldos,
      fisica: antes.fisica,
    });
    expect(await db.movimentoEstoque.count({ where })).toBe(0);
    expect(await db.pagamentoVenda.count({ where })).toBe(0);
    expect(await db.conversaoOrcamento.findMany({ where })).toMatchObject([
      {
        orcamentoId: id,
        comercial: 1,
        vendaId,
        conversorId: c.colega.usuario.id,
        estado: 'ATIVA',
      },
    ]);
    const origens = await db.origemItemVenda.findMany({
      where: { ...where, produtoId: c.b.id },
      include: { item: true },
    });
    expect(
      origens.map((o) => [
        o.precoCatalogo.toFixed(2),
        o.item.precoUnitario.toFixed(2),
      ]),
    ).toEqual([
      ['700.00', '649.95'],
      ['700.00', '649.95'],
    ]);
    const eventos = await db.eventoAuditoria.findMany({
      where: { ...where, acao: 'CONVERTER_ORCAMENTO' },
    });
    expect(eventos).toMatchObject([
      {
        atorUsuarioId: c.colega.usuario.id,
        entidadeId: id,
        depois: { vendaId },
      },
    ]);
    for (const dado of [
      '52998224725',
      'Lia',
      cliente.id,
      payload.distribuicao[0].unidades![0],
    ])
      expect(JSON.stringify(eventos)).not.toContain(dado);
    const outro = await cenarioOrcamento();
    await expect(
      pool.query(
        'UPDATE origens_itens_venda SET produto_id=$1 WHERE item_id=$2',
        [outro.b.id, origens[0].itemId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      pool.query(
        'UPDATE conversoes_orcamento SET conversor_id=$1 WHERE venda_id=$2',
        [outro.vendedor.usuario.id, vendaId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    const conexao = await runtime.connect();
    try {
      await conexao.query('BEGIN');
      for (const escopo of [c, outro]) {
        await conexao.query(
          `SELECT set_config('app.current_empresa_id',$1,true),
          set_config('app.current_filial_id',$2,true),set_config('app.current_usuario_id',$3,true),
          set_config('app.current_perfil','OPERACIONAL',true),set_config('app.current_access','READ_WRITE',true)`,
          [escopo.empresaId, escopo.filialId, escopo.colega.usuario.id],
        );
        for (const [tabela, total] of [
          ['conversoes_orcamento', 1],
          ['origens_itens_venda', 3],
        ] as const) {
          expect(
            (await conexao.query('SELECT 1 FROM public.' + tabela)).rowCount,
          ).toBe(escopo === c ? total : 0);
        }
      }
    } finally {
      await conexao.query('ROLLBACK');
      conexao.release();
    }
    expect(
      (await converter(id, { ...payload, comercialEsperada: 2 })).statusCode,
    ).toBe(409);
    expect(
      (await converter(id, payload, outro.colega.headers)).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: c.url + '/' + id + '/revisar',
          headers: c.vendedor.headers,
          payload: { versaoEsperada: 1, chaveIdempotencia: randomUUID() },
        })
      ).statusCode,
    ).toBe(409);
  }, 30000);

  it.each(['EMITIDO', 'EXPIRADO'])(
    'B03 devolve a proposta a %s após cancelamento prévio',
    async (destino) => {
      const { c, id, converter, payload } = await prepararConversao();
      const headers = c.colega.headers;
      const detalhe = async () =>
        (
          await app.inject({ method: 'GET', url: c.url + '/' + id, headers })
        ).json();
      const { vendaId } = (await converter()).json();
      expect(await detalhe()).toMatchObject({
        estado: 'EM_CONVERSAO',
        podeCancelar: false,
        tentativas: [{ vendaId, estado: 'ATIVA' }],
      });
      const url = c.url.replace('/orcamentos', '/vendas/') + vendaId;
      const venda = (await app.inject({ method: 'GET', url, headers })).json();
      if (destino === 'EXPIRADO')
        await pool.query(
          "UPDATE versoes_orcamento SET validade_ate=validade_ate-interval '1 day',emitido_em=emitido_em-interval '1 day' WHERE orcamento_id=$1",
          [id],
        );
      const cancelamento = await app.inject({
        method: 'POST',
        url: url + '/cancelamento',
        headers,
        payload: {
          versaoEsperada: venda.versao,
          chaveIdempotencia: randomUUID(),
        },
      });
      expect(cancelamento.statusCode, cancelamento.body).toBe(200);
      expect(await detalhe()).toMatchObject({
        estado: destino,
        tentativas: [
          { vendaId, estado: 'ENCERRADA', situacaoVenda: 'CANCELADA' },
        ],
      });
      expect(
        (await converter(id, { ...payload, chaveIdempotencia: randomUUID() }))
          .statusCode,
      ).toBe(destino === 'EMITIDO' ? 201 : 409);
    },
    30000,
  );

  it.each(['revisar', 'cancelar'])(
    'B03 serializa confirmação contra %s',
    async (acao) => {
      const { c, id, converter, where } = await prepararConversao();
      const disputar = () =>
        app.inject({
          method: 'POST',
          url: c.url + '/' + id + '/' + acao,
          headers: c.vendedor.headers,
          payload: {
            chaveIdempotencia: randomUUID(),
            versaoEsperada: 1,
            ...(acao === 'cancelar'
              ? {
                  comercialEsperada: 1,
                  confirmado: true,
                  justificativa: 'Desistência',
                }
              : {}),
          },
        });
      const [venda, edicao] = await Promise.all([converter(), disputar()]);
      expect(
        [venda.statusCode, edicao.statusCode].sort((a, b) => a - b),
      ).toEqual([201, 409]);
      expect(await db.venda.count({ where })).toBe(
        venda.statusCode === 201 ? 1 : 0,
      );
      if (venda.statusCode === 201)
        expect((await disputar()).statusCode).toBe(409);
      else expect((await converter()).statusCode).toBe(409);
    },
    30000,
  );

  it.each(['devolucoes', 'cancelamento'])(
    'B03 expira, tenta novamente, conclui após a virada e preserva o vínculo em %s',
    async (acao) => {
      const { c, id, converter, payload, where, caixa, admin, unidade } =
        await prepararConversao();
      const superAdmin = await sessao('SUPER_ADMIN');
      const configurar = async (versao: string, habilitado: boolean) => {
        const resp = await patch(c.empresaId, superAdmin.headers, versao, [
          { codigo: 'ORCAMENTOS', habilitado },
        ]);
        expect(resp.statusCode, resp.body).toBe(200);
      };
      const proposta = c.url + '/' + id;
      const ler = (url: string, headers = admin.headers) =>
        app.inject({ method: 'GET', url, headers });
      const primeira = (await converter()).json().vendaId;
      await configurar('2', false);
      const sem = await sessao('ADMINISTRADOR', c.empresaId);
      for (const sufixo of ['', '/versoes/1', '/versoes/1/pdf'])
        expect((await ler(proposta + sufixo, sem.headers)).json().code).toBe(
          'MODULE_DISABLED',
        );
      expect((await converter(id, payload, sem.headers)).json().code).toBe(
        'MODULE_DISABLED',
      );
      await pool.query(
        "UPDATE vendas SET expira_em=clock_timestamp()-interval '1 second' WHERE id=$1",
        [primeira],
      );
      await pool.query(
        'UPDATE reservas_venda SET expira_em=v.expira_em FROM vendas v WHERE v.id=venda_id AND v.id=$1',
        [primeira],
      );
      const job = new ExpirarVendasService();
      job.conectar(process.env.TEST_VENDAS_EXPIRACAO_URL!);
      try {
        expect(await job.executar()).toBeGreaterThan(0);
      } finally {
        await job.onModuleDestroy();
      }
      expect(
        await db.reservaVenda.count({ where: { ...where, estado: 'ATIVA' } }),
      ).toBe(0);
      expect((await ler(proposta)).json().estado).toBe('EMITIDO');
      await configurar('3', true);
      expect((await ler(proposta, sem.headers)).json().code).toBe(
        'MODULE_DISABLED',
      );
      const reativada = await sessao('ADMINISTRADOR', c.empresaId);
      const nova = () =>
        converter(
          id,
          { ...payload, chaveIdempotencia: randomUUID() },
          reativada.headers,
        );
      const segunda = await nova();
      expect(segunda.statusCode, segunda.body).toBe(201);
      const { vendaId } = segunda.json();
      expect(vendaId).not.toBe(primeira);
      await configurar('4', false);
      const url = c.url.replace('/orcamentos', '/vendas/') + vendaId;
      const venda = (await ler(url, sem.headers)).json();
      expect(JSON.stringify(venda)).not.toContain(id);
      expect(venda).not.toHaveProperty('tentativas');
      await pool.query(
        "UPDATE versoes_orcamento SET validade_ate=validade_ate-interval '1 day',emitido_em=emitido_em-interval '1 day' WHERE orcamento_id=$1",
        [id],
      );
      expect((await ler(proposta)).json().estado).toBe('EM_CONVERSAO');
      const post = (operacao: string, dados: object) =>
        app.inject({
          method: 'POST',
          url: url + '/' + operacao,
          headers: sem.headers,
          payload: { ...dados, chaveIdempotencia: randomUUID() },
        });
      const conclusao = await post('conclusao', {
        versaoEsperada: venda.versao,
        pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '6399.60' }],
      });
      expect(conclusao.statusCode, conclusao.body).toBe(200);
      expect((await ler(proposta)).json().estado).toBe('CONVERTIDO');
      expect(
        await db.reservaVenda.count({
          where: { vendaId, estado: 'CONSUMIDA' },
        }),
      ).toBe(3);
      const devolver = acao === 'devolucoes';
      const itens = venda.itens as Array<{
        id: string;
        produtoId: string;
        quantidade: number;
      }>;
      const resultado = 'PENDENTE_INSPECAO';
      const pos = await post(acao, {
        versaoEsperada: conclusao.json().venda.versao,
        caixaId: caixa.id,
        justificativa: 'Retorno sintético',
        estornos: [
          {
            pagamentoOriginalId: conclusao.json().carrinho.pagamentos[0].id,
            valor: devolver ? '649.95' : '6399.60',
          },
        ],
        ...(devolver
          ? {
              itens: [
                {
                  itemVendaId: itens.find((i) => i.produtoId === c.b.id)!.id,
                  quantidade: 1,
                  resultado,
                },
              ],
            }
          : {
              destinacoes: itens.map((i) => ({
                itemVendaId: i.id,
                quantidade: i.quantidade,
                resultado,
                ...(i.produtoId === c.a.id
                  ? { unidadesIds: [unidade.id] }
                  : {}),
              })),
            }),
      });
      expect(pos.statusCode, pos.body).toBe(devolver ? 201 : 200);
      expect((await ler(proposta)).json()).toMatchObject({
        estado: 'CONVERTIDO',
        podeCancelar: false,
        tentativas: [
          { vendaId: primeira, estado: 'ENCERRADA', situacaoVenda: 'EXPIRADA' },
          {
            vendaId,
            estado: 'CONCLUIDA',
            situacaoVenda: devolver ? 'DEVOLVIDA_PARCIAL' : 'CANCELADA',
          },
        ],
      });
      const consolidado = '/empresas/' + c.empresaId + '/orcamentos';
      const documento = (await ler(consolidado + '/' + id)).json();
      expect(documento.estado).toBe('CONVERTIDO');
      expect(documento.tentativas).toHaveLength(2);
      expect(JSON.stringify(documento)).not.toContain(vendaId);
      expect(documento.tentativas[1]).not.toHaveProperty('situacaoVenda');
      const pagina = await app.inject({
        method: 'POST',
        url: consolidado + '/pesquisar',
        headers: admin.headers,
        payload: { estado: 'CONVERTIDO' },
      });
      expect(pagina.json()).toMatchObject({
        total: 1,
        itens: [{ id, estado: 'CONVERTIDO' }],
      });
      expect((await nova()).statusCode).toBe(409);
      const movimentos = await db.caixaMovimento.findMany({
        where,
        orderBy: { ocorridoEm: 'asc' },
      });
      expect(movimentos.map((m) => [m.tipo, m.valor.toFixed(2)])).toEqual([
        ['PAGAMENTO_VENDA', '6399.60'],
        ['ESTORNO_VENDA', devolver ? '649.95' : '6399.60'],
      ]);
    },
    45000,
  );

  it.each(['mesma proposta', 'último saldo'])(
    'B02 serializa duas conversões disputando %s',
    async (disputa) => {
      const { id, emitir, converter, payload, c, where } =
        await prepararConversao();
      const alvo = disputa === 'mesma proposta' ? id : await emitir('0.00');
      const respostas = await Promise.all([
        converter(),
        converter(
          alvo,
          { ...payload, chaveIdempotencia: randomUUID() },
          c.vendedor.headers,
        ),
      ]);
      expect(respostas.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      if (disputa === 'último saldo') {
        const conflito = respostas.find((r) => r.statusCode === 409)!;
        expect(conflito.json()).toMatchObject({
          code: 'CONFLICT',
          message: 'Item 1 sem saldo suficiente. Solicitado 1, disponível 0.',
        });
      }
      expect(await db.conversaoOrcamento.count({ where })).toBe(1);
      expect(await db.venda.count({ where })).toBe(1);
      expect(await db.reservaVenda.count({ where })).toBe(3);
      expect(await db.movimentoEstoque.count({ where })).toBe(0);
    },
    30000,
  );

  it('B02 reverte a última reserva, a auditoria e o commit sem consumir a chave', async () => {
    const { where, converter, efeitos } = await prepararConversao();
    const antes = await efeitos();
    for (const [tabela, evento] of [
      [
        'reservas_venda',
        'CREATE TRIGGER falha_b02 BEFORE INSERT ON reservas_venda FOR EACH ROW WHEN (NEW.quantidade=4)',
      ],
      [
        'eventos_auditoria',
        "CREATE TRIGGER falha_b02 BEFORE INSERT ON eventos_auditoria FOR EACH ROW WHEN (NEW.acao='CONVERTER_ORCAMENTO')",
      ],
      [
        'conversoes_orcamento',
        'CREATE CONSTRAINT TRIGGER falha_b02 AFTER INSERT ON conversoes_orcamento DEFERRABLE INITIALLY DEFERRED FOR EACH ROW',
      ],
    ]) {
      await pool.query(`CREATE FUNCTION public.falha_b02() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Falha sintética'; END $$;
        ${evento} EXECUTE FUNCTION public.falha_b02()`);
      try {
        const resposta = await converter();
        expect(resposta.statusCode, resposta.body).toBe(500);
        expect(resposta.body).not.toContain('sintética');
        expect(await efeitos()).toEqual(antes);
        expect(await db.conversaoOrcamento.count({ where })).toBe(0);
        expect(await db.origemItemVenda.count({ where })).toBe(0);
        expect(
          await db.eventoAuditoria.count({
            where: { ...where, acao: 'CONVERTER_ORCAMENTO' },
          }),
        ).toBe(0);
      } finally {
        await pool.query(
          'DROP TRIGGER falha_b02 ON public.' +
            tabela +
            '; DROP FUNCTION public.falha_b02()',
        );
      }
    }
    expect((await converter()).statusCode).toBe(201);
  }, 30000);

  it('B02 exige ciência para continuar sem o cliente e revalida os módulos mesmo no replay', async () => {
    const { c, id, converter, payload, where } = await prepararConversao();
    const admin = await sessao('SUPER_ADMIN');
    expect(
      (
        await patch(c.empresaId, admin.headers, '2', [
          { codigo: 'CLIENTES', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const { headers, usuario } = await sessao('OPERACIONAL', c.empresaId, c.filialId);
    expect((await converter(id, payload, headers)).statusCode).toBe(409);
    const semCliente = { ...payload, prosseguirSemCliente: true };
    expect((await converter(id, semCliente, headers)).statusCode).toBe(201);
    expect(await db.venda.findMany({ where })).toMatchObject([
      { clienteId: null },
    ]);
    expect(
      (
        await patch(c.empresaId, admin.headers, '3', [
          { codigo: 'VENDAS_CAIXA', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const novo = await sessao('OPERACIONAL', c.empresaId, c.filialId);
    const semVendas = await app.inject({ method: 'GET', url: c.url + '/' + id, headers: novo.headers });
    expect(semVendas.json()).toMatchObject({ estado: 'EM_CONVERSAO', tentativas: [{ estado: 'ATIVA' }] });
    expect(semVendas.json().tentativas[0]).not.toHaveProperty('vendaId');
    expect(semVendas.json().tentativas[0]).not.toHaveProperty('situacaoVenda');
    expect((await converter(id, semCliente, novo.headers)).json().code).toBe(
      'MODULE_DISABLED',
    );
    expect((await converter(id, semCliente, headers)).statusCode).toBe(201);
    await db.sessao.updateMany({
      where: { usuarioId: usuario.id },
      data: { lastActivityAt: new Date(Date.now() - 16 * 60_000) },
    });
    expect((await converter(id, semCliente, headers)).statusCode).toBe(401);
  }, 30000);

  it('B02 rejeita frete, preço injetado, versão obsoleta, UUID indisponível, expiração e caixa fechado', async () => {
    const {
      converter,
      id,
      comFrete,
      payload,
      unidade,
      caixas,
      caixa,
      admin,
      efeitos,
      emitir,
    } = await prepararConversao();
    expect((await converter(comFrete)).statusCode).toBe(409);
    expect(
      (await converter(id, { ...payload, precoUnitario: '0.01' })).statusCode,
    ).toBe(400);
    expect(
      (await converter(id, { ...payload, versaoEsperada: 3 })).statusCode,
    ).toBe(409);
    expect(
      (
        await converter(id, {
          ...payload,
          distribuicao: payload.distribuicao.slice(1),
        })
      ).statusCode,
    ).toBe(409);
    await db.unidadeFisica.update({
      where: { id: unidade.id },
      data: { conferida: false, classificacaoAtual: null, localAtualId: null },
    });
    expect((await converter()).statusCode).toBe(409);
    await db.unidadeFisica.update({
      where: { id: unidade.id },
      data: {
        conferida: true,
        classificacaoAtual: 'PROPRIO_LOJA',
        localAtualId: unidade.localAtualId,
      },
    });
    await pool.query(
      "UPDATE versoes_orcamento SET validade_ate=validade_ate-interval '1 day',emitido_em=emitido_em-interval '1 day' WHERE orcamento_id=$1",
      [id],
    );
    expect((await converter()).statusCode).toBe(409);
    const vigente = await emitir('0.00');
    const fechamento = await app.inject({
      method: 'POST',
      url: caixas + '/' + caixa.id + '/fechamento',
      headers: admin.headers,
      payload: {
        chaveIdempotencia: randomUUID(),
        contagens: {
          DINHEIRO: '0.00',
          PIX: '0.00',
          CARTAO_DEBITO: '0.00',
          CARTAO_CREDITO: '0.00',
        },
      },
    });
    expect(fechamento.statusCode).toBe(201);
    expect((await converter(vigente)).statusCode).toBe(409);
    expect(await efeitos()).toMatchObject({ vendas: 0, reservas: 0 });
  });
  it('B01 confere a oferta integral entre locais sem reservar, vender ou movimentar caixa', async () => {
    const {
      c,
      where,
      admin,
      caixas,
      caixa,
      deposito,
      cliente,
      id,
      comFrete,
      versoes,
      distribuicao,
      conferir,
      efeitos,
    } = await prepararConversao();
    const { empresaId, filialId, b } = c;
    const antes = await efeitos();
    const exemplo = inventario().obter('Conferir proposta').response[0];
    const consulta = await conferir(
      JSON.parse(
        preencher(exemplo.originalRequest.body!.raw, {
          orcamentoVersao: '1',
          orcamentoComercial: '1',
        }),
      ),
    );
    expect(consulta.statusCode).toBe(exemplo.code);
    const resposta = JSON.parse(exemplo.body);
    expect(Object.keys(consulta.json()).sort()).toEqual(
      Object.keys(resposta).sort(),
    );
    expect(Object.keys(consulta.json().itens[0]).sort()).toEqual(
      Object.keys(resposta.itens[0]).sort(),
    );
    const ok = await conferir();
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      apta: true,
      itens: [
        { disponivel: 1 },
        {
          nome: 'Cadeira',
          quantidade: 6,
          disponivel: 6,
          precoUnitario: '649.95',
          precoAtual: '700.00',
          divergente: true,
        },
      ],
    });
    expect(ok.headers['cache-control']).toContain('no-store');
    expect((await conferir(versoes, comFrete)).json()).toMatchObject({
      apta: false,
      impedimentos: ['FRETE'],
    });
    expect(
      (
        await conferir({
          ...versoes,
          caixaId: caixa.id,
          distribuicao: [...distribuicao, distribuicao[0]],
        })
      ).json().apta,
    ).toBe(false);
    expect(
      (await conferir(versoes, id, (await sessao('SUPER_ADMIN')).headers))
        .statusCode,
    ).toBe(403);
    expect(
      (await conferir(versoes, id, (await cenarioOrcamento()).vendedor.headers))
        .statusCode,
    ).toBe(403);
    const superAdmin = await sessao('SUPER_ADMIN');
    expect(ok.json()).toMatchObject({
      situacaoCliente: 'VINCULADO',
      cliente: { nome: 'Lia', id: cliente.id },
    });
    expect(ok.body).not.toContain('52998224725');
    expect(
      (
        await patch(empresaId, superAdmin.headers, '2', [
          { codigo: 'CLIENTES', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const semAcesso = await conferir(
      undefined,
      id,
      (await sessao('OPERACIONAL', empresaId, filialId)).headers,
    );
    expect(semAcesso.json()).toMatchObject({
      apta: true,
      situacaoCliente: 'SEM_ACESSO',
      cliente: null,
    });
    expect(semAcesso.body).not.toContain(cliente.id);
    expect(
      (
        await patch(empresaId, superAdmin.headers, '3', [
          { codigo: 'VENDAS_CAIXA', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await conferir(
          versoes,
          id,
          (await sessao('OPERACIONAL', empresaId, filialId)).headers,
        )
      ).json().code,
    ).toBe('MODULE_DISABLED');
    const semVendas = await sessao('OPERACIONAL', empresaId, filialId);
    const negada = await conferir({}, id, semVendas.headers);
    expect(negada.statusCode).toBe(403);
    expect(negada.json().code).toBe('MODULE_DISABLED');
    expect((await conferir()).json().apta).toBe(true);
    const revisao = await app.inject({
      method: 'POST',
      url: c.url + '/' + comFrete + '/revisar',
      headers: c.vendedor.headers,
      payload: { versaoEsperada: 1, chaveIdempotencia: randomUUID() },
    });
    expect(revisao.statusCode).toBe(201);
    expect((await conferir(versoes, comFrete)).statusCode).toBe(409);
    expect(
      (await conferir({ ...versoes, versaoEsperada: 2 }, comFrete)).json()
        .impedimentos,
    ).toContain('REVISAO');
    expect(await efeitos()).toEqual(antes);
    await db.saldoEstoque.updateMany({
      where: { ...where, produtoId: b.id },
      data: { quantidadeDisponivel: 4 },
    });
    await db.saldoLocal.updateMany({
      where: { ...where, produtoId: b.id, localId: deposito.id },
      data: { quantidade: 2 },
    });
    const reduzido = await efeitos();
    expect((await conferir()).json()).toMatchObject({
      apta: false,
      impedimentos: expect.arrayContaining(['SALDO']),
      itens: [{}, { quantidade: 6, disponivel: 4 }],
    });
    expect(await efeitos()).toEqual(reduzido);
    const fechamento = await app.inject({
      method: 'POST',
      url: caixas + '/' + caixa.id + '/fechamento',
      headers: admin.headers,
      payload: {
        chaveIdempotencia: randomUUID(),
        contagens: {
          DINHEIRO: '0.00',
          PIX: '0.00',
          CARTAO_DEBITO: '0.00',
          CARTAO_CREDITO: '0.00',
        },
      },
    });
    expect(fechamento.statusCode, fechamento.body).toBe(201);
    expect((await conferir()).json().impedimentos).toContain('CAIXA');
    await pool.query(
      "UPDATE versoes_orcamento SET validade_ate=validade_ate-interval '1 day',emitido_em=emitido_em-interval '1 day' WHERE orcamento_id=$1",
      [id],
    );
    expect((await conferir()).json().impedimentos).toContain('EXPIRADO');
  }, 30000);
  it('A08 pesquisa o cliente exato e aplica filtros antes de paginar', async () => {
    const c = await cenarioOrcamento();
    const cliente = await db.cliente.create({
      data: { empresaId: c.empresaId, cpf: '52998224725', nome: 'Lia' },
    });
    const primeiro = (
      await c.criar({ ...c.dados, clienteId: cliente.id })
    ).json();
    await c.criar({ ...c.dados, chaveIdempotencia: randomUUID() });
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const base = '/empresas/' + c.empresaId + '/orcamentos';
    const buscar = (payload: object, headers = admin.headers, url = base) =>
      app.inject({ method: 'POST', url: url + '/pesquisar', headers, payload });
    const filtros = {
      documento: '529.982.247-25',
      nome: 'lia',
      numero: primeiro.numero,
      filialId: c.filialId,
      vendedor: primeiro.vendedor,
      estado: 'RASCUNHO',
      limite: 1,
    };
    const resultado = await buscar(filtros);
    expect(resultado.json()).toMatchObject({
      total: 1,
      itens: [{ numero: primeiro.numero, cliente: { nome: 'Lia' } }],
    });
    expect(resultado.body).not.toContain('52998224725');
    expect((await buscar({ ...filtros, pagina: 2 })).json()).toMatchObject({
      total: 1,
      itens: [],
    });
    expect((await buscar({ limite: 1, pagina: 2 })).json()).toMatchObject({
      total: 2,
      itens: [{ numero: primeiro.numero }],
    });
    for (const filtro of [
      { filialId: randomUUID() },
      { nome: 'outra' },
      { estado: 'EMITIDO' },
      { vendedor: 'inexistente' },
      { validade: '2026-01-01' },
      { criacao: '2020-01-01' },
    ]) {
      expect((await buscar(filtro)).json()).toMatchObject({
        total: 0,
        itens: [],
      });
    }
    for (const filtro of [
      { limite: 101 },
      { documento: '529' },
      { criacao: '2026-02-30' },
      { estado: 'INVÁLIDO' },
    ]) {
      expect((await buscar(filtro)).statusCode).toBe(400);
    }
    expect(
      (await buscar({ filialId: c.filialId }, c.vendedor.headers, c.url))
        .statusCode,
    ).toBe(400);
    const superAdmin = await sessao('SUPER_ADMIN');
    await patch(c.empresaId, superAdmin.headers, '2', [
      { codigo: 'CLIENTES', habilitado: false },
    ]);
    const sem = await sessao('ADMINISTRADOR', c.empresaId);
    for (const filtro of [{ nome: 'lia' }, { documento: '52998224725' }]) {
      expect((await buscar(filtro, sem.headers)).json().code).toBe(
        'MODULE_DISABLED',
      );
      expect(
        (await buscar(filtro, c.vendedor.headers, c.url)).json().total,
      ).toBe(1);
    }
  });
  it('A08 limita a consulta consolidada às filiais ativas da empresa', async () => {
    const c = await cenarioOrcamento();
    const outro = await cenarioOrcamento();
    const externo = (await outro.criar()).json();
    const { id, numero } = (await c.criar()).json();
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const url = '/empresas/' + c.empresaId + '/orcamentos';
    const ler = (path = '', headers = admin.headers) =>
      app.inject({ method: 'GET', url: url + path, headers });
    expect((await ler('', c.vendedor.headers)).statusCode).toBe(403);
    expect((await ler()).json()).toMatchObject({
      total: 1,
      itens: [{ numero }],
    });
    expect((await ler('/' + id)).json()).toMatchObject({
      numero,
      podeCancelar: false,
    });
    expect((await ler('/' + externo.id)).statusCode).toBe(404);
    const conexao = await runtime.connect();
    try {
      await conexao.query('BEGIN');
      await conexao.query(
        `SELECT set_config('app.current_empresa_id',$1,true),
          set_config('app.current_filial_id','',true), set_config('app.current_usuario_id',$2,true),
          set_config('app.current_perfil','ADMINISTRADOR',true), set_config('app.current_access','READ_ONLY',true)`,
        [c.empresaId, admin.usuario.id],
      );
      expect((await conexao.query('SELECT id FROM orcamentos')).rows).toEqual([
        { id },
      ]);
      await expect(
        conexao.query(
          `INSERT INTO orcamentos (id,empresa_id,filial_id,vendedor_id,numero)
        VALUES(gen_random_uuid(),$1,$2,$3,200)`,
          [c.empresaId, c.filialId, admin.usuario.id],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await conexao.query('ROLLBACK');
      conexao.release();
    }
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: url + '/' + id,
          headers: admin.headers,
          payload: {},
        })
      ).statusCode,
    ).toBe(404);
    await db.filial.create({
      data: {
        ...primeiraFilial(cadastroPersistidoParaTeste().cnpj),
        empresaId: c.empresaId,
      },
    });
    await db.filial.update({
      where: { id: c.filialId },
      data: { ativa: false },
    });
    expect((await ler()).json()).toMatchObject({ total: 0, itens: [] });
    expect((await ler('/' + id)).statusCode).toBe(404);
  });
  it('Orçamentos cancela somente com autoria ou administração e reverte falha de auditoria', async () => {
    const c = await cenarioOrcamento();
    const { id, numero } = (await c.criar()).json();
    const url = c.url + '/' + id;
    const ler = async (headers = c.vendedor.headers) =>
      (await app.inject({ method: 'GET', url, headers })).json();
    const dados = {
      versaoEsperada: 1,
      comercialEsperada: null,
      chaveIdempotencia: randomUUID(),
      confirmado: true,
      justificativa: 'Desistência sintética',
    };
    const cancelar = (extra = {}, headers = c.vendedor.headers, alvo = url) =>
      app.inject({
        method: 'POST',
        url: alvo + '/cancelar',
        headers,
        payload: { ...dados, ...extra },
      });
    expect(await ler(c.colega.headers)).toMatchObject({
      numero,
      podeCancelar: false,
    });
    expect((await cancelar({}, c.colega.headers)).statusCode).toBe(403);
    const filial = await db.filial.create({
      data: {
        ...primeiraFilial(cadastroPersistidoParaTeste().cnpj),
        empresaId: c.empresaId,
      },
    });
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const outra = url.replace(c.filialId, filial.id);
    expect((await cancelar({}, c.vendedor.headers, outra)).statusCode).toBe(
      403,
    );
    expect((await cancelar({}, admin.headers, outra)).statusCode).toBe(404);
    expect(
      (await cancelar({}, admin.headers, url.replace(c.filialId, 'todas')))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await cancelar(
          {},
          admin.headers,
          url.replace('/filiais/' + c.filialId, ''),
        )
      ).statusCode,
    ).toBe(404);
    for (const justificativa of [' ', 'a'.repeat(501)])
      expect((await cancelar({ justificativa })).statusCode).toBe(400);
    expect((await cancelar({ versaoEsperada: 2 })).statusCode).toBe(409);
    await pool.query(`CREATE FUNCTION public.falha_cancelar_orc() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha'; END $$;
      CREATE TRIGGER falha_cancelar_orc BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW WHEN (NEW.acao='CANCELAR_ORCAMENTO') EXECUTE FUNCTION public.falha_cancelar_orc()`);
    try {
      expect((await cancelar()).statusCode).toBe(500);
      expect(await ler()).toMatchObject({
        estado: 'RASCUNHO',
        versao: 1,
        podeCancelar: true,
      });
    } finally {
      await pool.query(
        'DROP TRIGGER falha_cancelar_orc ON public.eventos_auditoria; DROP FUNCTION public.falha_cancelar_orc',
      );
    }
    const respostas = await Promise.all([cancelar(), cancelar()]);
    for (const resposta of respostas) {
      expect(resposta.statusCode).toBe(201);
      expect(resposta.json()).toEqual({ estado: 'CANCELADO', versao: 2 });
    }
    expect((await cancelar({ justificativa: 'Outra' })).statusCode).toBe(409);
    expect(
      (await cancelar({ chaveIdempotencia: randomUUID(), versaoEsperada: 2 }))
        .statusCode,
    ).toBe(409);
    expect(await ler()).toMatchObject({
      estado: 'CANCELADO',
      numero,
      versao: 2,
      podeCancelar: false,
    });
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url,
          headers: c.vendedor.headers,
          payload: {
            ...c.dados,
            versaoEsperada: 2,
            chaveIdempotencia: randomUUID(),
          },
        })
      ).statusCode,
    ).toBe(409);
    const eventos = await db.eventoAuditoria.findMany({
      where: { entidadeId: id, acao: 'CANCELAR_ORCAMENTO' },
    });
    expect(eventos).toHaveLength(1);
    expect(eventos[0].atorUsuarioId).toBe(c.vendedor.usuario.id);
    expect(JSON.stringify(eventos)).not.toContain(dados.justificativa);
    expect(
      await db.edicaoOrcamento.findFirstOrThrow({
        where: { orcamentoId: id, versao: 2 },
      }),
    ).toMatchObject({
      autorId: c.vendedor.usuario.id,
      salvaEm: expect.any(Date),
      justificativaCancelamento: dados.justificativa,
    });
    const conexao = await runtime.connect();
    try {
      await conexao.query('BEGIN');
      await conexao.query(
        `SELECT set_config('app.current_empresa_id',$1,true),
          set_config('app.current_filial_id',$2,true), set_config('app.current_usuario_id',$3,true),
          set_config('app.current_perfil','OPERACIONAL',true), set_config('app.current_access','READ_WRITE',true)`,
        [c.empresaId, c.filialId, c.vendedor.usuario.id],
      );
      await expect(
        conexao.query(
          `INSERT INTO itens_orcamento
         SELECT orcamento_id,empresa_id,filial_id,versao,gen_random_uuid(),3,nome,
           quantidade,preco_unitario,capturado_em,total FROM itens_orcamento
         WHERE orcamento_id=$1 AND versao=2 LIMIT 1`,
          [id],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await conexao.query('ROLLBACK');
      conexao.release();
    }
  });
  it('Orçamentos cancela ou emite uma única vez e mantém o histórico durante revisão', async () => {
    const c = await cenarioOrcamento();
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const { id } = (await c.criar()).json();
    const url = c.url + '/' + id;
    const ler = async (sufixo = '') =>
      (
        await app.inject({
          method: 'GET',
          url: url + sufixo,
          headers: c.vendedor.headers,
        })
      ).json();
    const enviar = (
      acao: string,
      dados: object,
      headers = c.vendedor.headers,
    ) =>
      app.inject({
        method: 'POST',
        url: url + '/' + acao,
        headers,
        payload: {
          versaoEsperada: 1,
          chaveIdempotencia: randomUUID(),
          ...dados,
        },
      });
    const { janelaValidade, conferenciaPrecos } = await ler();
    const emissao = {
      validade: janelaValidade.sugerida,
      itens: conferenciaPrecos.itens.map(
        (p: { produtoId: string; vigente: { referencia: string } }) => ({
          produtoId: p.produtoId,
          referencia: p.vigente.referencia,
        }),
      ),
    };
    const cancelar = {
      confirmado: true,
      justificativa: 'Encerrado',
      comercialEsperada: null,
    };
    const v1 = (await enviar('emitir', emissao, c.colega.headers)).json();
    expect(v1.podeCancelar).toBe(false);
    expect((await enviar('cancelar', cancelar)).statusCode).toBe(409);
    expect((await enviar('revisar', {})).statusCode).toBe(201);
    expect(
      (
        await enviar(
          'cancelar',
          { ...cancelar, comercialEsperada: 1, versaoEsperada: 2 },
          admin.headers,
        )
      ).statusCode,
    ).toBe(201);
    for (const sufixo of ['', '/versoes/1'])
      expect(await ler(sufixo)).toMatchObject({
        estado: 'CANCELADO',
        revisaoAtiva: false,
        podeCancelar: false,
        itens: v1.itens,
        total: v1.total,
      });
    expect((await ler('/revisao')).statusCode).toBe(404);
    expect((await enviar('revisar', { versaoEsperada: 3 })).statusCode).toBe(
      409,
    );
    expect(
      (
        await enviar('descartar', {
          versaoEsperada: 3,
          confirmado: true,
          justificativa: 'teste',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await enviar('emitir', { ...emissao, versaoEsperada: 3 })).statusCode,
    ).toBe(409);
    const outro = (
      await c.criar({ ...c.dados, chaveIdempotencia: randomUUID() })
    ).json();
    const corrida = (acao: string, dados: object) =>
      app.inject({
        method: 'POST',
        url: c.url + '/' + outro.id + '/' + acao,
        headers: c.vendedor.headers,
        payload: {
          versaoEsperada: 1,
          chaveIdempotencia: randomUUID(),
          ...dados,
        },
      });
    const resultados = await Promise.all([
      corrida('cancelar', cancelar),
      corrida('emitir', emissao),
    ]);
    expect(resultados.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const lista = (
      await app.inject({
        method: 'GET',
        url: c.url,
        headers: c.vendedor.headers,
      })
    ).json();
    expect(lista.itens).toContainEqual(
      expect.objectContaining({ id, estado: 'CANCELADO', revisaoAtiva: false }),
    );
  });
  it('Orçamentos revisa uma vez, descarta com outro autor e preserva a emissão', async () => {
    const c = await cenarioOrcamento();
    const salvo = (await c.criar()).json();
    const url = c.url + '/' + salvo.id;
    const ler = async (sufixo = '', headers = c.vendedor.headers) =>
      (await app.inject({ method: 'GET', url: url + sufixo, headers })).json();
    const enviar = (
      acao: string,
      versaoEsperada: number,
      dados: object = {},
      headers = c.vendedor.headers,
    ) =>
      app.inject({
        method: acao ? 'POST' : 'PATCH',
        url: url + acao,
        headers,
        payload: { versaoEsperada, chaveIdempotencia: randomUUID(), ...dados },
      });
    const { janelaValidade, conferenciaPrecos } = await ler();
    const emissao = {
      validade: janelaValidade.minima,
      itens: conferenciaPrecos.itens.map(
        (p: { produtoId: string; vigente: { referencia: string } }) => ({
          produtoId: p.produtoId,
          referencia: p.vigente.referencia,
        }),
      ),
    };
    const v1 = (await enviar('/emitir', 1, emissao)).json();
    expect(v1.versaoComercial).toBe(1);
    const comandos = [c.vendedor, c.colega].map(({ headers }) => {
      const chaveIdempotencia = randomUUID();
      return () => enviar('/revisar', 1, { chaveIdempotencia }, headers);
    });
    const corrida = await Promise.all(comandos.map((enviar) => enviar()));
    const repetir = comandos[corrida.findIndex((r) => r.statusCode === 201)];
    expect((await repetir()).json()).toEqual({ versao: 2 });
    expect(corrida.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(await ler('/revisao')).toMatchObject({ versao: 2, total: v1.total });
    expect(await ler()).toMatchObject({ versaoComercial: 1, revisaoAtiva: true });
    const descarte = {
      confirmado: true,
      justificativa: 'Cliente preferiu a primeira',
      chaveIdempotencia: randomUUID(),
    };
    expect((await enviar('/descartar', 2, { confirmado: true })).statusCode).toBe(
      400,
    );
    for (let i = 0; i < 2; i++)
      expect(
        (await enviar('/descartar', 2, descarte, c.colega.headers)).statusCode,
      ).toBe(201);
    expect((await repetir()).json()).toEqual({ versao: 2 });
    expect(
      await db.eventoAuditoria.count({
        where: { entidadeId: salvo.id, acao: 'INICIAR_REVISAO_ORCAMENTO' },
      }),
    ).toBe(1);
    expect(await ler()).toMatchObject({
      versaoAtual: 3,
      revisaoAtiva: false,
      validadeAte: v1.validadeAte,
      numero: v1.numero,
    });
    expect((await enviar('/emitir', 2, emissao)).statusCode).toBe(409);
    expect((await enviar('/revisar', 3)).statusCode).toBe(201);
    await db.produto.update({
      where: { id: c.b.id },
      data: { excluidoEm: new Date() },
    });
    expect((await ler('/revisao')).itens[1].catalogoVigente).toBe(false);
    expect((await enviar('/emitir', 4, emissao)).statusCode).toBe(400);
    await db.produto.update({
      where: { id: c.b.id },
      data: { excluidoEm: null },
    });
    const listar = async () =>
      (
        await app.inject({
          method: 'GET',
          url: c.url,
          headers: c.vendedor.headers,
        })
      ).json().itens;
    expect(await listar()).toMatchObject([
      { revisaoAtiva: true, versaoComercial: 1, total: v1.total },
    ]);
    await db.produto.update({
      where: { id: c.a.id },
      data: { precoVenda: '3000.00' },
    });
    const revisao = await ler('/revisao');
    const itens = [
      {
        produtoId: c.a.id,
        referencia: revisao.conferenciaPrecos.itens[0].vigente.referencia,
        escolhaPreco: 'ANTERIOR',
      },
      emissao.itens[1],
    ];
    const nova = { validade: janelaValidade.sugerida, itens };
    expect(
      (
        await enviar('', 4, {
          frete: '50.00',
          itens: itens.map((i) => ({
            ...i,
            escolhaPreco: 'VIGENTE',
            quantidade: 1,
          })),
        })
      ).statusCode,
    ).toBe(200);
    const reaberta = await ler('/revisao');
    expect(reaberta.itens[0].precoUnitario).toBe('3000.00');
    expect(reaberta.conferenciaPrecos.itens[0]).toMatchObject({
      precoDaProposta: true,
      precoAnterior: '2499.90',
      preservarAte: v1.validadeAte,
    });
    expect((await enviar('/emitir', 5, nova)).statusCode).toBe(403);
    await pool.query(
      "UPDATE versoes_orcamento SET validade_ate=validade_ate-interval '1 day',emitido_em=emitido_em-interval '1 day' WHERE orcamento_id=$1",
      [salvo.id],
    );
    await pool.query(
      "UPDATE itens_versao_orcamento SET autorizado_ate=autorizado_ate-interval '1 day' WHERE orcamento_id=$1 AND comercial=1",
      [salvo.id],
    );
    expect(await ler()).toMatchObject({ estado: 'EXPIRADO', revisaoAtiva: true });
    expect(
      (await enviar('/emitir', 5, { ...nova, validade: janelaValidade.minima }))
        .statusCode,
    ).toBe(403);
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    expect((await enviar('/emitir', 5, nova, admin.headers)).statusCode).toBe(
      400,
    );
    const autorizada = { ...nova, justificativaPreco: 'Acordo comercial' };
    await pool.query(`CREATE FUNCTION public.falha_revisao() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha'; END $$;
        CREATE TRIGGER falha_revisao BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW WHEN (NEW.acao='EMITIR_ORCAMENTO') EXECUTE FUNCTION public.falha_revisao()`);
    try {
      expect(
        (await enviar('/emitir', 5, autorizada, admin.headers)).statusCode,
      ).toBe(500);
      expect(await ler()).toMatchObject({
        versaoComercial: 1,
        revisaoAtiva: true,
        estado: 'EXPIRADO',
      });
    } finally {
      await pool.query(
        'DROP TRIGGER falha_revisao ON public.eventos_auditoria; DROP FUNCTION public.falha_revisao()',
      );
    }
    const v2 = (await enviar('/emitir', 5, autorizada, admin.headers)).json();
    expect(v2).toMatchObject({
      numero: v1.numero,
      versaoComercial: 2,
      total: '3199.85',
      revisaoAtiva: false,
    });
    expect(await ler('/versoes/1')).toMatchObject({
      estado: 'SUBSTITUIDA',
      total: v1.total,
      responsavel: v1.responsavel,
    });
    expect(await listar()).toMatchObject([
      { revisaoAtiva: false, versaoComercial: 2, total: v2.total },
    ]);
    await enviar('/revisar', 5);
    expect(
      (
        await enviar('/emitir', 6, { ...nova, validade: janelaValidade.minima })
      ).json(),
    ).toMatchObject({ versaoComercial: 3, total: v2.total });
    await enviar('/revisar', 6);
    expect((await ler('/revisao')).conferenciaPrecos.itens[0].preservarAte).toBe(
      v2.validadeAte,
    );
    const concorrentes = await Promise.all([
      enviar('/descartar', 7, { ...descarte, chaveIdempotencia: randomUUID() }),
      enviar('/emitir', 7, nova),
    ]);
    expect(concorrentes.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
  }, 20000);

  it('Orçamentos emite uma vez, reverte falha de auditoria e preserva o documento sem acesso cadastral', async () => {
    const c = await cenarioOrcamento();
    const cliente = await db.cliente.create({
      data: { empresaId: c.empresaId, cpf: '52998224725', nome: 'Lia' },
    });
    const salvo = (await c.criar({ ...c.dados, clienteId: cliente.id })).json();
    const url = c.url + '/' + salvo.id;
    const consultar = (headers = c.vendedor.headers) =>
      app.inject({ method: 'GET', url, headers });
    const detalhe = (await consultar()).json();
    const comando = {
      chaveIdempotencia: randomUUID(),
      versaoEsperada: 1,
      validade: detalhe.janelaValidade.maxima,
      itens: detalhe.conferenciaPrecos.itens.map(
        (p: { produtoId: string; vigente: { referencia: string } }) => ({
          produtoId: p.produtoId,
          referencia: p.vigente.referencia,
        }),
      ),
    };
    const emitir = (payload: object = comando, headers = c.colega.headers) =>
      app.inject({ method: 'POST', url: url + '/emitir', headers, payload });
    const superAdmin = await sessao('SUPER_ADMIN');
    await patch(c.empresaId, superAdmin.headers, '2', [
      { codigo: 'CLIENTES', habilitado: false },
    ]);
    const sem = await sessao('OPERACIONAL', c.empresaId, c.filialId);
    expect((await emitir(comando, sem.headers)).json().code).toBe(
      'MODULE_DISABLED',
    );
    await pool.query(`CREATE FUNCTION public.falha_emissao() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha'; END $$;
    CREATE TRIGGER falha_emissao BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW WHEN (NEW.entidade='ORCAMENTO') EXECUTE FUNCTION public.falha_emissao()`);
    try {
      expect((await emitir()).statusCode).toBe(500);
      expect((await consultar()).json().estado).toBe('RASCUNHO');
    } finally {
      await pool.query(
        'DROP TRIGGER falha_emissao ON public.eventos_auditoria; DROP FUNCTION public.falha_emissao()',
      );
    }
    const outro = { ...comando, chaveIdempotencia: randomUUID() };
    const respostas = await Promise.all([emitir(), emitir(outro)]);
    expect(respostas.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([201, 409]);
    const emitido = respostas.find((r) => r.statusCode === 201)!.json();
    expect(emitido).toMatchObject({
      estado: 'EMITIDO',
      versaoComercial: 1,
      cliente: { nome: 'Lia', documento: '***.***.***-25' },
      total: '3949.80',
    });
    expect(JSON.stringify(emitido)).not.toMatch(
      /52998224725|precoCusto|saldoLivre|capturadoEm|justificativa/,
    );
    await db.produto.update({
      where: { id: c.a.id },
      data: { nome: 'Outro', precoVenda: '100.00', excluidoEm: new Date() },
    });
    await db.cliente.update({
      where: { id: cliente.id },
      data: { nome: 'Outro' },
    });
    expect((await consultar(sem.headers)).json()).toEqual(emitido);
    expect((await app.inject({method:'GET',url:url+'/versoes/1',headers:sem.headers})).json()).toEqual(emitido);
    const pdf = (headers: Record<string,string>, versao='1', base=url) =>
      app.inject({method:'GET',url:base+'/versoes/'+versao+'/pdf',headers});
    const arquivo = await pdf(sem.headers);
    expect(arquivo.statusCode).toBe(200);
    expect(arquivo.headers).toMatchObject({
      'content-type':'application/pdf',
      'content-disposition':'inline; filename="'+emitido.numero+'-v1.pdf"',
      'cache-control':'private, no-store',
    });
    expect(arquivo.rawPayload.subarray(0,5).toString()).toBe('%PDF-');
    expect((await pdf({})).statusCode).toBe(401);
    expect((await pdf(superAdmin.headers)).statusCode).toBe(403);
    expect((await pdf(sem.headers,'2')).statusCode).toBe(404);
    expect((await pdf(sem.headers,'0')).statusCode).toBe(400);
    const outra = await cenarioOrcamento();
    expect((await pdf(outra.vendedor.headers,'1',outra.url+'/'+salvo.id)).statusCode).toBe(404);
    await patch(c.empresaId,superAdmin.headers,'3',[{codigo:'ORCAMENTOS',habilitado:false}]);
    const semModulo = await sessao('OPERACIONAL',c.empresaId,c.filialId);
    expect((await pdf(semModulo.headers)).json().code).toBe('MODULE_DISABLED');
    expect((await pdf(sem.headers)).statusCode).toBe(200);
    const conexao = await runtime.connect();
    try {
      await conexao.query('BEGIN');
      await conexao.query(
        `SELECT set_config('app.current_empresa_id',$1,true),
        set_config('app.current_filial_id',$2,true), set_config('app.current_usuario_id',$3,true),
        set_config('app.current_perfil','OPERACIONAL',true), set_config('app.current_access','READ_WRITE',true)`,
        [c.empresaId, c.filialId, c.colega.usuario.id],
      );
      expect(
        (await conexao.query('SELECT * FROM itens_versao_orcamento')).rowCount,
      ).toBe(2);
      await expect(
        conexao.query(`INSERT INTO itens_versao_orcamento
        SELECT orcamento_id,empresa_id,filial_id,comercial,gen_random_uuid(),3,nome,atributos,quantidade,
          preco_unitario,capturado_em,autorizado_ate,origem,total FROM itens_versao_orcamento LIMIT 1`),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await conexao.query('ROLLBACK');
      conexao.release();
    }
    const vencedor = respostas[0].statusCode === 201 ? comando : outro;
    expect((await emitir(vencedor)).json()).toEqual(emitido);
    expect(
      (await emitir({ ...vencedor, validade: detalhe.janelaValidade.minima }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url,
          headers: c.colega.headers,
          payload: {
            ...c.dados,
            chaveIdempotencia: randomUUID(),
            versaoEsperada: 1,
          },
        })
      ).statusCode,
    ).toBe(409);
  }, 15000);

  it('Orçamentos aplica a marca da própria empresa e a publicação atual na mesma versão PDF', async () => {
    const admin = await sessao('SUPER_ADMIN');
    async function preparar(nome: string) {
      const c = await cenarioOrcamento();
      const { id } = (await c.criar()).json();
      const url = c.url + '/' + id;
      const configuracao = await patch(c.empresaId, admin.headers, '2', [{codigo:'WHITE_LABEL',habilitado:true}]);
      expect(configuracao.statusCode).toBe(200);
      const { headers } = await sessao('OPERACIONAL', c.empresaId, c.filialId);
      const detalhe = (await app.inject({method:'GET',url,headers})).json();
      const emissao = await app.inject({method:'POST',url:url+'/emitir',headers,payload:{
        chaveIdempotencia:randomUUID(),versaoEsperada:1,validade:detalhe.janelaValidade.sugerida,
        itens:detalhe.conferenciaPrecos.itens.map((p:{produtoId:string;vigente:{referencia:string}})=>({
          produtoId:p.produtoId,referencia:p.vigente.referencia,
        })),
      }});
      expect(emissao.statusCode).toBe(201);
      const marca = '/super-admin/empresas/'+c.empresaId+'/white-label';
      const publicar = async (revisao:number, novaMarca:string) => {
        const rascunho = await app.inject({method:'PATCH',url:marca+'/rascunho',headers:admin.headers,
          payload:{revisao,nome:novaMarca,primaria:'#22C55E',cabecalho:'SECUNDARIA'}});
        expect(rascunho.statusCode).toBe(200);
        const publicado = await app.inject({method:'POST',url:marca+'/publicar',headers:admin.headers,payload:{revisao:revisao+1}});
        expect(publicado.statusCode).toBe(200);
      };
      await publicar(0,nome);
      const ler = async () => {
        const resposta = await app.inject({method:'GET',url:url+'/versoes/1/pdf',headers});
        expect(resposta.statusCode).toBe(200);
        const pdf = await PDFDocument.load(resposta.rawPayload);
        const conteudo = pdf.context.enumerateIndirectObjects().flatMap(([,obj])=>{
          if (!(obj instanceof PDFRawStream) || obj.dict.has(pdf.context.obj('Subtype'))) return [];
          const stream = Buffer.from(decodePDFRawStream(obj).decode()).toString();
          return [...stream.matchAll(/<([\dA-F]+)> Tj/g)].map(m=>Buffer.from(m[1],'hex').toString('latin1'));
        }).join(' ');
        expect(conteudo).toContain('3.949,80');
        expect(conteudo).toContain('Cliente não identificado');
        expect(conteudo).not.toContain('42,12');
        return conteudo;
      };
      return { publicar, ler };
    }
    const a = await preparar('Casa do Lago');
    const b = await preparar('Casa do Vale');
    expect(await a.ler()).toContain('Casa do Lago');
    expect(await b.ler()).toContain('Casa do Vale');
    await a.publicar(2,'Casa Nova');
    expect(await a.ler()).toContain('Casa Nova');
    expect(await b.ler()).not.toContain('Casa Nova');
  },15000);

  it('Orçamentos aceita hoje, recusa 91 dias e expira na virada sem rotina', async () => {
    const c = await cenarioOrcamento();
    const salvo = (await c.criar()).json();
    const url = c.url + '/' + salvo.id;
    const headers = c.vendedor.headers;
    const ler = async () =>
      (await app.inject({ method: 'GET', url, headers })).json();
    const detalhe = await ler();
    const { minima, maxima } = detalhe.janelaValidade;
    const emitir = (validade: string) =>
      app.inject({
        method: 'POST',
        url: url + '/emitir',
        headers,
        payload: {
          chaveIdempotencia: randomUUID(),
          versaoEsperada: 1,
          validade,
          itens: detalhe.conferenciaPrecos.itens.map(
            (p: { produtoId: string; vigente: { referencia: string } }) => ({
              produtoId: p.produtoId,
              referencia: p.vigente.referencia,
            }),
          ),
        },
      });
    const depois = new Date(Date.parse(maxima) + 86400000);
    expect((await emitir(depois.toISOString().slice(0, 10))).statusCode).toBe(
      400,
    );
    await db.produto.update({
      where: { id: c.a.id },
      data: { excluidoEm: new Date() },
    });
    expect((await emitir(minima)).statusCode).toBe(400);
    await db.produto.update({
      where: { id: c.a.id },
      data: { excluidoEm: null },
    });
    const emissao = (await emitir(minima)).json();
    expect(emissao).toMatchObject({ cliente: null, estado: 'EMITIDO' });
    expect(Date.parse(emissao.validadeAte)).toBe(
      Date.parse(minima + 'T23:59:59.999-03:00'),
    );
    // Desloca apenas o histórico sintético, mantendo a sessão real dentro do prazo.
    await pool.query(
      `UPDATE versoes_orcamento SET emitido_em=emitido_em-interval '1 day',
      validade_ate=validade_ate-interval '1 day' WHERE orcamento_id=$1`,
      [salvo.id],
    );
    expect((await ler()).estado).toBe('EXPIRADO');
    expect(
      (await app.inject({ method: 'GET', url: c.url, headers })).json().itens[0]
        .estado,
    ).toBe('EXPIRADO');
  });
  it('Orçamentos consulta saldo próprio livre e salva seis cadeiras com quatro livres', async () => {
    const c = await cenarioOrcamento();
    const { empresaId, filialId } = c;
    const gestor = await sessao('ADMINISTRADOR', empresaId);
    const local = await db.localEstoque.findFirstOrThrow({
      where: { filialId, protegido: true },
    });
    const deposito = await db.localEstoque.create({
      data: { empresaId, filialId, codigo: 'DEPOSITO', descricao: 'Depósito' },
    });
    await db.produto.update({
      where: { id: c.b.id },
      data: { nome: 'Cadeira' },
    });
    const base = c.url.replace('/orcamentos', '');
    const post = (
      caminho: string,
      payload: object,
      headers = c.vendedor.headers,
    ) => app.inject({ method: 'POST', url: base + caminho, headers, payload });
    for (const [quantidade, localId] of [
      [4, local.id],
      [2, deposito.id],
      [9, undefined],
    ] as const) {
      const entrada = await post('/estoque/movimentos', {
        tipo: 'ENTRADA',
        produtoId: c.b.id,
        quantidade,
        localId,
        classificacao: localId ? 'PROPRIO_LOJA' : 'PROPRIO_TERCEIRO',
        custoUnitario: '10.00',
        origem: 'Compra sintética',
        chaveIdempotencia: randomUUID(),
      });
      expect(entrada.statusCode, entrada.body).toBe(201);
    }
    await db.saldoEstoque.updateMany({
      where: { produtoId: c.b.id, classificacao: 'PROPRIO_LOJA' },
      data: { quantidadeEmTransito: 7 },
    });
    const caixa = await post(
      '/caixas',
      { chaveIdempotencia: randomUUID(), fundoInicial: '0.00' },
      gestor.headers,
    );
    expect(caixa.statusCode, caixa.body).toBe(201);
    const venda = await post('/vendas', {
      chaveIdempotencia: randomUUID(),
      caixaId: caixa.json().caixa.id,
    });
    expect(venda.statusCode, venda.body).toBe(201);
    const itensVenda = '/vendas/' + venda.json().venda.id + '/itens';
    const reservar = (
      produtoId: string,
      quantidade: number,
      versaoEsperada: number,
      unidadesIds?: string[],
    ) =>
      post(itensVenda, {
        produtoId,
        quantidade,
        versaoEsperada,
        unidadesIds,
        localId: local.id,
        chaveIdempotencia: randomUUID(),
      });
    const reservaQuantidade = await reservar(c.b.id, 2, 1);
    expect(reservaQuantidade.statusCode, reservaQuantidade.body).toBe(201);
    const imei = '490154203237518';
    const unidadesIds: string[] = [];
    for (const imeis of [[imei], []]) {
      const unidade = await post(
        '/unidades-fisicas',
        { produtoId: c.a.id, imeis },
        gestor.headers,
      );
      expect(unidade.statusCode, unidade.body).toBe(201);
      unidadesIds.push(unidade.json().id);
    }
    const caminhoRC = '/estoque/reconciliacao/' + c.a.id;
    const diagnostico = await app.inject({
      method: 'GET',
      url: base + caminhoRC,
      headers: gestor.headers,
    });
    const reconciliacao = await post(
      caminhoRC,
      {
        base: diagnostico.json().base,
        chaveIdempotencia: randomUUID(),
        justificativa: 'Conferência física',
        naoEncontradas: [],
        locais: [
          { localId: local.id, contagem: 2, unidadesIds, novas: [] },
          { localId: deposito.id, contagem: 0, unidadesIds: [], novas: [] },
        ],
      },
      gestor.headers,
    );
    expect(reconciliacao.statusCode, reconciliacao.body).toBe(201);
    const reservaUnidade = await reservar(
      c.a.id,
      1,
      2,
      unidadesIds.slice(0, 1),
    );
    expect(reservaUnidade.statusCode, reservaUnidade.body).toBe(201);
    await db.saldoEstoque.updateMany({
      where: { produtoId: c.a.id, classificacao: 'PROPRIO_LOJA' },
      data: { quantidadeEmTransito: 5 },
    });
    const superAdmin = await sessao('SUPER_ADMIN');
    expect(
      (
        await patch(empresaId, superAdmin.headers, '2', [
          { codigo: 'VENDAS_CAIXA', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const semVendas = await sessao('OPERACIONAL', empresaId, filialId);
    const buscar = (headers = semVendas.headers) =>
      post('/orcamentos/produtos', {}, headers);
    const estadoEstoque = () =>
      Promise.all([
        db.saldoEstoque.findMany({
          where: { filialId },
          orderBy: [{ produtoId: 'asc' }, { classificacao: 'asc' }],
        }),
        db.saldoLocal.findMany({
          where: { filialId },
          orderBy: [{ produtoId: 'asc' }, { localId: 'asc' }],
        }),
        db.reservaVenda.findMany({
          where: { filialId },
          orderBy: { id: 'asc' },
        }),
        db.movimentoEstoque.count({ where: { filialId } }),
        db.caixaMovimento.count({ where: { filialId } }),
      ]);
    const antes = await estadoEstoque();
    const resposta = await buscar();
    expect(resposta.statusCode, resposta.body).toBe(200);
    expect(resposta.json().itens).toEqual([
      {
        produtoId: c.b.id,
        nome: 'Cadeira',
        precoUnitario: '649.95',
        referencia: expect.any(String),
        saldoLivre: 4,
      },
      {
        produtoId: c.a.id,
        nome: c.a.nome,
        precoUnitario: '2499.90',
        referencia: expect.any(String),
        saldoLivre: 1,
      },
    ]);
    for (const sensivel of [
      imei,
      ...unidadesIds,
      local.id,
      deposito.id,
      '10.00',
    ])
      expect(resposta.body).not.toContain(sensivel);
    const itens = [{ produtoId: c.b.id, quantidade: 6 }];
    const salvo = await post(
      '/orcamentos',
      {
        ...c.dados,
        itens: [{ produtoId: c.b.id, quantidade: 5 }],
      },
      semVendas.headers,
    );
    expect(salvo.statusCode, salvo.body).toBe(201);
    const urlDetalhe = c.url + '/' + salvo.json().id;
    const editar = await app.inject({
      method: 'PATCH',
      url: urlDetalhe,
      headers: semVendas.headers,
      payload: {
        ...c.dados,
        itens,
        versaoEsperada: 1,
        chaveIdempotencia: randomUUID(),
      },
    });
    expect(editar.statusCode, editar.body).toBe(200);
    const ler = (headers = semVendas.headers) =>
      app.inject({ method: 'GET', url: urlDetalhe, headers });
    const detalhe = await ler();
    expect(detalhe.statusCode, detalhe.body).toBe(200);
    expect(detalhe.json().itens).toMatchObject([
      {
        produtoId: c.b.id,
        quantidade: 6,
        saldoLivre: 4,
        catalogoVigente: true,
      },
    ]);
    expect(await estadoEstoque()).toEqual(antes);
    expect((await buscar()).json()).toEqual(resposta.json());
    expect(
      (
        await patch(empresaId, superAdmin.headers, '3', [
          { codigo: 'ESTOQUE', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const semEstoque = await sessao('OPERACIONAL', empresaId, filialId);
    const catalogoSemEstoque = await buscar(semEstoque.headers);
    expect(catalogoSemEstoque.statusCode, catalogoSemEstoque.body).toBe(200);
    expect(catalogoSemEstoque.json().total).toBe(2);
    expect(catalogoSemEstoque.body).not.toContain('saldoLivre');
    const detalheSemEstoque = await ler(semEstoque.headers);
    expect(detalheSemEstoque.statusCode).toBe(200);
    expect(detalheSemEstoque.body).not.toContain('saldoLivre');
    const saldosNegados = await app.inject({
      method: 'GET',
      url: base + '/estoque/saldos',
      headers: semEstoque.headers,
    });
    expect(saldosNegados.json().code).toBe('MODULE_DISABLED');
    expect((await ler()).json()).toEqual(detalhe.json());
    const cadastro = cadastroPersistidoParaTeste();
    const outraFilial = await db.filial.create({
      data: { empresaId, ...primeiraFilial(cadastro.cnpj) },
    });
    const outroVendedor = await sessao(
      'OPERACIONAL',
      empresaId,
      outraFilial.id,
    );
    expect((await buscar(outroVendedor.headers)).statusCode).toBe(403);
    expect((await ler(outroVendedor.headers)).statusCode).toBe(403);
    const externo = await cenarioOrcamento();
    expect((await buscar(externo.vendedor.headers)).statusCode).toBe(403);
    expect((await ler(externo.vendedor.headers)).statusCode).toBe(403);
  }, 15_000);

  it('Postman reproduz a seleção e a edição de Orçamentos pelo Fastify', async () => {
    const c = await cenarioOrcamento();
    const { obter } = inventario();
    const vars: Record<string, string> = {
      baseUrl: '',
      empresaId: c.empresaId,
      filialId: c.filialId,
      produtoId: c.a.id,
    };
    const executar = async (
      nome: string,
      exemplo: string,
      headers = c.vendedor.headers,
    ) => {
      const resposta = obter(nome).response.find((r) => r.name === exemplo)!;
      const req = resposta.originalRequest;
      vars.chaveIdempotencia = randomUUID();
      if (req.method === 'PATCH' || ['Emitir orçamento','Iniciar revisão','Descartar revisão','Cancelar orçamento'].includes(nome))
        vars.orcamentoVersaoOperacao = vars.orcamentoVersao;
      const enviar = () =>
        app.inject({
          method: req.method,
          url: preencher(req.url.raw, vars),
          query: Object.fromEntries(
            req.url.query
              .filter((q) => !q.disabled)
              .map((q) => [q.key, q.value]),
          ),
          headers,
          payload: req.body
            ? JSON.parse(preencher(req.body.raw, vars))
            : undefined,
        });
      const resultado = await enviar();
      expect(resultado.statusCode, exemplo).toBe(resposta.code);
      const real = resultado.json();
      const esperado = JSON.parse(resposta.body);
      expect(Object.keys(real).sort(), exemplo).toEqual(
        Object.keys(esperado).sort(),
      );
      if ('cliente' in esperado)
        expect(real.cliente).toEqual(
          esperado.cliente ? { ...esperado.cliente, id: vars.clienteId } : null,
        );
      if ('conferenciaPrecos' in esperado) {
        const { conferenciaPrecos: conferida } = real;
        const precoEsperado = esperado.conferenciaPrecos.itens[0];
        expect(conferida).toMatchObject({
          podeAutorizarExcecao: esperado.conferenciaPrecos.podeAutorizarExcecao,
          itens: [
            {
              produtoId: c.a.id,
              vigente: {
                precoUnitario: precoEsperado.vigente.precoUnitario,
                referencia: expect.stringMatching(/^[a-f0-9]{64}$/),
              },
              exigeExcecao: precoEsperado.exigeExcecao,
            },
          ],
        });
        if (real.revisaoAtiva) expect(conferida.itens[0]).toMatchObject({preservarAte:vars.validadeOriginal,precoDaProposta:precoEsperado.precoDaProposta,precoAnterior:precoEsperado.precoAnterior});
        else expect(
          Date.parse(conferida.itens[0].preservarAte) -
            Date.parse(conferida.itens[0].capturadoEm),
        ).toBe(604800000);
      }
      if ('versaoComercial' in esperado) {
        expect(real.itens[0]).toEqual({...esperado.itens[0],nome:c.a.nome});
        expect(real.total).toBe('2750.00');
        expect((await enviar()).json()).toEqual(real);
      } else if ('clienteVinculado' in esperado) {
        expect(real.clienteVinculado).toBe(esperado.clienteVinculado);
        expect(real.total).toBe(esperado.total);
        expect(real.itens[0]).toEqual({
          ...esperado.itens[0],
          produtoId: c.a.id,
          nome: c.a.nome,
        });
        vars.orcamentoVersao = String(real.versao);
        vars.orcamentoId = real.id;
        if (req.method === 'PATCH')
          expect((await enviar()).json()).toEqual(real);
      } else if (esperado.itens) {
        expect(real.itens.length).toBeGreaterThan(0);
        for (const item of real.itens) {
          expect(Object.keys(item).sort()).toEqual(
            Object.keys(esperado.itens[0]).sort(),
          );
          expect(item.saldoLivre).toBe(esperado.itens[0].saldoLivre);
        }
      }
      return real;
    };
    const selecionar = 'Selecionar cliente para orçamento';
    await executar(selecionar, 'Documento ausente na empresa');
    vars.clienteId = (
      await executar('Cadastrar cliente', 'Cadastro empresarial sintético')
    ).id;
    await executar(selecionar, 'Cliente identificado');
    await executar('Salvar rascunho', 'Criar sem cliente');
    await executar('Salvar rascunho', 'Criar com cliente');
    await executar('Consultar rascunho', 'Detalhe com cliente');
    const administrador = await sessao('ADMINISTRADOR', c.empresaId);
    await executar('Pesquisar orçamentos na filial','Pesquisa por documento');
    await executar('Pesquisar orçamentos consolidados','Pesquisa por documento',administrador.headers);
    await executar('Listar orçamentos consolidados','Rascunhos da filial',administrador.headers);
    await executar('Consultar orçamento consolidado','Detalhe com cliente',administrador.headers);
    const admin = await sessao('SUPER_ADMIN');
    expect(
      (
        await patch(c.empresaId, admin.headers, '2', [
          { codigo: 'CLIENTES', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const sem = await sessao('OPERACIONAL', c.empresaId, c.filialId);
    await executar('Consultar rascunho', 'Sem acesso a Clientes', sem.headers);
    await executar('Editar rascunho', 'Preservar o vínculo');
    await db.produto.update({
      where: { id: c.a.id },
      data: { precoVenda: '2600.00' },
    });
    const catalogo = await app.inject({
      method: 'POST',
      url: c.url + '/produtos',
      headers: c.vendedor.headers,
      payload: { busca: c.a.nome },
    });
    vars.orcamentoReferenciaPreco = catalogo.json().itens[0].referencia;
    await executar('Editar rascunho', 'Preservar preço anterior');
    await pool.query(
      "UPDATE itens_orcamento SET capturado_em = now() - interval '8 days' WHERE orcamento_id=$1 AND versao=$2",
      [vars.orcamentoId, Number(vars.orcamentoVersao)],
    );
    await executar(
      'Editar rascunho',
      'Autorizar exceção de preço vencido',
      administrador.headers,
    );
    await db.produto.update({
      where: { id: c.a.id },
      data: { precoVenda: '2499.90' },
    });
    const outro = await db.cliente.create({
      data: { empresaId: c.empresaId, cpf: '52998224725' },
    });
    vars.clienteId = outro.id;
    await executar('Editar rascunho', 'Trocar cliente após nova seleção');
    await executar('Editar rascunho', 'Remover o vínculo');
    await executar('Listar rascunhos', 'Rascunhos da filial');
    await executar(
      'Selecionar produto do catálogo',
      'Produto disponível para cotação',
    );
    const porId = await executar('Selecionar produto do catálogo', 'Conferir produtos por ID');
    expect(porId.itens.map((item: { produtoId: string }) => item.produtoId)).toEqual([c.a.id]);
    await db.produto.update({ where: { id: c.a.id }, data: { precoVenda: '2600.00' } });
    const vigente = await executar('Selecionar produto do catálogo', 'Conferir produtos por ID');
    vars.orcamentoReferenciaPreco = vigente.itens[0].referencia;
    await executar('Editar rascunho', 'Adotar preço vigente');
    expect(
      (
        await patch(c.empresaId, admin.headers, '3', [
          { codigo: 'VENDAS_CAIXA', habilitado: false },
          { codigo: 'ESTOQUE', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const semEstoque = await sessao('OPERACIONAL', c.empresaId, c.filialId);
    await executar(
      'Selecionar produto do catálogo',
      'Sem acesso a Estoque',
      semEstoque.headers,
    );
    const detalhe = await executar(
      'Consultar rascunho',
      'Sem acesso a Estoque',
      semEstoque.headers,
    );
    vars.orcamentoValidade = detalhe.janelaValidade.sugerida;
    const emitir=()=>executar('Emitir orçamento','Emissão sem cliente',semEstoque.headers);
    vars.validadeOriginal=(await emitir()).validadeAte;
    vars.orcamentoComercial='1';
    for(const nome of ['Iniciar revisão','Consultar revisão','Descartar revisão','Iniciar revisão']){
      const recibo=await executar(nome,nome,semEstoque.headers);
      vars.orcamentoVersao=String(recibo.versao);
    }
    expect((await emitir()).versaoComercial).toBe(2);
    expect((await executar('Consultar versão','Consultar versão',semEstoque.headers)).estado).toBe('SUBSTITUIDA');
    expect((await executar('Consultar versão consolidada','Consultar versão',administrador.headers)).estado).toBe('SUBSTITUIDA');
    expect((await executar('Cancelar orçamento','Cancelar orçamento')).estado).toBe('CANCELADO');
    const base='/empresas/'+c.empresaId+'/orcamentos';
    const detalheHistorico = () => app.inject({method:'GET',url:base+'/'+vars.orcamentoId+'/versoes/1',headers:administrador.headers});
    expect((await detalheHistorico()).json()).toMatchObject({estado:'CANCELADO',substituida:true,podeCancelar:false});
    const historico = await app.inject({method:'GET',url:c.url+'/'+vars.orcamentoId+'/versoes/1',headers:c.vendedor.headers});
    expect(historico.json()).toMatchObject({estado:'CANCELADO',substituida:true});
    const pdfHistorico = () => app.inject({method:'GET',url:base+'/'+vars.orcamentoId+'/versoes/1/pdf',headers:administrador.headers});
    const pdfConsolidado = await pdfHistorico();
    expect(pdfConsolidado.statusCode).toBe(200);
    expect(pdfConsolidado.headers).toMatchObject({
      'content-type':'application/pdf',
      'content-disposition':'inline; filename="'+historico.json().numero+'-v1.pdf"',
      'cache-control':'private, no-store',
    });
    expect(pdfConsolidado.rawPayload.subarray(0,5).toString()).toBe('%PDF-');
    await db.filial.create({data:{...primeiraFilial(cadastroPersistidoParaTeste().cnpj),empresaId:c.empresaId}});
    await db.filial.update({where:{id:c.filialId},data:{ativa:false}});
    expect((await detalheHistorico()).statusCode).toBe(404);
    expect((await pdfHistorico()).statusCode).toBe(404);
  });
  it('Orçamentos compartilha o cliente empresarial e preserva o vínculo sem acesso cadastral', async () => {
    const c = await cenarioOrcamento();
    const filial = await db.filial.create({
      data: {
        ...primeiraFilial(cadastroPersistidoParaTeste().cnpj),
        empresaId: c.empresaId,
      },
    });
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const clientes = c.url.replace('/orcamentos', '/clientes');
    const cadastrar = (documento: string) =>
      app.inject({
        method: 'POST',
        url: clientes.replace(c.filialId, filial.id),
        headers: admin.headers,
        payload: { documento, telefone: '11988887777' },
      });
    const cpf = (await cadastrar('52998224725')).json();
    expect((await cadastrar('529.982.247-25')).statusCode).toBe(409);
    const documento = '00.000.000/E08G-12';
    const pj = (await cadastrar(documento)).json();
    const selecao = await app.inject({
      method: 'POST',
      url: clientes + '/selecao',
      headers: c.vendedor.headers,
      payload: { documento },
    });
    const cliente = { id: pj.id, nome: null, documento: '**.***.***/****-12' };
    expect(selecao.json()).toEqual({ cliente });
    const entrada = { ...c.dados, clienteId: cpf.id };
    const salvo = (await c.criar(entrada)).json();
    expect(salvo.cliente).toEqual({
      id: cpf.id,
      nome: null,
      documento: '***.***.***-25',
    });
    expect((await c.criar({ ...entrada, clienteId: pj.id })).statusCode).toBe(
      409,
    );
    const url = c.url + '/' + salvo.id;
    const editar = (
      versaoEsperada: number,
      clienteId?: string | null,
      ator = c.colega,
    ) =>
      app.inject({
        method: 'PATCH',
        url,
        headers: ator.headers,
        payload: {
          ...c.dados,
          chaveIdempotencia: randomUUID(),
          versaoEsperada,
          clienteId,
        },
      });
    const outra = await criarEmpresa();
    const externo = await db.cliente.create({
      data: { empresaId: outra.id, cpf: '52998224725' },
    });
    expect((await editar(1, externo.id)).statusCode).toBe(404);
    expect((await editar(1, pj.id)).json().cliente).toEqual(cliente);
    expect((await editar(1, null)).statusCode).toBe(409);
    const superAdmin = await sessao('SUPER_ADMIN');
    expect(
      (
        await patch(c.empresaId, superAdmin.headers, '2', [
          { codigo: 'CLIENTES', habilitado: false },
        ])
      ).statusCode,
    ).toBe(200);
    const sem = await sessao('OPERACIONAL', c.empresaId, c.filialId);
    const headers = sem.headers;
    for (const sufixo of ['', '/selecao']) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: clientes + sufixo,
            headers,
            payload: { documento },
          })
        ).json().code,
      ).toBe('MODULE_DISABLED');
    }
    expect((await editar(2, cpf.id, sem)).json().code).toBe('MODULE_DISABLED');
    const oculto = await editar(2, undefined, sem);
    expect(oculto.json()).toMatchObject({
      cliente: null,
      clienteVinculado: true,
      total: '3949.80',
    });
    expect(oculto.body).not.toContain(pj.id);
    const lista = await app.inject({ method: 'GET', url: c.url, headers });
    expect(lista.body).not.toContain(pj.id);
    expect(lista.body).not.toContain('****-12');
    const ler = () =>
      app.inject({ method: 'GET', url, headers: c.vendedor.headers });
    expect((await ler()).json().cliente).toEqual(cliente);
    expect((await editar(3, null, sem)).json().clienteVinculado).toBe(false);
    expect((await ler()).json().cliente).toBeNull();
  });
  it('Orçamentos salva uma vez, reabre com colega, preserva a captura e rejeita o segundo editor', async () => {
    const { empresaId, vendedor, colega, url, a, dados, criar } =
      await cenarioOrcamento();
    const catalogo = await app.inject({
      method: 'POST',
      url: url + '/produtos',
      headers: vendedor.headers,
      payload: {},
    });
    expect(catalogo.json().total).toBe(2);
    expect(catalogo.body).not.toContain('Custo');
    expect((await criar({ ...dados, preco: '1.00' })).statusCode).toBe(400);
    const [um, retry, dois] = await Promise.all([
      criar(),
      criar(),
      criar({ ...dados, chaveIdempotencia: randomUUID() }),
    ]);
    expect(um.statusCode).toBe(201);
    expect(retry.json()).toEqual(um.json());
    expect(
      [um.json().numero, dois.json().numero].sort((x: string, y: string) =>
        x.localeCompare(y),
      ),
    ).toEqual(['ORC-000001', 'ORC-000002']);
    expect((await criar({ ...dados, frete: '0' })).statusCode).toBe(409);
    const id = um.json().id;
    const detalhe = url + '/' + id;
    const abrir = () =>
      app.inject({ method: 'GET', url: detalhe, headers: colega.headers });
    const salvo = await abrir();
    expect(salvo.headers['cache-control']).toContain('no-store');
    expect(salvo.json()).toMatchObject({
      total: '3949.80',
      subtotal: '3799.80',
      frete: '150.00',
      versao: 1,
      vendedor: 'Ator sintético',
    });
    expect(salvo.body).not.toContain('Custo');
    await db.produto.update({
      where: { id: a.id },
      data: { nome: 'Outro', precoVenda: '1.00' },
    });
    const { conferenciaPrecos } = (await abrir()).json();
    const editar = (s: typeof vendedor, versaoEsperada: number) =>
      app.inject({
        method: 'PATCH',
        url: detalhe,
        headers: s.headers,
        payload: {
          ...dados,
          itens: dados.itens.map((item) =>
            item.produtoId === a.id
              ? {
                  ...item,
                  referencia: conferenciaPrecos.itens[0].vigente.referencia,
                  escolhaPreco: 'ANTERIOR',
                }
              : item,
          ),
          frete: '0',
          versaoEsperada,
          chaveIdempotencia: randomUUID(),
        },
      });
    expect((await editar(colega, 1)).json()).toMatchObject({
      versao: 2,
      total: '3799.80',
      itens: [{ nome: 'UNIDADES', precoUnitario: '2499.90' }, {}],
    });
    const resultados = await Promise.all([
      editar(vendedor, 2),
      editar(colega, 2),
    ]);
    expect(resultados.map((r) => r.statusCode).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    expect((await abrir()).json().versao).toBe(3);
    await db.produto.update({
      where: { id: a.id },
      data: { excluidoEm: new Date() },
    });
    const itemExcluido = (await abrir()).json().itens[0];
    expect(itemExcluido).toMatchObject({
      produtoId: a.id,
      nome: 'UNIDADES',
      catalogoVigente: false,
    });
    expect(itemExcluido).not.toHaveProperty('saldoLivre');
    const vigentes = await app.inject({
      method: 'POST',
      url: url + '/produtos',
      headers: colega.headers,
      payload: {},
    });
    expect(vigentes.json().itens).toHaveLength(1);
    expect(vigentes.json().itens[0]).toHaveProperty('saldoLivre', 0);
    expect((await criar()).json()).toEqual(um.json());
    expect(
      (await db.orcamento.findUniqueOrThrow({ where: { id } })).vendedorId,
    ).toBe(vendedor.usuario.id);
    const registros = await db.eventoAuditoria.findMany({
      where: { empresaId, entidadeId: id },
    });
    expect(registros).toHaveLength(3);
    expect(registros.some((e) => e.atorUsuarioId === colega.usuario.id)).toBe(
      true,
    );
    expect(JSON.stringify(registros)).not.toContain(dados.observacoes);
    for (const tabela of [
      'movimentos_estoque',
      'reservas_venda',
      'caixas',
      'caixa_movimentos',
      'vendas',
    ]) {
      expect(
        (
          await pool.query(
            'SELECT 1 FROM public.' + tabela + ' WHERE empresa_id=$1',
            [empresaId],
          )
        ).rows,
      ).toEqual([]);
    }
  });
  it('Orçamentos confere aumentos e reduções, rejeita catálogo obsoleto e audita a exceção com rollback', async () => {
    const c = await cenarioOrcamento();
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const criado = await c.criar();
    expect(criado.statusCode).toBe(201);
    const id = criado.json().id;
    const url = c.url + '/' + id;
    const ler = (headers = c.vendedor.headers) =>
      app.inject({ method: 'GET', url, headers });
    const conferir = async (headers = c.vendedor.headers) =>
      (await ler(headers)).json().conferenciaPrecos;
    const editar = (
      referencias: string[],
      versaoEsperada: number,
      headers = c.vendedor.headers,
      justificativaPreco?: string,
    ) =>
      app.inject({
        method: 'PATCH',
        url,
        headers,
        payload: {
          ...c.dados,
          chaveIdempotencia: randomUUID(),
          versaoEsperada,
          justificativaPreco,
          itens: c.dados.itens.map((i, indice) => ({
            ...i,
            referencia: referencias[indice],
            escolhaPreco: indice === 0 ? 'ANTERIOR' : 'VIGENTE',
          })),
        },
      });
    const referencias = async () =>
      (await conferir()).itens.map(
        (i: { vigente: { referencia: string } }) => i.vigente.referencia,
      );
    const obsoletas = await referencias();
    const mudanca = await pool.connect();
    try {
      const bloqueador = (
        await mudanca.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
      ).rows[0].pid;
      await mudanca.query('BEGIN');
      await mudanca.query('UPDATE produtos SET preco_venda=2600 WHERE id=$1', [
        c.a.id,
      ]);
      await mudanca.query('UPDATE produtos SET preco_venda=600 WHERE id=$1', [
        c.b.id,
      ]);
      const pendente = editar(obsoletas, 1);
      try {
        await expect
          .poll(
            async () =>
              (
                await pool.query(
                  'SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))',
                  [bloqueador],
                )
              ).rowCount,
          )
          .toBeGreaterThan(0);
      } finally {
        await mudanca.query('COMMIT');
        expect((await pendente).statusCode).toBe(409);
      }
    } finally {
      mudanca.release();
    }
    expect((await ler()).json()).toMatchObject({
      versao: 1,
      conferenciaPrecos: {
        podeAutorizarExcecao: false,
        itens: [
          { vigente: { precoUnitario: '2600.00' }, exigeExcecao: false },
          { vigente: { precoUnitario: '600.00' }, exigeExcecao: false },
        ],
      },
    });
    const atuais = await referencias();
    const editado = await editar(atuais, 1);
    expect(editado.statusCode).toBe(200);
    expect(editado.json()).toMatchObject({
      total: '3849.90',
      itens: [{ precoUnitario: '2499.90' }, { precoUnitario: '600.00' }],
    });
    await pool.query(
      "UPDATE itens_orcamento SET capturado_em = now() - interval '8 days' WHERE orcamento_id=$1 AND produto_id=$2 AND versao=2",
      [id, c.a.id],
    );
    expect(await conferir(admin.headers)).toMatchObject({
      podeAutorizarExcecao: true,
      itens: [{ exigeExcecao: true }, { exigeExcecao: false }],
    });
    const motivo = 'Manter condição negociada';
    expect(
      (await editar(atuais, 2, c.vendedor.headers, motivo)).statusCode,
    ).toBe(403);
    expect((await editar(atuais, 2, admin.headers)).statusCode).toBe(400);
    await pool.query(`CREATE FUNCTION public.falha_preco_orc() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Falha sintética'; END $$;
      CREATE TRIGGER falha_preco_orc BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW WHEN (NEW.entidade='ORCAMENTO') EXECUTE FUNCTION public.falha_preco_orc()`);
    try {
      expect((await editar(atuais, 2, admin.headers, motivo)).statusCode).toBe(
        500,
      );
      expect((await ler()).json().versao).toBe(2);
    } finally {
      await pool.query(
        'DROP TRIGGER falha_preco_orc ON public.eventos_auditoria; DROP FUNCTION public.falha_preco_orc',
      );
    }
    const autorizado = await editar(atuais, 2, admin.headers, motivo);
    expect(autorizado.statusCode).toBe(200);
    expect(autorizado.json().versao).toBe(3);
    const auditoria = await db.eventoAuditoria.findMany({
      where: { entidadeId: id },
    });
    expect(auditoria).toHaveLength(3);
    expect(
      auditoria.find((e) => e.atorUsuarioId === admin.usuario.id),
    ).toMatchObject({
      depois: {
        excecoesPreco: [
          {
            produtoId: c.a.id,
            precoUnitario: '2499.90',
            justificativa: motivo,
          },
        ],
      },
    });
    expect(autorizado.body).not.toContain(motivo);
    const rascunho=(await ler()).json();
    const emitir=(headers:typeof admin.headers,justificativaPreco?:string)=>app.inject({
      method:'POST',url:c.url+'/'+id+'/emitir',headers,payload:{
        chaveIdempotencia:randomUUID(), versaoEsperada:3, validade:rascunho.janelaValidade.maxima,justificativaPreco,
        itens:rascunho.conferenciaPrecos.itens.map((p:{produtoId:string;vigente:{referencia:string}})=>({
          produtoId:p.produtoId,referencia:p.vigente.referencia,escolhaPreco:p.produtoId===c.a.id?'ANTERIOR':'VIGENTE',
        })),
      },
    });
    expect((await emitir(c.vendedor.headers,motivo)).statusCode).toBe(403);
    expect((await emitir(admin.headers)).statusCode).toBe(400);
    await db.produto.update({
      where: { id: c.a.id },
      data: { excluidoEm: new Date() },
    });
    expect((await conferir()).itens[0].vigente).toBeNull();
    expect((await editar(atuais, 3, admin.headers, motivo)).statusCode).toBe(
      409,
    );
    await db.produto.update({where:{id:c.a.id},data:{excluidoEm:null}});
    const documento = await emitir(admin.headers,motivo);
    expect(documento.statusCode).toBe(201);
    expect(documento.body).not.toContain(motivo);
    expect(documento.json()).toMatchObject({versao:3,versaoComercial:1});
    const evento=await db.eventoAuditoria.findFirstOrThrow({where:{entidadeId:id,acao:'EMITIR_ORCAMENTO'}});
    expect(evento).toMatchObject({atorUsuarioId:admin.usuario.id,depois:{excecoesPreco:[{produtoId:c.a.id,justificativa:motivo}]}});
    expect((await db.itemVersaoOrcamento.findFirstOrThrow({where:{orcamentoId:id,produtoId:c.a.id}})).autorizadoAte.toISOString()).toBe(documento.json().validadeAte);
  });
  it('Orçamentos isola filiais e empresas com RLS forçada, FKs e privilégios mínimos', async () => {
    const c = await cenarioOrcamento();
    const { id } = (await c.criar()).json();
    expect(id).toBeTruthy();
    const outra = await cenarioOrcamento();
    const catalogo = await app.inject({
      method: 'POST',
      url: c.url + '/produtos',
      headers: c.vendedor.headers,
      payload: { produtoIds: [c.a.id, outra.a.id], limite: 100 },
    });
    expect(catalogo.statusCode).toBe(200);
    expect(catalogo.json().itens.map((item: { produtoId: string }) => item.produtoId)).toEqual([c.a.id]);
    expect((await outra.criar()).json().numero).toBe('ORC-000001');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: outra.url + '/' + id,
          headers: outra.vendedor.headers,
        })
      ).statusCode,
    ).toBe(404);
    const filial = await db.filial.create({
      data: {
        ...primeiraFilial(cadastroPersistidoParaTeste().cnpj),
        empresaId: c.empresaId,
      },
    });
    const admin = await sessao('ADMINISTRADOR', c.empresaId);
    const outraUrl = c.url.replace(c.filialId, filial.id);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: outraUrl + '/' + id,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: outraUrl,
          headers: c.vendedor.headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await c.criar({
          ...c.dados,
          chaveIdempotencia: randomUUID(),
          itens: [{ produtoId: outra.a.id, quantidade: 1 }],
        })
      ).statusCode,
    ).toBe(404);
    await expect(
      pool.query(
        'UPDATE itens_orcamento SET produto_id=$1 WHERE orcamento_id=$2 AND produto_id=$3',
        [outra.a.id, id, c.a.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
    const conexao = await runtime.connect();
    try {
      await conexao.query('BEGIN');
      await conexao.query(
        `SELECT set_config('app.current_empresa_id',$1,true),
        set_config('app.current_filial_id',$2,true), set_config('app.current_usuario_id',$3,true),
        set_config('app.current_perfil','ADMINISTRADOR',true), set_config('app.current_access','READ_WRITE',true)`,
        [c.empresaId, c.filialId, admin.usuario.id],
      );
      expect((await conexao.query('SELECT id FROM orcamentos')).rows).toEqual([
        { id },
      ]);
      await conexao.query(
        "SELECT set_config('app.current_filial_id',$1,true)",
        [filial.id],
      );
      for (const tabela of [
        'orcamentos',
        'edicoes_orcamento',
        'itens_orcamento',
      'versoes_orcamento',
      'itens_versao_orcamento',
      ]) {
        expect(
          (await conexao.query('SELECT 1 FROM public.' + tabela)).rows,
        ).toEqual([]);
      }
      await expect(
        conexao.query(
          `INSERT INTO orcamentos(id,empresa_id,filial_id,vendedor_id,numero)
        VALUES(gen_random_uuid(),$1,$2,$3,2)`,
          [c.empresaId, c.filialId, admin.usuario.id],
        ),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await conexao.query('ROLLBACK');
      conexao.release();
    }
    for (const tabela of [
      'orcamentos',
      'edicoes_orcamento',
      'itens_orcamento',
      'versoes_orcamento',
      'itens_versao_orcamento',
      'conversoes_orcamento',
      'origens_itens_venda',
    ]) {
      const { rows } = await runtime.query(
        "SELECT relrowsecurity AND relforcerowsecurity AS rls, has_table_privilege(oid,'UPDATE,DELETE,TRUNCATE') AS altera FROM pg_class WHERE oid=$1::regclass",
        [tabela],
      );
      expect(rows).toEqual([{ rls: true, altera: false }]);
      expect(
        (await runtime.query('SELECT 1 FROM public.' + tabela)).rows,
      ).toEqual([]);
    }
  });
  it('Orçamentos reverte a gravação inteira se a auditoria falha', async () => {
    const c = await cenarioOrcamento();
    await pool.query(`CREATE FUNCTION public.falha_orc() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Falha sintética'; END $$;
    CREATE TRIGGER falha_orc BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW WHEN (NEW.entidade='ORCAMENTO') EXECUTE FUNCTION public.falha_orc()`);
    try {
      expect((await c.criar()).statusCode).toBe(500);
      expect(
        await db.orcamento.count({ where: { empresaId: c.empresaId } }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER falha_orc ON public.eventos_auditoria; DROP FUNCTION public.falha_orc()',
      );
    }
    expect((await c.criar()).json().numero).toBe('ORC-000001');
  });
});
