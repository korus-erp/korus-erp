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

  it('importa cadastro e atualização com categoria nova, preserva vazios e não movimenta estoque', async () => {
    const a = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id);
    const produto = await database.produto.create({ data: { empresaId: a.empresa.id, filialId: a.filiais[0].id, categoriaId: a.categoria.id, nome: 'Original', marca: 'Preservada', controleEstoque: 'QUANTIDADE', precoVenda: '10' } });
    const payload = { modo: 'DEFINIDO', csv: `id;nome;categoria;precoVenda;controleEstoque;marca\n${produto.id};Atualizado;;12,50;;\n;Novo;Capas;20;UNIDADES;` };
    const previa = await app.inject({ method: 'POST', url: base + '/importacao/previa', headers: admin.headers, payload });
    expect(previa.statusCode).toBe(201);
    expect(previa.json()).toMatchObject({ estado: 'PREVIA', novasCategorias: ['Capas'] });
    expect(await database.produto.count()).toBe(1);
    expect(await database.categoria.count({ where: { nome: 'Capas' } })).toBe(0);
    const confirmacao = { ...payload, revisao: previa.json().revisao };
    const responses = await Promise.all([1, 2].map(() => app.inject({ method: 'POST', url: base + '/importacao/confirmar', headers: admin.headers, payload: confirmacao })));
    expect(responses.map((r) => r.json().estado).sort((a: string, b: string) => a.localeCompare(b))).toEqual(['IMPORTADA', 'JA_IMPORTADA']);
    expect(await database.produto.count()).toBe(2);
    expect(await database.produto.findUnique({ where: { id: produto.id } })).toMatchObject({ nome: 'Atualizado', marca: 'Preservada' });
    expect(await database.categoria.count({ where: { nome: 'Capas' } })).toBe(1);
    expect(await database.unidadeFisica.count()).toBe(0);
    expect(await database.movimentoEstoque.count()).toBe(0);
    expect(await database.eventoAuditoria.count({ where: { acao: { in: ['CRIAR_PRODUTO', 'EDITAR_PRODUTO', 'CRIAR_CATEGORIA'] } } })).toBe(3);
    const exported = await app.inject({ method: 'GET', url: base + '/exportar', headers: admin.headers });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    expect(exported.body).toContain(produto.id);
    expect(exported.body).toContain('Capas');
    // The receipt is scoped by the same RLS context as products.
    expect((await runtime.query('SELECT hash FROM public.importacoes_produtos')).rows).toEqual([]);
    await contexto(admin.user, a.filiais[0].id, async (client) => {
      expect((await client.query('SELECT hash FROM public.importacoes_produtos')).rows).toHaveLength(1);
    });
    await contexto(admin.user, a.filiais[1].id, async (client) => {
      expect((await client.query('SELECT hash FROM public.importacoes_produtos')).rows).toEqual([]);
    });
  });

  it('rejeita integralmente IDs de outra filial/tenant, duplicados e linhas inválidas com motivos neutros', async () => {
    const a = await tenant(); const b = await tenant();
    const admin = await session('ADMINISTRADOR', a.empresa.id);
    const outro = await database.produto.create({ data: { empresaId: b.empresa.id, filialId: b.filiais[0].id, categoriaId: b.categoria.id, nome: 'SEGREDO', controleEstoque: 'QUANTIDADE', precoVenda: '10' } });
    const base = url(a.empresa.id, a.filiais[0].id);
    const payload = { modo: 'DEFINIDO', csv: `id;nome;categoria;precoVenda;controleEstoque\n;Válido;Nova;10;QUANTIDADE\n${outro.id};Alterar;;10;\n${outro.id};Repetido;;10;\n;Inválido;Nova;abc;QUANTIDADE` };
    const r = await app.inject({ method: 'POST', url: base + '/importacao/confirmar', headers: admin.headers, payload });
    expect(r.json()).toMatchObject({ estado: 'REJEITADA', erros: [{ linha: 3, motivo: 'Produto não disponível nesta filial.' }, { linha: 4, motivo: 'ID inválido ou repetido no arquivo.' }, { linha: 5, motivo: 'Preço de venda inválido.' }] });
    expect(r.body).not.toContain('SEGREDO');
    expect(await database.categoria.count({ where: { nome: 'Nova' } })).toBe(0);
    expect(await database.produto.count()).toBe(1);
    expect(await database.eventoAuditoria.count({ where: { acao: 'CRIAR_PRODUTO' } })).toBe(0);
    const semSessao = await app.inject({ method: 'POST', url: base + '/importacao/previa', headers: { origin }, payload });
    expect(semSessao.statusCode).toBe(401);
    const outroTenant = await app.inject({ method: 'POST', url: url(b.empresa.id, b.filiais[0].id) + '/importacao/previa', headers: admin.headers, payload });
    expect(outroTenant.statusCode).toBe(403);
    const inativa = await app.inject({ method: 'POST', url: url(a.empresa.id, a.filiais[2].id) + '/importacao/previa', headers: admin.headers, payload });
    expect(inativa.statusCode).toBe(403);
  });

  it('mapeia CSV livre e impede criação de categoria pelo operacional', async () => {
    const a = await tenant();
    const op = await session('OPERACIONAL', a.empresa.id, a.filiais[0].id);
    const endpoint = url(a.empresa.id, a.filiais[0].id) + '/importacao/previa';
    const payload = { modo: 'LIVRE', csv: 'Descrição,Grupo,Valor,Controle\nCapa,Nova,10,QUANTIDADE' };
    const headers = await app.inject({ method: 'POST', url: endpoint, headers: op.headers, payload });
    expect(headers.json()).toMatchObject({ estado: 'MAPEAR', cabecalhos: ['Descrição', 'Grupo', 'Valor', 'Controle'] });
    const mapa = { nome: 'Descrição', categoria: 'Grupo', precoVenda: 'Valor', controleEstoque: 'Controle' };
    const rejeitada = await app.inject({ method: 'POST', url: endpoint, headers: op.headers, payload: { ...payload, mapa } });
    expect(rejeitada.json()).toMatchObject({ estado: 'REJEITADA', erros: [{ linha: 2, motivo: 'Categoria inexistente. Somente administradores podem criá-la.' }] });
    const valida = await app.inject({ method: 'POST', url: endpoint, headers: op.headers, payload: { ...payload, csv: payload.csv.replace('Nova', 'Aparelhos'), mapa } });
    expect(valida.json().estado).toBe('PREVIA');
  });

  it('revalida a prévia e não sobrescreve edição concorrente', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await database.produto.create({ data: { empresaId: a.empresa.id, filialId: a.filiais[0].id, categoriaId: a.categoria.id, nome: 'Antes', controleEstoque: 'QUANTIDADE', precoVenda: '10' } });
    const base = url(a.empresa.id, a.filiais[0].id) + '/importacao';
    const payload = { modo: 'DEFINIDO', csv: `id;nome\n${p.id};Depois` };
    const previa = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload });
    expect(previa.json().estado).toBe('PREVIA');
    await database.produto.update({ where: { id: p.id }, data: { nome: 'Concorrente' } });
    const r = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: { ...payload, revisao: previa.json().revisao } });
    expect(r.json().estado).toBe('REJEITADA');
    expect((await database.produto.findUniqueOrThrow({ where: { id: p.id } })).nome).toBe('Concorrente');
  });

  it('rollback inclui produtos, categorias, auditoria e recibo quando a auditoria falha', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id) + '/importacao';
    const payload = { modo: 'DEFINIDO', csv: 'nome;categoria;precoVenda;controleEstoque\nCapa;Nova;10;QUANTIDADE' };
    const previa = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload });
    await pool.query(`CREATE FUNCTION public.korus_test_importacao_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'CRIAR_PRODUTO' THEN RAISE EXCEPTION 'audit failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER korus_test_importacao_fail BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.korus_test_importacao_fail()');
    try {
      const r = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: { ...payload, revisao: previa.json().revisao } });
      expect(r.statusCode).toBe(500);
      expect(await database.produto.count()).toBe(0);
      expect(await database.categoria.count({ where: { nome: 'Nova' } })).toBe(0);
      expect((await pool.query('SELECT hash FROM public.importacoes_produtos')).rows).toEqual([]);
      expect(await database.eventoAuditoria.count({ where: { acao: 'CRIAR_CATEGORIA' } })).toBe(0);
    } finally {
      await pool.query('DROP TRIGGER korus_test_importacao_fail ON public.eventos_auditoria');
      await pool.query('DROP FUNCTION public.korus_test_importacao_fail()');
    }
  });

  it('exporta conteúdo de fórmula como texto e reimporta sem executar', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const p = await database.produto.create({ data: { empresaId: a.empresa.id, filialId: a.filiais[0].id, categoriaId: a.categoria.id, nome: '=1+1', controleEstoque: 'QUANTIDADE', precoVenda: '10' } });
    const base = url(a.empresa.id, a.filiais[0].id);
    const r = await app.inject({ method: 'GET', url: base + '/exportar', headers: admin.headers });
    expect(r.body).toContain('"\'=1+1"');
    const previa = await app.inject({ method: 'POST', url: base + '/importacao/previa', headers: admin.headers, payload: { modo: 'DEFINIDO', csv: r.body } });
    expect(previa.json()).toMatchObject({ estado: 'PREVIA', linhas: [{ acao: 'ATUALIZAR', nome: '=1+1' }] });
    expect(previa.body).not.toContain('INTERNAL');
    expect(r.body).toContain(p.id);
  });

  it('confirma o limite de 500 produtos em uma única transação', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id) + '/importacao';
    const payload = { modo: 'DEFINIDO', csv: 'nome;categoria;precoVenda;controleEstoque\n' + Array.from({ length: 500 }, (_, i) => `Produto ${i};Aparelhos;10;QUANTIDADE`).join('\n') };
    const previa = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload });
    expect(previa.json().estado).toBe('PREVIA');
    const r = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: { ...payload, revisao: previa.json().revisao } });
    expect(r.json()).toMatchObject({ estado: 'IMPORTADA', criados: 500, atualizados: 0 });
    expect(await database.produto.count()).toBe(500);
    expect(await database.eventoAuditoria.count({ where: { acao: 'CRIAR_PRODUTO' } })).toBe(500);
  }, 20_000);

  it('atualiza 500 produtos com vazios preservados, controle imutável e auditoria por registro', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const produtos = await database.produto.createManyAndReturn({ data: Array.from({ length: 500 }, (_, i) => ({
      empresaId: a.empresa.id, filialId: a.filiais[0].id, categoriaId: a.categoria.id,
      nome: `Antes ${i}`, marca: 'Preservada', controleEstoque: i % 2 ? 'UNIDADES' : 'QUANTIDADE', precoVenda: '10',
    })) });
    const base = url(a.empresa.id, a.filiais[0].id) + '/importacao';
    const payload = { modo: 'DEFINIDO', csv: 'id;nome;marca;precoVenda;precoCusto;condicao;categoria;codigoBarras\n' + produtos.map((p, i) => `${p.id};Depois ' ${i};;12,50;3,25;SEMINOVO;Categoria nova;${String(i).padStart(5, '0')}`).join('\n') };
    const previa = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload });
    expect(previa.json().estado).toBe('PREVIA');
    const r = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: { ...payload, revisao: previa.json().revisao } });
    expect(r.json()).toMatchObject({ estado: 'IMPORTADA', criados: 0, atualizados: 500 });
    expect(await database.produto.count({ where: { marca: 'Preservada', precoVenda: '12.50' } })).toBe(500);
    const categoria = await database.categoria.findFirstOrThrow({ where: { empresaId: a.empresa.id, nome: 'Categoria nova' } });
    expect(await database.produto.count({ where: { categoriaId: categoria.id, condicao: 'SEMINOVO', precoCusto: '3.25' } })).toBe(500);
    expect((await database.produto.findUniqueOrThrow({ where: { id: produtos[0]!.id } })).codigoBarras).toBe('00000');
    expect(await database.produto.count({ where: { controleEstoque: 'UNIDADES' } })).toBe(250);
    const eventos = await database.eventoAuditoria.findMany({ where: { acao: 'EDITAR_PRODUTO' } });
    expect(eventos).toHaveLength(500);
    for (const evento of eventos) expect(evento).toMatchObject({
      empresaId: a.empresa.id, filialId: a.filiais[0].id, atorUsuarioId: admin.user.id,
      antes: expect.objectContaining({ precoVenda: '10.00', marca: 'Preservada' }),
      depois: expect.objectContaining({ precoVenda: '12.50', marca: 'Preservada' }),
    });
  }, 20_000);

  it('importa 500 categorias novas sem confundir nomes que diferem apenas por caixa', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id) + '/importacao';
    const payload = { modo: 'DEFINIDO', csv: 'nome;categoria;precoVenda;controleEstoque\n' +
      Array.from({ length: 500 }, (_, i) => `Produto ${i};Grupo ${i};10;QUANTIDADE`).join('\n') };
    const previa = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload });
    expect(previa.json().novasCategorias).toHaveLength(500);
    const r = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: { ...payload, revisao: previa.json().revisao } });
    expect(r.json()).toMatchObject({ estado: 'IMPORTADA', criados: 500 });
    expect(await database.eventoAuditoria.count({ where: { acao: { in: ['CRIAR_CATEGORIA', 'CRIAR_PRODUTO'] } } })).toBe(1000);
    const mesmasCategorias = { modo: 'DEFINIDO', csv: 'nome;categoria;precoVenda;controleEstoque\nUm;GRUPO 0;10;QUANTIDADE\nDois;grupo 0;10;QUANTIDADE' };
    const repetida = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload: mesmasCategorias });
    expect(repetida.json()).toMatchObject({ estado: 'PREVIA', novasCategorias: [] });
  }, 20_000);

  it('reverte o lote completo quando um evento tardio da auditoria falha e permite retry', async () => {
    const a = await tenant(); const admin = await session('ADMINISTRADOR', a.empresa.id);
    const base = url(a.empresa.id, a.filiais[0].id) + '/importacao';
    const payload = { modo: 'DEFINIDO', csv: 'nome;categoria;precoVenda;controleEstoque\n' +
      Array.from({ length: 500 }, (_, i) => `Produto ${i};Nova;10;QUANTIDADE`).join('\n') };
    const previa = await app.inject({ method: 'POST', url: base + '/previa', headers: admin.headers, payload });
    const comando = { ...payload, revisao: previa.json().revisao };
    await pool.query(`CREATE FUNCTION public.korus_test_lote_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.depois->>'nome' = 'Produto 499' THEN RAISE EXCEPTION 'falha tardia sintética'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER korus_test_lote_fail BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.korus_test_lote_fail()');
    try {
      const r = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: comando });
      expect(r.statusCode).toBe(500);
      expect(await database.produto.count()).toBe(0);
      expect(await database.categoria.count({ where: { nome: 'Nova' } })).toBe(0);
      expect(await database.eventoAuditoria.count({ where: { acao: { in: ['CRIAR_CATEGORIA', 'CRIAR_PRODUTO'] } } })).toBe(0);
      expect((await pool.query('SELECT hash FROM public.importacoes_produtos')).rows).toEqual([]);
    } finally {
      await pool.query('DROP TRIGGER korus_test_lote_fail ON public.eventos_auditoria');
      await pool.query('DROP FUNCTION public.korus_test_lote_fail()');
    }
    const retry = await app.inject({ method: 'POST', url: base + '/confirmar', headers: admin.headers, payload: comando });
    expect(retry.json()).toMatchObject({ estado: 'IMPORTADA', criados: 500 });
  }, 20_000);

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
