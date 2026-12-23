import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';
import { prepararSemEntregaConcorrente, rastrearOperacoesDeTeste } from './persistence-lifecycle.js';
import { it as casoVitest, type TestContext } from 'vitest';
import type { InjectOptions } from 'fastify';
import { Readable } from 'node:stream';
import { setTimeout as esperar } from 'node:timers/promises';
import sharp from 'sharp';
import { AnexosRepository, type Escopo } from '../src/ordens-servico/anexos/anexos.repository.js';
import { hashToken } from '../src/auth/auth.service.js';
import { temaPadrao } from '../src/white-label/tema.js';
import { WhiteLabelStorage } from '../src/white-label/white-label.storage.js';
import { ObjectStorage } from '../src/infraestrutura/object-storage.js';
import { configurarAnexosHttp } from '../src/ordens-servico/anexos/anexos-http.js';
import { ReconciliadorAnexos } from '../src/ordens-servico/anexos/anexos.service.js';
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
import { sessaoInterna } from '../src/database/transaction-executors.js';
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
  let sinalCaso: AbortSignal;
  const operacoes = rastrearOperacoesDeTeste();

  function executarCaso({ signal }: TestContext, executar: () => Promise<void>) {
    sinalCaso = signal;
    return operacoes.acompanhar(Promise.resolve().then(executar));
  }

  const it = Object.assign(
    (nome: string, executar: () => Promise<void>, timeout?: number) =>
      casoVitest(nome, (contexto) => executarCaso(contexto, executar), timeout),
    {
      each: <T>(casos: readonly T[]) =>
        (nome: string, executar: (caso: T) => Promise<void>, timeout?: number) =>
          casoVitest.for(casos)(nome, { timeout }, (caso, contexto) =>
            executarCaso(contexto, () => executar(caso))),
    },
  );
  const objetos = new Map<string,Buffer>();
  const storage = {
    enabled: true,
    putObject: vi.fn(async (key:string,bytes:Buffer)=>{ objetos.set(key,Buffer.from(bytes)); return "versao-teste"; }),
    getObject: vi.fn(async (key:string)=>Readable.from([objetos.get(key)!])),
    headObject: vi.fn(async (key:string)=>objetos.get(key)?.length??null),
    deleteObject: vi.fn(async (key:string)=>{ objetos.delete(key); }),
  };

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
      .overrideProvider(ObjectStorage).useValue(storage)
      .overrideProvider(WhiteLabelStorage).useValue({
        configurado: false,
        ler: async () => Readable.from([await sharp({
          create: { width: 32, height: 32, channels: 3, background: 'green' },
        }).png().toBuffer()]),
      })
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
    await configurarAnexosHttp(app);
    await app.init();
  });

  beforeEach(({ signal }) =>
    operacoes.prepararProximoCaso(signal, () =>
      prepararSemEntregaConcorrente(app, async () => {
        signal.throwIfAborted();
        objetos.clear();
        await limparBancoDePersistencia(database);
      }),
    ),
  );

  afterEach(() => operacoes.aguardar());

  afterAll(async () => {
    await operacoes.aguardar();
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  function requisitar(opcoes: InjectOptions) {
    sinalCaso.throwIfAborted();
    return operacoes.acompanhar(app.inject(opcoes));
  }

  async function tenant() {
    return database.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: cadastroPersistidoParaTeste(),
      });
      await tx.empresaModulo.update({
        where: { empresaId_codigo: { empresaId: empresa.id, codigo: 'ORDENS_SERVICO' } },
        data: { habilitado: true },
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
    const response = await requisitar({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha: 'senha-de-teste' },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find((c) => c.name === 'korus_session');
    if (!cookie) throw new Error('Cookie obrigatório.');
    const { id: sessaoId } = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(cookie.value) },
      select: { id: true },
    });
    return {
      user,
      sessaoId,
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
    return requisitar({ method: 'POST', url: target, headers, payload });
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

  it('reservas #66: 15 vagas sob corrida, expiração, revalidação e RLS com o papel runtime', async () => {
    const { ctx, run, dados, admin } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    const context: FilialAuthorizationContext = {
      [sessaoInterna]: admin.sessaoId,
      scope: 'FILIAL',
      access: 'READ_WRITE',
      perfil: 'ADMINISTRADOR',
      usuarioId: ctx.usuarioId,
      empresaId: ctx.empresaId as FilialAuthorizationContext['empresaId'],
      filialId: ctx.filialId as FilialAuthorizationContext['filialId'],
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    };
    const s: Escopo = {
      osId,
      context,
      sessaoHash: hashToken(admin.headers.cookie.split('=')[1]),
    };
    const repo = app.get(AnexosRepository);
    const dadosAnexo = () => ({
      chaveIdempotencia: randomUUID(),
      etapa: 'ENTREGA',
      checklistId: null,
      custodiaId: null,
      custodiaTerceiroId: null,
      mimeOriginal: 'application/pdf',
      mime: 'application/pdf',
      sha: 'a'.repeat(64),
      shaOriginal: 'b'.repeat(64),
      tamanho: 100,
      tamanhoOriginal: 100,
      largura: null,
      altura: null,
      compressaoComPerdas: false,
    });
    for (let i = 0; i < 14; i++) await repo.reservar(s, dadosAnexo());
    const ultimo = await Promise.allSettled([
      repo.reservar(s, dadosAnexo()),
      repo.reservar(s, dadosAnexo()),
    ]);
    expect(ultimo.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const filas = await database.ordemServicoAnexo.findMany({ where: { osId } });
    expect(new Set(filas.map((x) => x.vaga)).size).toBe(15);
    const id = filas[0].id;
    await repo.ativar(s, id, 'versao-teste');
    await repo.excluir(s, id, 'Arquivo de teste');
    await app.get(ReconciliadorAnexos).executar();
    expect((await database.ordemServicoAnexo.findUniqueOrThrow({where:{id}})).estado).toBe('PENDENTE_EXCLUSAO');
    await database.ordemServicoAnexo.update({where:{id},data:{revisarEm:new Date(0)}});
    await expect(repo.reservar(s, dadosAnexo())).rejects.toThrow();
    await app.get(ReconciliadorAnexos).executar();
    await expect(repo.reservar(s, dadosAnexo())).resolves.toMatchObject({
      nova: true,
    });
    await database.ordemServicoAnexo.update({
      where: { id: filas[1].id },
      data: { revisarEm: new Date(0) },
    });
    await app.get(ReconciliadorAnexos).executar();
    expect(
      await database.ordemServicoAnexo.findUnique({ where: { id: filas[1].id } }),
    ).toMatchObject({ estado: 'FALHA_UPLOAD' });
    await expect(repo.ativar(s, filas[1].id, 'versao-teste')).rejects.toThrow();
    objetos.set(filas[1].objectKey,Buffer.from('PUT tardio sintetico'));
    await database.ordemServicoAnexo.update({where:{id:filas[1].id},data:{revisarEm:new Date(0)}});
    await app.get(ReconciliadorAnexos).executar();
    expect((await database.ordemServicoAnexo.findUniqueOrThrow({where:{id:filas[1].id}})).revisarEm).toBeNull();
    expect(objetos.has(filas[1].objectKey)).toBe(false);
    const operacoes=storage.deleteObject.mock.calls.length;
    await app.get(ReconciliadorAnexos).executar();
    expect(storage.deleteObject.mock.calls).toHaveLength(operacoes);
    const other = await session(
      'OPERACIONAL',
      ctx.empresaId,
      dados.filiais[1].id,
    );
    const rows = await withRuntimeContext(
      ctx.empresaId,
      dados.filiais[1].id,
      other.user.id,
      (c) => c.query('SELECT id FROM ordens_servico_anexos'),
      'OPERACIONAL',
    );
    expect(rows.rowCount).toBe(0);
    const role = await runtime.query(
      "SELECT current_user,rolsuper,rolbypassrls,relforcerowsecurity FROM pg_roles,pg_class WHERE rolname=current_user AND relname='ordens_servico_anexos'",
    );
    expect(role.rows[0]).toEqual({
      current_user: 'korus_runtime',
      rolsuper: false,
      rolbypassrls: false,
      relforcerowsecurity: true,
    });
    await requisitar({
      method: 'POST',
      url: '/auth/logout',
      headers: admin.headers,
    });
    await expect(repo.ativar(s, filas[2].id, 'versao-teste')).rejects.toThrow();
    expect(
      await database.ordemServicoAnexo.findUnique({ where: { id: filas[2].id } }),
    ).toMatchObject({ estado: 'PENDENTE_UPLOAD' });
  });

  it('anexos #66: upload autenticado, leitura de colega, isolamento e remoção recuperável', async () => {
    const { ctx, run, dados, admin } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    const base = url(ctx.empresaId, ctx.filialId) + '/' + osId + '/anexos';
    const colega = await session('OPERACIONAL', ctx.empresaId, ctx.filialId);
    const outra = await session(
      'OPERACIONAL',
      ctx.empresaId,
      dados.filiais[1].id,
    );
    const superAdmin = await session('SUPER_ADMIN', null);
    const empresaExterna = await tenant();
    const usuarioExterno = await session('ADMINISTRADOR', empresaExterna.empresa.id);
    const anexoForaDoEscopo = `${url(empresaExterna.empresa.id, empresaExterna.filiais[0].id)}/${osId}/anexos`;
    expect((await requisitar({ url: base, headers: usuarioExterno.headers })).statusCode).toBe(403);
    expect((await requisitar({ url: anexoForaDoEscopo, headers: usuarioExterno.headers })).statusCode).toBe(404);
    const arquivo = await sharp({
      create: { width: 8, height: 6, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    let key = randomUUID();
    async function upload(
      headers: Record<string, string>,
      extras: Record<string, string> = {},
      nome = 'teste.png',
      content = arquivo,
      type = 'image/png',
    ) {
      const form = new FormData();
      form.set('etapa', 'RECEPCAO');
      form.set('chaveIdempotencia', key);
      for (const [k, v] of Object.entries(extras)) form.set(k, v);
      form.set('arquivo', new Blob([new Uint8Array(content)], { type }), nome);
      const request = new Response(form);
      const payload = Buffer.from(await request.arrayBuffer());
      return requisitar({
        method: 'POST',
        url: base,
        headers: {
          ...headers,
          'content-type': request.headers.get('content-type')!,
          'content-length': String(payload.length),
        },
        payload,
      });
    }
    expect(
      (await upload({ ...admin.headers, origin: 'https://invalida.example' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await upload(admin.headers, { checklistId: randomUUID() })).statusCode,
    ).toBe(400);
    expect((await upload(admin.headers, {}, 'teste.pdf')).statusCode).toBe(400);
    expect(
      (await upload(admin.headers, { custodiaId: randomUUID() })).statusCode,
    ).toBe(400);
    expect(
      (await upload(admin.headers, { objectKey: 'arquivo.pdf' })).statusCode,
    ).toBe(400);
    const inativa =
      url(ctx.empresaId, dados.filiais[2].id) + '/' + osId + '/anexos';
    expect([403, 404]).toContain(
      (await requisitar({ url: inativa, headers: admin.headers })).statusCode,
    );
    const consolidado =
      '/empresas/' + ctx.empresaId + '/ordens-servico/' + osId + '/anexos';
    expect(
      (
        await requisitar({
          method: 'POST',
          url: consolidado,
          headers: admin.headers,
        })
      ).statusCode,
    ).toBe(404);
    const envio = await upload(admin.headers);
    expect(envio.statusCode).toBe(201);
    storage.enabled = false;
    try {
      expect((await requisitar({ url: base, headers: admin.headers })).statusCode).toBe(503);
    } finally {
      storage.enabled = true;
    }
    expect(envio.json()).not.toHaveProperty('objectKey');
    const id = envio.json().id;
    expect((await upload(admin.headers)).json().id).toBe(id);
    const view = base + '/' + id + '/visualizar';
    const leitura = await requisitar({ url: view, headers: colega.headers });
    expect(leitura.statusCode).toBe(200);
    expect(leitura.headers['cache-control']).toContain('no-store');
    expect(leitura.rawPayload).toEqual([...objetos.values()].at(-1));
    for (const headers of [outra.headers, superAdmin.headers, {}]) {
      expect([401, 403, 404]).toContain(
        (await requisitar({ url: view, headers })).statusCode,
      );
    }
    const logout = await session('OPERACIONAL', ctx.empresaId, ctx.filialId);
    await requisitar({
      method: 'POST',
      url: '/auth/logout',
      headers: logout.headers,
    });
    expect(
      (await requisitar({ url: view, headers: logout.headers })).statusCode,
    ).toBe(401);
    const bloqueado = await session('OPERACIONAL', ctx.empresaId, ctx.filialId);
    await database.usuario.update({
      where: { id: bloqueado.user.id },
      data: { estado: 'BLOQUEADA' },
    });
    expect([401, 403]).toContain(
      (await requisitar({ url: view, headers: bloqueado.headers })).statusCode,
    );
    const segundo = await tenant();
    const outro = await session('ADMINISTRADOR', segundo.empresa.id);
    expect(
      (
        await requisitar({
          url:
            url(segundo.empresa.id, segundo.filiais[0].id) +
            '/' +
            osId +
            '/anexos',
          headers: outro.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await requisitar({
          url: view,
          headers: { ...colega.headers, range: 'bytes=0-5' },
        })
      ).statusCode,
    ).toBe(416);
    expect(
      (
        await requisitar({
          method: 'DELETE',
          url: base + '/' + id,
          headers: colega.headers,
          payload: { justificativa: ' ' },
        })
      ).statusCode,
    ).toBe(400);
    const apagar = () =>
      requisitar({
        method: 'DELETE',
        url: base + '/' + id,
        headers: colega.headers,
        payload: { justificativa: 'Arquivo de teste duplicado' },
      });
    expect((await alterarOs(superAdmin, ctx.empresaId, '1', false)).statusCode).toBe(200);
    const limitado = await session('OPERACIONAL', ctx.empresaId, ctx.filialId);
    const leiturasAntes = storage.getObject.mock.calls.length;
    for (const destino of [
      view, base, `${url(ctx.empresaId, ctx.filialId)}/${randomUUID()}/anexos`,
    ]) {
      const negado = await requisitar({ url: destino, headers: limitado.headers });
      expect(negado.statusCode, negado.body).toBe(403);
      expect(negado.json().code).toBe('MODULE_DISABLED');
    }
    expect(storage.getObject.mock.calls.length).toBe(leiturasAntes);
    storage.deleteObject.mockRejectedValueOnce(new Error('falha simulada'));
    expect((await apagar()).statusCode).toBe(202);
    expect(
      (await requisitar({ url: view, headers: admin.headers })).statusCode,
    ).toBe(404);
    await database.ordemServicoAnexo.update({where:{id},data:{revisarEm:new Date(0)}});
    await app.get(ReconciliadorAnexos).executar();
    expect((await apagar()).json()).toEqual({ estado: 'EXCLUIDO' });
    expect(
      await database.ordemServicoAnexo.findUnique({ where: { id } }),
    ).toMatchObject({ estado: 'EXCLUIDO', excluidoPor: colega.user.id });
    expect(
      await database.eventoAuditoria.count({
        where: { entidadeId: id, acao: 'ANEXO_EXCLUIDO' },
      }),
    ).toBe(1);
    expect(objetos.size).toBe(0);
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const doc = Buffer.from(await pdf.save()),
      offset = doc.lastIndexOf('startxref');
    const exact = Buffer.concat([
      doc.subarray(0, offset),
      Buffer.alloc(10_000_000 - doc.length, 32),
      doc.subarray(offset),
    ]);
    key = randomUUID();
    expect(
      (
        await upload(
          admin.headers,
          {},
          'longo.pdf',
          Buffer.concat([exact, Buffer.of(32)]),
          'application/pdf',
        )
      ).statusCode,
    ).toBe(413);
    const accepted = await upload(
      admin.headers,
      {},
      'limite.pdf',
      exact,
      'application/pdf',
    );
    expect(accepted.statusCode).toBe(201);
    const pdfId = accepted.json().id;
    const gets=storage.getObject.mock.calls.length;
    expect((await requisitar({method:'HEAD',url:base+'/'+pdfId+'/download',headers:admin.headers})).statusCode).toBe(405);
    expect((await requisitar({url:base+'/'+pdfId+'/visualizar',headers:admin.headers})).statusCode).toBe(400);
    expect(storage.getObject.mock.calls).toHaveLength(gets);
    const download = await requisitar({
      url: base + '/' + pdfId + '/download',
      headers: admin.headers,
    });
    expect(download.rawPayload.equals(exact)).toBe(true);
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(
      (
        await requisitar({
          method: 'DELETE',
          url: base + '/' + pdfId,
          headers: admin.headers,
          payload: { justificativa: 'Fim do ensaio' },
        })
      ).statusCode,
    ).toBe(200);
    const usuarioEmpresa = await session(
      'OPERACIONAL',
      ctx.empresaId,
      ctx.filialId,
    );
    await database.empresa.update({
      where: { id: ctx.empresaId },
      data: { status: 'BLOQUEADA' },
    });
    expect([401, 403]).toContain(
      (await requisitar({ url: base, headers: usuarioEmpresa.headers }))
        .statusCode,
    );
    await database.empresa.update({
      where: { id: ctx.empresaId },
      data: { status: 'ATIVA' },
    });
  }, 30000);

  it('anexos #66: falha no storage e rollback de auditoria deixam reservas recuperáveis', async () => {
    const { ctx, run, admin } = await sqlContext();
    const osId = await run((c) => inserirRecepcaoSql(c, ctx));
    const base = url(ctx.empresaId, ctx.filialId) + '/' + osId + '/anexos';
    const png = await sharp({
      create: { width: 4, height: 3, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    async function enviar() {
      const form = new FormData();
      form.set('etapa', 'DIAGNOSTICO');
      form.set('chaveIdempotencia', randomUUID());
      form.set(
        'arquivo',
        new Blob([new Uint8Array(png)], { type: 'image/png' }),
        'evidencia.png',
      );
      const req = new Response(form),
        payload = Buffer.from(await req.arrayBuffer());
      return requisitar({
        method: 'POST',
        url: base,
        headers: {
          ...admin.headers,
          'content-type': req.headers.get('content-type')!,
          'content-length': String(payload.length),
        },
        payload,
      });
    }
    storage.putObject.mockRejectedValueOnce(new Error('storage indisponível'));
    expect((await enviar()).statusCode).toBeGreaterThanOrEqual(500);
    const trigger = 'anexo_auditoria_teste';
    await database.$executeRawUnsafe(
      'CREATE FUNCTION ' +
        trigger +
        "() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao='ANEXO_ADICIONADO' THEN RAISE EXCEPTION 'Falha controlada'; END IF; RETURN NEW; END $$",
    );
    try {
      await database.$executeRawUnsafe(
        'CREATE TRIGGER ' +
          trigger +
          ' BEFORE INSERT ON eventos_auditoria FOR EACH ROW EXECUTE FUNCTION ' +
          trigger +
          '()',
      );
      expect((await enviar()).statusCode).toBeGreaterThanOrEqual(500);
      expect(
        await database.ordemServicoAnexo.count({
          where: { osId, estado: 'ATIVO' },
        }),
      ).toBe(0);
      expect(objetos.size).toBe(1);
    } finally {
      await database.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS ' + trigger + ' ON eventos_auditoria',
      );
      await database.$executeRawUnsafe('DROP FUNCTION ' + trigger + '()');
    }
    await database.ordemServicoAnexo.updateMany({where:{osId,estado:'LIMPANDO_UPLOAD'},data:{revisarEm:new Date(0)}});
    await app.get(ReconciliadorAnexos).executar();
    expect(
      await database.ordemServicoAnexo.count({
        where: { osId, estado: 'FALHA_UPLOAD' },
      }),
    ).toBe(2);
    expect(objetos.size).toBe(0);
  });

  it('anexos #66: SQL adversarial, encerramento concorrente e exclusão excepcional', async () => {
    const {ctx,run,admin}=await sqlContext();
    const osId=await run(c=>inserirRecepcaoSql(c,ctx));
    const repo=app.get(AnexosRepository);
    const scope:Escopo={osId,sessaoHash:hashToken(admin.headers.cookie.split('=')[1]),context:{
      [sessaoInterna]: admin.sessaoId,
      scope:'FILIAL',access:'READ_WRITE',perfil:'ADMINISTRADOR',usuarioId:ctx.usuarioId,
      empresaId:ctx.empresaId as FilialAuthorizationContext['empresaId'],filialId:ctx.filialId as FilialAuthorizationContext['filialId'],
      state:{usuario:'ATIVA',empresa:'ATIVA',filial:'ATIVA'}}};
    const dados={chaveIdempotencia:randomUUID(),etapa:'RECEPCAO',checklistId:null,custodiaId:null,custodiaTerceiroId:null,
      mimeOriginal:'image/png',mime:'image/png',sha:'a'.repeat(64),shaOriginal:'b'.repeat(64),tamanho:3,tamanhoOriginal:3,
      largura:1,altura:1,compressaoComPerdas:false};
    const {item}=await repo.reservar(scope,dados);
    await expect(run(c=>c.query("UPDATE ordens_servico_anexos SET estado='ATIVO',etag='falso' WHERE id=$1",[item.id]))).rejects.toMatchObject({code:'23514'});
    await expect(run(c=>c.query("UPDATE ordens_servico_anexos SET autor_id=$1 WHERE id=$2",[randomUUID(),item.id]))).rejects.toMatchObject({code:'42501'});
    const outro=await tenant(); const estranho=await session('ADMINISTRADOR',outro.empresa.id);
    await expect(run(c=>c.query(`INSERT INTO ordens_servico_anexos
      (id,empresa_id,filial_id,os_id,etapa,autor_id,chave_idempotencia,vaga,mime_original,mime,tamanho_original,tamanho,sha_original,sha,largura,altura,object_key)
      SELECT $1::uuid,empresa_id,filial_id,os_id,etapa,$2::uuid,$3::uuid,2,mime_original,mime,tamanho_original,tamanho,sha_original,sha,largura,altura,replace(object_key,id::text,($1::uuid)::text)
      FROM ordens_servico_anexos WHERE id=$4`,[randomUUID(),estranho.user.id,randomUUID(),item.id]))).rejects.toMatchObject({code:'23514'});
    await repo.ativar(scope,item.id,'versao-teste'); objetos.set(item.objectKey,Buffer.from('123'));
    await expect(run(c=>c.query("UPDATE ordens_servico_anexos SET etag='adulterado',estado='PENDENTE_EXCLUSAO',excluido_por=$1,justificativa='teste' WHERE id=$2",[ctx.usuarioId,item.id]))).rejects.toMatchObject({code:'23514'});
    const pendente=await repo.reservar(scope,{...dados,chaveIdempotencia:randomUUID()});
    await run(c=>inserirPropostaSql(c,ctx,osId));
    const decisao=await post(admin.headers,url(ctx.empresaId,ctx.filialId)+'/'+osId+'/decisoes/presencial',{chaveIdempotencia:randomUUID(),numeroVersao:1,tipo:'RECUSADA',clienteIdentificacao:'Cliente sintético',referenciaManifestacao:'Recusa sintética'});
    expect(decisao.statusCode,decisao.body).toBe(201);
    // A different connection holds the OS lock while the upload attempts activation.
    const encerramento=await pool.connect(); await encerramento.query('BEGIN');
    try {
      await encerramento.query("UPDATE ordens_servico SET situacao='ENCERRADA',motivo_encerramento='ORCAMENTO_RECUSADO' WHERE id=$1",[osId]);
      const ativacao=repo.ativar(scope,pendente.item.id,'versao-teste');
      const rejeitada=expect(ativacao).rejects.toThrow();
      await encerramento.query('COMMIT'); await rejeitada;
    } finally { await encerramento.query('ROLLBACK'); encerramento.release(); }
    await expect(repo.reservar(scope,{...dados,chaveIdempotencia:randomUUID()})).rejects.toThrow();
    const op=await session('OPERACIONAL',ctx.empresaId,ctx.filialId);
    const base=url(ctx.empresaId,ctx.filialId)+'/'+osId+'/anexos';
    expect((await requisitar({url:base,headers:op.headers})).statusCode).toBe(200);
    expect((await requisitar({url:base+'/'+item.id+'/visualizar',headers:op.headers})).statusCode).toBe(200);
    expect((await requisitar({url:base+'/'+item.id+'/download',headers:op.headers})).statusCode).toBe(200);
    expect(await database.eventoAuditoria.count({where:{entidadeId:item.id,acao:'ANEXO_VISUALIZACAO'}})).toBe(0);
    expect(await database.eventoAuditoria.count({where:{entidadeId:item.id,acao:'ANEXO_DOWNLOAD'}})).toBe(1);
    expect((await requisitar({method:'DELETE',url:base+'/'+item.id,headers:op.headers,payload:{justificativa:'teste'}})).statusCode).toBe(403);
    await repo.excluir(scope,item.id,'Exclusão excepcional sintética');
    await expect(run(c=>c.query("UPDATE ordens_servico_anexos SET justificativa='adulterada',estado='EXCLUIDO',excluido_em=now() WHERE id=$1",[item.id]))).rejects.toMatchObject({code:'23514'});
    await repo.finalizar(scope,item.id);
    await expect(run(c=>c.query("UPDATE ordens_servico_anexos SET estado='ATIVO',excluido_por=NULL,justificativa=NULL,excluido_em=NULL WHERE id=$1",[item.id]))).rejects.toMatchObject({code:'23514'});
  });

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
      'ordens_servico_pecas_utilizadas',
      'ordens_servico_pecas_estornos',
      'ordens_servico_pecas_conferencias',
      'ordens_servico_eventos_financeiros',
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
      'korus_os_bloquear_para_recebimento',
      'korus_os_consultar_link',
      'korus_os_consultar_link_com_marca',
      'korus_os_decidir_link',
      'korus_os_decidir_presencial',
      'korus_os_emitir_link',
      'korus_os_estado_financeiro',
      'korus_os_links_revogados_publicacao',
      'korus_os_revogar_link',
      'korus_os_taxa_no_instante',
    ].sort());
    await expect(runtime.query('SELECT public.korus_os_bloquear_para_recebimento($1,$2,$3)',
      [randomUUID(), randomUUID(), randomUUID()])).rejects.toMatchObject({ code: '42501' });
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

  it('SQL adversarial: uso de peça e auditoria exigem movimento e registro na mesma transação', async () => {
    const f = await prepararPeca(5);
    const entrada = await database.movimentoEstoque.findFirstOrThrow({
      where: { produtoId: f.produto.id, tipo: 'ENTRADA' },
    });
    const usoId = randomUUID();
    const chave = randomUUID();
    await expect(
      withRuntimeContext(
        f.dados.empresa.id,
        f.dados.filiais[0].id,
        f.admin.user.id,
        (client) =>
          client.query(
            `INSERT INTO public.ordens_servico_pecas_utilizadas
             (id, empresa_id, filial_id, os_id, proposta_id, numero_versao,
              produto_id, local_id, quantidade, unidades_ids,
              movimento_estoque_id, chave_idempotencia, hash_conteudo,
              ator_usuario_id, ocorrido_em)
             VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 1,
               $6::uuid, $7::uuid, 1, '{}', $8::uuid, $9::uuid,
               repeat('d', 64), $10::uuid, $11)`,
            [
              usoId,
              f.dados.empresa.id,
              f.dados.filiais[0].id,
              f.osId,
              f.propostaId,
              f.produto.id,
              f.local.id,
              entrada.id,
              chave,
              f.admin.user.id,
              entrada.ocorridoEm,
            ],
          ),
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      withRuntimeContext(
        f.dados.empresa.id,
        f.dados.filiais[0].id,
        f.admin.user.id,
        (client) =>
          client.query(
            `INSERT INTO public.eventos_auditoria
             (id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id,
              resultado, escopo, empresa_id, filial_id, antes, depois)
             VALUES ($1::uuid, 'USUARIO', $2::uuid, 'CONSUMIR_PECA_OS',
               'ORDEM_SERVICO_PECA', $3::uuid, 'SUCESSO', 'OPERACIONAL',
               $4::uuid, $5::uuid, '{}'::jsonb, '{}'::jsonb)`,
            [
              randomUUID(),
              f.admin.user.id,
              randomUUID(),
              f.dados.empresa.id,
              f.dados.filiais[0].id,
            ],
          ),
      ),
    ).rejects.toMatchObject({ code: '23514' });

    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: 'ORDEM_SERVICO_PECA' },
      }),
    ).toBe(0);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(0);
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
        responsavelUsuarioId: admin.user.id,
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

  it('operacional sem atribuição publica proposta, mas não inicia diagnóstico', async () => {
    const dados = await tenant();
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(operacional.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id;

    const diagnosticoNegado = await post(
      operacional.headers,
      `${target}/${osId}/diagnostico/iniciar`,
      {},
    );
    expect(diagnosticoNegado.statusCode).toBe(403);

    const permitida = await post(
      operacional.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(permitida.statusCode, permitida.body).toBe(201);
    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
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
    const reatribuida = await post(
      admin.headers,
      `${target}/${osId}/tecnico`,
      { usuarioId: naoAtribuido.user.id },
    );
    expect(reatribuida.statusCode, reatribuida.body).toBe(201);
    const auditorias = await database.eventoAuditoria.findMany({
      where: { entidade: 'ORDEM_SERVICO_TECNICO', entidadeId: osId,
        acao: 'ATRIBUIR_TECNICO_OS' },
      orderBy: { ocorridoEm: 'asc' },
    });
    expect(auditorias).toHaveLength(2);
    expect(auditorias[1]).toMatchObject({
      antes: { tecnicoUsuarioId: tecnico.user.id },
      depois: { tecnicoUsuarioId: naoAtribuido.user.id },
    });
    const antigoNaoExecuta = await post(
      tecnico.headers,
      `${target}/${osId}/execucao/iniciar`,
      {},
    );
    expect(antigoNaoExecuta.statusCode).toBe(403);
  });

  it('transferência de técnico preserva atribuição histórica e revoga sua execução na filial antiga', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const tecnico = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    await database.usuarioFilialHistorico.create({
      data: {
        usuarioId: tecnico.user.id,
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
      },
    });
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, base, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const atribuida = await post(admin.headers, `${base}/${osId}/tecnico`, {
      usuarioId: tecnico.user.id,
    });
    expect(atribuida.statusCode, atribuida.body).toBe(201);

    const transferida = await post(
      admin.headers,
      `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/usuarios/${tecnico.user.id}/transferencia`,
      { filialDestinoId: dados.filiais[1].id },
    );
    expect(transferida.statusCode, transferida.body).toBe(200);
    expect(transferida.json().filialId).toBe(dados.filiais[1].id);
    const os = await database.ordemServico.findUniqueOrThrow({
      where: { id: osId },
    });
    expect(os.tecnicoUsuarioId).toBe(tecnico.user.id);
    expect(
      await database.usuarioFilialHistorico.count({
        where: { usuarioId: tecnico.user.id },
      }),
    ).toBe(2);
    const execucaoAntiga = await post(
      tecnico.headers,
      `${base}/${osId}/diagnostico/iniciar`,
      {},
    );
    expect(execucaoAntiga.statusCode).toBe(401);
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('RECEBIDA');
  });

  it('operacional da filial publica v1 e v2 sem atribuição técnica, mantendo execução restrita', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session('OPERACIONAL', dados.empresa.id, dados.filiais[0].id);
    const tecnico = await session('OPERACIONAL', dados.empresa.id, dados.filiais[0].id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    await post(admin.headers, `${target}/${osId}/tecnico`, {
      usuarioId: tecnico.user.id,
    }).then((response) => expect(response.statusCode, response.body).toBe(201));

    const diagnosticoIndevido = await post(
      operacional.headers, `${target}/${osId}/diagnostico/iniciar`, {},
    );
    expect(diagnosticoIndevido.statusCode).toBe(403);

    const v1 = await post(operacional.headers, `${target}/${osId}/propostas`, orcamento());
    expect(v1.statusCode, v1.body).toBe(201);
    expect(v1.json().proposta.numeroVersao).toBe(1);
    const autorizacao = await post(admin.headers, `${target}/${osId}/decisoes/presencial`, {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      tipo: 'AUTORIZADA',
      clienteIdentificacao: 'João da Silva',
      referenciaManifestacao: 'Autorização presencial da proposta 1.',
    });
    expect(autorizacao.statusCode, autorizacao.body).toBe(201);

    const v2 = await post(operacional.headers, `${target}/${osId}/propostas`,
      orcamento({ diagnostico: 'Tela trincada e conector danificado.' }));
    expect(v2.statusCode, v2.body).toBe(201);
    expect(v2.json().proposta.numeroVersao).toBe(2);
    expect(v2.json().ordemServicoSituacao).toBe('AGUARDANDO_DECISAO');
    const execucaoIndevida = await post(
      operacional.headers, `${target}/${osId}/execucao/iniciar`, {},
    );
    expect(execucaoIndevida.statusCode).toBe(403);
  });

  it('terceirização exige proposta autorizada e registra saída/retorno com auditoria atômica', async () => {
    const prevista = { id: randomUUID(), escopo: 'Reparo da tela', prestadorAcordado: 'Oficina externa Alfa' };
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
      { observacao: 'Oficina externa Alfa', numeroVersao: 1, terceirizacaoId: prevista.id },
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
      orcamento({ terceirizacoes: [prevista] }),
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
      { observacao: nomePrestador, numeroVersao: 1, terceirizacaoId: prevista.id },
    );
    expect(saida.statusCode, saida.body).toBe(201);
    expect(saida.json().ordemServicoSituacao).toBe('EM_TERCEIRO');
    const saidaRepetida = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/saida-terceiro`,
      { observacao: nomePrestador, numeroVersao: 1, terceirizacaoId: prevista.id },
    );
    expect(saidaRepetida.statusCode).toBe(409);
    const filaExterna = await requisitar({
      method: 'GET',
      url: `${target}?situacao=EM_TERCEIRO`,
      headers: tecnico.headers,
    });
    expect(filaExterna.statusCode, filaExterna.body).toBe(200);
    expect(
      filaExterna.json().itens.map((ordem: { id: string }) => ordem.id),
    ).toContain(osId);

    await expect(withRuntimeContext(
      dados.empresa.id, dados.filiais[0].id, tecnico.user.id,
      (client) => client.query(
        `INSERT INTO public.ordens_servico_custodia_terceiros
         (id, empresa_id, filial_id, os_id, tipo, responsavel_usuario_id)
         VALUES ($1, $2, $3, $4, 'RETORNO_FILIAL', $5)`,
        [randomUUID(), dados.empresa.id, dados.filiais[0].id, osId, tecnico.user.id],
      ),
      'OPERACIONAL',
    )).rejects.toMatchObject({ code: '23514' });

    const semConferencia = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/retorno-filial`,
      {},
    );
    expect(semConferencia.statusCode).toBe(400);
    expect(await database.ordemServicoCustodiaTerceiroEvento.count({ where: { osId } })).toBe(1);

    const conferencia = 'Aparelho conferido: pessoa@empresa.test CPF 529.982.247-25 IMEI 490154203237518';
    const retorno = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/retorno-filial`,
      { observacao: conferencia },
    );
    expect(retorno.statusCode, retorno.body).toBe(201);
    expect(retorno.json().ordemServicoSituacao).toBe('EM_EXECUCAO');
    const retornoRepetido = await post(
      tecnico.headers,
      `${target}/${osId}/custodia/retorno-filial`,
      { observacao: conferencia },
    );
    expect(retornoRepetido.statusCode).toBe(409);
    const filaDepoisDoRetorno = await requisitar({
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
    const detalhe = await requisitar({
      method: 'GET',
      url: `${target}/${osId}`,
      headers: tecnico.headers,
    });
    expect(detalhe.statusCode, detalhe.body).toBe(200);
    expect(detalhe.json().custodia.map((evento: { tipo: string }) => evento.tipo))
      .toEqual(['RECEBIMENTO_FILIAL', 'SAIDA_TERCEIRO', 'RETORNO_FILIAL']);
    expect(detalhe.json().custodia[1].observacao).toBe(nomePrestador);
    expect(detalhe.json().custodia[2].observacao).toContain('Aparelho conferido');
    expect(detalhe.json().custodia.map((evento: { responsavelUsuarioId: string }) => evento.responsavelUsuarioId))
      .toEqual([admin.user.id, tecnico.user.id, tecnico.user.id]);
    for (const value of ['pessoa@empresa.test', '529.982.247-25', IMEI]) expect(JSON.stringify(detalhe.json().custodia)).not.toContain(value);
    expect((await database.ordemServicoCustodiaTerceiroEvento.findFirstOrThrow({ where: { osId, tipo: 'RETORNO_FILIAL' } })).observacao).toBe(conferencia);
    const colega = await session('OPERACIONAL', dados.empresa.id, dados.filiais[0].id);
    const historicoColega = await requisitar({ method: 'GET', url: `${target}/${osId}`, headers: colega.headers });
    expect(historicoColega.statusCode).toBe(200);
    expect(historicoColega.json().custodia).toEqual(detalhe.json().custodia);
    const consolidado = await requisitar({
      method: 'GET',
      url: `/empresas/${dados.empresa.id}/ordens-servico/${osId}`,
      headers: admin.headers,
    });
    expect(consolidado.statusCode, consolidado.body).toBe(200);
    expect(
      consolidado.json().custodia.map((evento: { tipo: string }) => evento.tipo),
    ).toEqual(['RECEBIMENTO_FILIAL', 'SAIDA_TERCEIRO', 'RETORNO_FILIAL']);
  });

  it('falha de auditoria reverte saída para terceiro e transição da OS', async () => {
    const prevista = { id: randomUUID(), escopo: 'Reparo da tela', prestadorAcordado: 'Oficina externa Alfa' };
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, target, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osId = criada.json().ordemServico.id as string;
    const proposta = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento({ terceirizacoes: [prevista] }),
    );
    expect(proposta.statusCode, proposta.body).toBe(201);
    const autorizada = await post(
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
    expect(autorizada.statusCode, autorizada.body).toBe(201);

    let mutacaoCompleta = false;
    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filiais[0].id,
        admin.user.id,
        async (client) => {
          await client.query(
            `INSERT INTO public.ordens_servico_custodia_terceiros
              (id, empresa_id, filial_id, os_id, tipo, responsavel_usuario_id, observacao, numero_versao, terceirizacao_id)
             VALUES ($1, $2, $3, $4, 'SAIDA_TERCEIRO', $5, $6, 1, $7)`,
            [randomUUID(), dados.empresa.id, dados.filiais[0].id,
              osId, admin.user.id, 'Oficina externa Alfa', prevista.id],
          );
          await client.query(
            `UPDATE public.ordens_servico SET situacao = 'EM_TERCEIRO'
             WHERE id = $1`,
            [osId],
          );
          mutacaoCompleta = true;
        },
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(mutacaoCompleta).toBe(true);
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('AUTORIZADA');
    expect(
      await database.ordemServicoCustodiaTerceiroEvento.count({
        where: { osId },
      }),
    ).toBe(0);
  });

  it('terceirização: contrato versionado vincula apresentação, decisão, escopo e prestador', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const aberta = await post(admin.headers, base, recepcao());
    const osId = aberta.json().ordemServico.id as string;
    const prevista = { id: randomUUID(), escopo: 'Reparo externo da tela', prestadorAcordado: 'Oficina Alfa' };
    const publicar = async (terceirizacoes: typeof prevista[]) => {
      const resposta = await post(admin.headers, `${base}/${osId}/propostas`, orcamento({ terceirizacoes }));
      expect(resposta.statusCode, resposta.body).toBe(201);
      return resposta.json().proposta as { id: string; numeroVersao: number };
    };
    const decidir = async (numeroVersao: number, tipo = 'AUTORIZADA') => {
      const resposta = await post(admin.headers, `${base}/${osId}/decisoes/presencial`, {
        chaveIdempotencia: randomUUID(), numeroVersao, tipo,
        clienteIdentificacao: 'João', referenciaManifestacao: `Decisão explícita da versão ${numeroVersao}`,
      });
      expect(resposta.statusCode, resposta.body).toBe(201);
    };
    const enviar = (numeroVersao: number, observacao = 'Oficina Alfa', terceirizacaoId = prevista.id) =>
      post(admin.headers, `${base}/${osId}/custodia/saida-terceiro`, { numeroVersao, terceirizacaoId, observacao });
    const semMutacao = async (acao: () => Promise<{ statusCode: number }>) => {
      const os = await database.ordemServico.findUniqueOrThrow({ where: { id: osId } });
      const auditorias = await database.eventoAuditoria.count();
      const custodia = await database.ordemServicoCustodiaTerceiroEvento.count();
      expect((await acao()).statusCode).toBe(409);
      expect(await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).toEqual(os);
      expect(await database.eventoAuditoria.count()).toBe(auditorias);
      expect(await database.ordemServicoCustodiaTerceiroEvento.count()).toBe(custodia);
    };
    const sqlNegado = async (numero: number | null, id: string | null, prestador = 'Oficina Alfa') => {
      await expect(withRuntimeContext(dados.empresa.id, dados.filiais[0].id, admin.user.id,
        (client) => client.query(`INSERT INTO ordens_servico_custodia_terceiros
          (id,empresa_id,filial_id,os_id,tipo,responsavel_usuario_id,observacao,numero_versao,terceirizacao_id)
          VALUES ($1,$2,$3,$4,'SAIDA_TERCEIRO',$5,$6,$7,$8)`,
        [randomUUID(),dados.empresa.id,dados.filiais[0].id,osId,admin.user.id,prestador,numero,id]),
      )).rejects.toMatchObject({ code: '23514' });
    };

    await publicar([]);
    await decidir(1);
    await semMutacao(() => enviar(1)); // autorização genérica não basta
    await sqlNegado(1, prevista.id);
    const v2 = await publicar([prevista]); // apenas inclusão muda o conteúdo
    await semMutacao(() => enviar(2));
    await sqlNegado(2, prevista.id);
    const link = await post(admin.headers, `${base}/${osId}/propostas/${v2.id}/links`, { chaveIdempotencia: randomUUID() });
    expect(link.statusCode, link.body).toBe(201);
    const token = link.json().token as string;
    const consulta = await requisitar({ method: 'GET', url: '/publico/ordens-servico/proposta', headers: { 'x-os-token': token } });
    expect(consulta.statusCode, consulta.body).toBe(200);
    expect(consulta.json().terceirizacoes).toEqual([prevista]);
    const autorizacao = await requisitar({ method: 'POST', url: '/publico/ordens-servico/proposta/decisao',
      headers: { origin, 'x-os-token': token }, payload: { numeroVersao: 2, tipo: 'AUTORIZADA', chaveIdempotencia: randomUUID() } });
    expect(autorizacao.statusCode, autorizacao.body).toBe(201);
    const decisao = await database.ordemServicoDecisao.findFirstOrThrow({ where: { propostaId: v2.id } });
    expect(decisao).toMatchObject({ numeroVersao: 2, tipo: 'AUTORIZADA', origem: 'LINK' });
    const recibosAntes = await database.ordemServicoReciboEvento.findMany({ where: { osId }, orderBy: { versao: 'asc' } });
    expect(recibosAntes.at(-1)?.conteudo).toMatchObject({ proposta: { numeroVersao: 2, terceirizacoes: [prevista] } });
    await semMutacao(() => enviar(1));
    await semMutacao(() => enviar(2, 'Oficina Beta'));
    await semMutacao(() => enviar(2, 'Oficina Alfa', randomUUID()));
    await sqlNegado(null, null);
    await sqlNegado(1, prevista.id);
    await sqlNegado(2, randomUUID());
    await sqlNegado(2, prevista.id, 'Oficina Beta');
    await expect(withRuntimeContext(dados.empresa.id,dados.filiais[0].id,admin.user.id,
      client => client.query('UPDATE ordens_servico_propostas SET terceirizacoes = $1 WHERE id = $2', [JSON.stringify([]), v2.id]),
    )).rejects.toMatchObject({ code: '42501' });
    const saida = await enviar(2, '  OFICINA   ALFA  ');
    expect(saida.statusCode, saida.body).toBe(201);
    const evento = await database.ordemServicoCustodiaTerceiroEvento.findFirstOrThrow({ where: { osId } });
    expect(evento).toMatchObject({ numeroVersao: 2, terceirizacaoId: prevista.id });
    expect((await post(admin.headers, `${base}/${osId}/custodia/retorno-filial`, { observacao: 'Conferido' })).statusCode).toBe(201);
    const alterada = { ...prevista, escopo: 'Reparo externo da placa', prestadorAcordado: 'Oficina Beta' };
    await publicar([alterada]);
    await semMutacao(() => enviar(2));
    await semMutacao(() => enviar(3, 'Oficina Beta'));
    await sqlNegado(2, prevista.id);
    await decidir(3);
    await semMutacao(() => enviar(3));
    expect((await enviar(3, 'Oficina Beta')).statusCode).toBe(201);
    expect((await post(admin.headers, `${base}/${osId}/custodia/retorno-filial`, { observacao: 'Conferido' })).statusCode).toBe(201);
    await publicar([{ ...alterada, escopo: 'Novo escopo para recusa' }]);
    await decidir(4, 'RECUSADA');
    await semMutacao(() => enviar(4, 'Oficina Beta'));
    await sqlNegado(4, prevista.id, 'Oficina Beta');
    expect(await database.ordemServicoReciboEvento.findMany({ where: { osId, versao: { lte: recibosAntes.at(-1)!.versao } }, orderBy: { versao: 'asc' } })).toEqual(recibosAntes);
  });

  it('terceirização: concorrência, isolamento e rollback de auditoria mantêm um ciclo único', async () => {
    const dados = await tenant();
    const outro = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const tecnico = await session('OPERACIONAL', dados.empresa.id, dados.filiais[0].id);
    const naoAtribuido = await session('OPERACIONAL', dados.empresa.id, dados.filiais[0].id);
    const outraFilial = await session('OPERACIONAL', dados.empresa.id, dados.filiais[1].id);
    const outroTenant = await session('ADMINISTRADOR', outro.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(admin.headers, base, recepcao());
    const osId = criada.json().ordemServico.id as string;
    const prevista = { id: randomUUID(), escopo: 'Serviço externo sem prestador acordado', prestadorAcordado: null };
    expect((await post(admin.headers, `${base}/${osId}/tecnico`, { usuarioId: tecnico.user.id })).statusCode).toBe(201);
    expect((await post(admin.headers, `${base}/${osId}/propostas`, orcamento({ terceirizacoes: [prevista] }))).statusCode).toBe(201);
    expect((await post(admin.headers, `${base}/${osId}/decisoes/presencial`, { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA', clienteIdentificacao: 'João', referenciaManifestacao: 'Autorização da versão 1' })).statusCode).toBe(201);
    const comando = { numeroVersao: 1, terceirizacaoId: prevista.id, observacao: 'Prestador escolhido na saída' };
    const rota = `${base}/${osId}/custodia/saida-terceiro`;
    for (const headers of [naoAtribuido.headers, outraFilial.headers, outroTenant.headers]) {
      expect((await post(headers, rota, comando)).statusCode).toBe(403);
    }
    await expect(withRuntimeContext(dados.empresa.id, dados.filiais[0].id, naoAtribuido.user.id,
      client => client.query(`INSERT INTO ordens_servico_custodia_terceiros
        (id,empresa_id,filial_id,os_id,tipo,responsavel_usuario_id,observacao,numero_versao,terceirizacao_id)
        VALUES ($1,$2,$3,$4,'SAIDA_TERCEIRO',$5,$6,1,$7)`, [randomUUID(),dados.empresa.id,dados.filiais[0].id,osId,naoAtribuido.user.id,comando.observacao,prevista.id]),
      'OPERACIONAL',
    )).rejects.toMatchObject({ code: '42501' });
    await withRuntimeContext(dados.empresa.id, dados.filiais[1].id, outraFilial.user.id, async client => {
      expect((await client.query('SELECT id FROM ordens_servico_propostas WHERE os_id=$1', [osId])).rows).toEqual([]);
    }, 'OPERACIONAL');
    const auditoriasAntes = await database.eventoAuditoria.count();
    await pool.query(`CREATE FUNCTION public.test_custodia_failure() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.acao = 'REGISTRAR_SAIDA_TERCEIRO_OS' THEN RAISE EXCEPTION 'falha de auditoria de teste'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE CONSTRAINT TRIGGER test_custodia_failure AFTER INSERT ON eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_custodia_failure()');
    try {
      const falha = await post(tecnico.headers, rota, comando);
      expect(falha.statusCode, falha.body).toBe(500);
      expect(falha.body).not.toContain('falha de auditoria de teste');
      expect(await database.eventoAuditoria.count()).toBe(auditoriasAntes);
      expect(await database.ordemServicoCustodiaTerceiroEvento.count()).toBe(0);
      expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao).toBe('AUTORIZADA');
    } finally {
      await pool.query('DROP TRIGGER test_custodia_failure ON eventos_auditoria');
      await pool.query('DROP FUNCTION public.test_custodia_failure()');
    }
    const concorrentes = await Promise.all([post(tecnico.headers, rota, comando), post(tecnico.headers, rota, comando)]);
    expect(concorrentes.map(r => r.statusCode).sort((a, b) => a - b)).toEqual([201,409]);
    expect((await post(tecnico.headers, rota, comando)).statusCode).toBe(409);
    const retornos = await Promise.all([1,2].map(() => post(tecnico.headers, `${base}/${osId}/custodia/retorno-filial`, { observacao: 'Conferido' })));
    expect(retornos.map(r => r.statusCode).sort((a, b) => a - b)).toEqual([201,409]);
    expect(await database.ordemServicoCustodiaTerceiroEvento.count()).toBe(2);
    expect(await database.eventoAuditoria.count({ where: { entidade: 'ORDEM_SERVICO_CUSTODIA' } })).toBe(2);
  });

  it('agregado recusa INSERT avulso de proposta por operacional com credencial runtime', async () => {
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
    ).rejects.toThrow(/propostas incompatíveis com estado/);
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

    await expect(withRuntimeContext(
      dados.empresa.id,
      dados.filiais[0].id,
      operacional.user.id,
      (client) =>
        client.query(
          `UPDATE public.ordens_servico SET situacao = 'EM_DIAGNOSTICO' WHERE id = $1::uuid`,
          [osId],
        ),
      'OPERACIONAL',
    )).rejects.toThrow(/row-level security/);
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

    await expect(withRuntimeContext(
      dados.empresa.id,
      dados.filiais[0].id,
      operacional.user.id,
      (client) =>
        client.query(
          `UPDATE public.ordens_servico SET situacao = 'EM_EXECUCAO' WHERE id = $1::uuid`,
          [osId],
        ),
      'OPERACIONAL',
    )).rejects.toThrow(/row-level security/);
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

  it('o banco impede taxa sem consentimento também por INSERT direto com runtime administrador', async () => {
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
    ).rejects.toMatchObject({
      code: '23514',
      message: 'taxa exige consentimento expresso antes da avaliação',
    });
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

  it('SEC-01: classifica referências de OS somente na empresa e filial autorizadas', async () => {
    const local = await tenant();
    const externo = await tenant();
    const admin = await session('ADMINISTRADOR', local.empresa.id);
    const adminExterno = await session('ADMINISTRADOR', externo.empresa.id);
    const filial = local.filiais[0].id;
    const op = await session('OPERACIONAL', local.empresa.id, filial);
    const ids: string[] = [];
    for (const [empresaId, filialId, headers] of [
      [local.empresa.id, filial, admin.headers],
      [local.empresa.id, local.filiais[1].id, admin.headers],
      [externo.empresa.id, externo.filiais[0].id, adminExterno.headers],
    ] as const) {
      const criada = await post(headers, url(empresaId, filialId), recepcao());
      expect(criada.statusCode).toBe(201);
      ids.push(criada.json().ordemServico.id as string);
    }
    const sql = 'SELECT public.korus_estoque_operacao_vinculada_os(id) AS vinculada FROM unnest($1::uuid[]) WITH ORDINALITY AS operacao(id, posicao) ORDER BY posicao';
    const resultado = await withRuntimeContext(local.empresa.id, filial, op.user.id,
      (client) => client.query<{ vinculada: boolean }>(sql, [[...ids, randomUUID()]]), 'OPERACIONAL');
    expect(resultado.rows.map(({ vinculada }) => vinculada)).toEqual([true, false, false, false]);
    expect((await runtime.query(sql, [ids])).rows).toEqual(ids.map(() => ({ vinculada: false })));
  });

  it('GET lista vazia, valida filtros e retorna 404 neutro para ID fora do escopo', async () => {
    const dados = await tenant();
    const outro = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const adminOutro = await session('ADMINISTRADOR', outro.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const consolidado = `/empresas/${dados.empresa.id}/ordens-servico`;
    const vazio = await requisitar({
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
      const resposta = await requisitar({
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
      `${base}?cpf=52998224725`,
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
      const resposta = await requisitar({
        method: 'GET',
        url: target,
        headers: admin.headers,
      });
      expect(resposta.statusCode, target).toBe(400);
    }
    const filialAlheia = await requisitar({
      method: 'GET',
      url: `${consolidado}?filialId=${outro.filiais[0].id}`,
      headers: admin.headers,
    });
    expect(filialAlheia.statusCode).toBe(403);
    const inativa = await requisitar({
      method: 'GET',
      url: `${consolidado}?filialId=${dados.filiais[2].id}`,
      headers: admin.headers,
    });
    expect(inativa.statusCode).toBe(403);
    const filialMalformada = await requisitar({
      method: 'GET',
      url: url(dados.empresa.id, 'invalido'),
      headers: admin.headers,
    });
    expect(filialMalformada.statusCode).toBe(403);
    expect(filialMalformada.headers['cache-control']).toBe('no-store');
    const osMalformada = await requisitar({
      method: 'GET',
      url: `${base}/invalido`,
      headers: admin.headers,
    });
    expect(osMalformada.json().code).toBe('VALIDATION');
    const osInexistente = await requisitar({
      method: 'GET',
      url: `${base}/${randomUUID()}`,
      headers: admin.headers,
    });
    expect(osInexistente.json().code).toBe('NOT_FOUND');
    expect(
      (
        await requisitar({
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
      const semSessao = await requisitar({ method: 'GET', url: target });
      expect(semSessao.statusCode, target).toBe(401);
      expect(semSessao.headers['cache-control'], target).toBe('no-store');
      const superResposta = await requisitar({
        method: 'GET',
        url: target,
        headers: superAdmin.headers,
      });
      expect(superResposta.statusCode, target).toBe(403);
      expect(superResposta.headers['cache-control'], target).toBe('no-store');
    }
    for (const target of [consolidado, `${consolidado}/${osId}`]) {
      const resposta = await requisitar({
        method: 'GET',
        url: target,
        headers: operacional.headers,
      });
      expect(resposta.statusCode).toBe(403);
      expect(resposta.headers['cache-control']).toBe('no-store');
    }
    for (const target of [outraFilial, `${outraFilial}/${osId}`]) {
      const resposta = await requisitar({
        method: 'GET',
        url: target,
        headers: operacional.headers,
      });
      expect(resposta.statusCode).toBe(403);
      expect(resposta.headers['cache-control']).toBe('no-store');
    }
    const autorizado = await requisitar({
      method: 'GET',
      url: filial,
      headers: admin.headers,
    });
    expect(autorizado.statusCode).toBe(200);
    expect(autorizado.headers['cache-control']).toBe('no-store');
  });

  it('lista, busca por JSON, pagina e detalha sem campos internos nem mutações', async () => {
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
    const lista = await requisitar({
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
    const pagina = await requisitar({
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
      const resposta = await post(admin.headers, `${consolidado}/busca`, Object.fromEntries(new URLSearchParams(filtro)));
      expect(resposta.statusCode, filtro).toBe(200);
      expect(
        resposta.json().itens.map((item: { id: string }) => item.id),
        filtro,
      ).toEqual([esperado]);
    }
    const semWildcard = await post(admin.headers, `${consolidado}/busca`, { busca: 'marca_%' });
    expect(semWildcard.json().itens).toEqual([]);
    const filtroLocal = await post(operacional.headers, `${primeiraBase}/busca`, { cpf: CPF });
    expect(filtroLocal.statusCode).toBe(200);
    expect(filtroLocal.json().itens.map((item: { id: string }) => item.id)).toEqual([os1]);
    expect((await post(operacional.headers, `${consolidado}/busca`, { cpf: CPF })).statusCode).toBe(403);
    expect((await post(admin.headers, `${consolidado}/busca`, { cpf: '123' })).statusCode).toBe(400);
    const origemInvalida = await post({ ...admin.headers, origin: 'https://invalida.example' }, `${consolidado}/busca`, { cpf: CPF });
    expect(origemInvalida.statusCode).toBe(403);
    expect(origemInvalida.headers['cache-control']).toBe('no-store');
    const detalhe = await requisitar({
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
      /chaveIdempotencia|hashConteudo|abertaPor|publicadaPor|geradoPor/,
    );
    const detalheFilial = await requisitar({
      method: 'GET',
      url: `${primeiraBase}/${os1}`,
      headers: admin.headers,
    });
    expect(detalheFilial.statusCode).toBe(200);
    expect(detalheFilial.json()).toEqual(detalhe.json());
    const opLista = await requisitar({
      method: 'GET',
      url: primeiraBase,
      headers: operacional.headers,
    });
    expect(opLista.statusCode).toBe(200);
    expect(opLista.json().itens.map((item: { id: string }) => item.id)).toEqual(
      [os1],
    );
    const opOutra = await requisitar({
      method: 'GET',
      url: segundaBase,
      headers: operacional.headers,
    });
    expect(opOutra.statusCode).toBe(403);
    const opConsolidada = await requisitar({
      method: 'GET',
      url: consolidado,
      headers: operacional.headers,
    });
    expect(opConsolidada.statusCode).toBe(403);
    const superLista = await requisitar({
      method: 'GET',
      url: consolidado,
      headers: superAdmin.headers,
    });
    expect(superLista.statusCode).toBe(403);
    const superFilial = await requisitar({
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
    const listaAtiva = await requisitar({
      method: 'GET',
      url: consolidado,
      headers: admin.headers,
    });
    expect(listaAtiva.statusCode).toBe(200);
    expect(
      listaAtiva.json().itens.map((item: { id: string }) => item.id),
    ).toEqual([osId]);
    const detalheInativo = await requisitar({
      method: 'GET',
      url: `${consolidado}/${criadaInativa.json().ordemServico.id}`,
      headers: admin.headers,
    });
    expect(detalheInativo.statusCode).toBe(404);
    const filialInativa = await requisitar({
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
    const novaRequisicao = await requisitar({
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

  function alterarOs(
    superior: Awaited<ReturnType<typeof session>>,
    empresaId: string,
    versaoEsperada: string,
    habilitado: boolean,
  ) {
    return requisitar({
      method: 'PATCH',
      url: `/super-admin/empresas/${empresaId}/modulos`,
      headers: superior.headers,
      payload: {
        versaoEsperada,
        justificativa: 'Teste da capacidade de Ordens de Serviço',
        alteracoes: [{ codigo: 'ORDENS_SERVICO', habilitado }],
      },
    });
  }

  async function aguardarLinksBloqueados(pid: number) {
    for (let tentativa = 0; tentativa < 150; tentativa++) {
      const { rows: [{ total }] } = await pool.query<{ total: number }>(
        `WITH RECURSIVE fila(pid) AS (
          SELECT $1::int
          UNION
          SELECT a.pid FROM pg_stat_activity a JOIN fila f ON f.pid = ANY(pg_blocking_pids(a.pid))
        ) SELECT count(*)::int - 1 AS total FROM fila`,
        [pid],
      );
      if (total === 2) return;
      await esperar(10, undefined, { signal: sinalCaso });
    }
    throw new Error('As duas operações públicas devem aguardar a transação modular.');
  }

  it('consulta e decisão públicas aguardam desativação e preservam uso único e recibo na reativação', async () => {
    const { dados, admin, base, osId, propostaId } = await criarOsComProposta();
    const superior = await session('SUPER_ADMIN', null);
    const emitido = await post(admin.headers,
      `${base}/${osId}/propostas/${propostaId}/links`,
      { chaveIdempotencia: randomUUID() },
    );
    expect(emitido.statusCode, emitido.body).toBe(201);
    const publico = '/publico/ordens-servico/proposta';
    const headers = { origin, 'x-os-token': emitido.json().token as string };
    const consultar = () => requisitar({ url: publico, headers });
    const payload = { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA' };
    const decidir = (body = payload) => post(headers, publico + '/decisao', body);
    expect((await consultar()).statusCode).toBe(200);

    const trx = await runtime.connect();
    const pendentes: PromiseLike<Awaited<ReturnType<typeof requisitar>>>[] = [];
    try {
      await trx.query('BEGIN');
      await trx.query('SELECT public.korus_admin_contexto($1)', [superior.user.id]);
      await trx.query(
        'SELECT public.korus_admin_alterar_modulos($1, 1, $2::jsonb, $3)',
        [dados.empresa.id, JSON.stringify({ ORDENS_SERVICO: false }),
          'Desativação concorrente com acesso por link'],
      );
      const { rows: [{ pid }] } = await trx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      pendentes.push(consultar(), decidir());
      await aguardarLinksBloqueados(pid);
      await trx.query('COMMIT');
      for (const resposta of await Promise.all(pendentes)) {
        expect(resposta.statusCode, resposta.body).toBe(404);
        expect(resposta.body).not.toContain(propostaId);
      }
    } finally {
      await trx.query('ROLLBACK');
      trx.release();
      await Promise.allSettled(pendentes);
    }
    expect(await database.ordemServicoDecisao.count({ where: { osId } })).toBe(0);
    expect((await requisitar({ url: `${base}/${osId}`, headers: admin.headers })).statusCode)
      .toBe(200);
    const novo = await session('ADMINISTRADOR', dados.empresa.id);
    const negado = await requisitar({ url: `${base}/${osId}`, headers: novo.headers });
    expect(negado.statusCode, negado.body).toBe(403);
    expect(negado.json().code).toBe('MODULE_DISABLED');

    expect((await alterarOs(superior, dados.empresa.id, '2', true)).statusCode).toBe(200);
    const decisao = await decidir();
    expect(decisao.statusCode, decisao.body).toBe(201);
    expect((await alterarOs(superior, dados.empresa.id, '3', false)).statusCode).toBe(200);
    expect((await decidir()).statusCode).toBe(404);
    expect((await alterarOs(superior, dados.empresa.id, '4', true)).statusCode).toBe(200);
    expect((await consultar()).statusCode).toBe(404);
    const repetida = await decidir();
    expect(repetida.statusCode, repetida.body).toBe(201);
    expect(repetida.json()).toMatchObject({ ...decisao.json(), repetido: true });
    expect([404, 409]).toContain((await decidir({ ...payload, chaveIdempotencia: randomUUID() })).statusCode);
    expect(await database.ordemServicoDecisao.count({ where: { osId } })).toBe(1);
    for (const funcao of [
      'korus_os_capacidade_link(character)',
      'korus_os_consultar_link_autorizado(character)',
      'korus_os_decidir_link_autorizado(character,integer,text,uuid)',
    ]) {
      const { rows: [{ permitido }] } = await runtime.query(
        "SELECT has_function_privilege(current_user, $1, 'EXECUTE') AS permitido",
        [funcao],
      );
      expect(permitido).toBe(false);
    }
  });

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
    const { dados, admin, base, osId, propostaId } = await criarOsComProposta();
    const emitido = await post(admin.headers,
      `${base}/${osId}/propostas/${propostaId}/links`,
      { chaveIdempotencia: randomUUID() });
    expect(emitido.statusCode, emitido.body).toBe(201);
    const token = emitido.json().token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const link = await database.ordemServicoLinkDecisao.findFirstOrThrow();
    expect(link.tokenHash).not.toBe(token);
    expect(link.expiraEm.getTime() - link.emitidoEm.getTime()).toBe(48 * 60 * 60 * 1000);
    const empresaId = dados.empresa.id;
    const { rows: [catalogoMarca] } = await pool.query<{ disponivel: boolean }>(
      "SELECT disponivel FROM public.modulos_catalogo WHERE codigo = 'WHITE_LABEL'",
    );
    await pool.query("UPDATE public.modulos_catalogo SET disponivel = true WHERE codigo = 'WHITE_LABEL'");
    try {
      await pool.query("UPDATE public.empresas_modulos SET habilitado = true WHERE empresa_id = $1 AND codigo = 'WHITE_LABEL'", [empresaId]);
      const midia = await database.whiteLabelMidia.create({ data: {
        empresaId, id: randomUUID(), tipo: 'logo', mime: 'image/png', tamanho: (await sharp({
          create: { width: 32, height: 32, channels: 3, background: 'green' },
        }).png().toBuffer()).length,
        chaveObjeto: 'objeto-privado', etag: 'validado',
      } });
      const tema = { ...temaPadrao, nome: 'Marca da proposta' };
      await database.whiteLabelTema.create({ data: {
        empresaId, revisao: 7, versaoPublicada: 7, rascunho: { ...tema, nome: 'Rascunho privado' },
        publicado: tema, logoPublicadoId: midia.id,
      } });
      const publicTarget = '/publico/ordens-servico/proposta';
      const leitura = await requisitar({ method: 'GET', url: publicTarget,
        headers: { 'x-os-token': token } });
      expect(leitura.statusCode, leitura.body).toBe(200);
      expect(leitura.headers['cache-control']).toBe('no-store');
      expect(leitura.headers['referrer-policy']).toBe('no-referrer');
      expect(leitura.json()).toMatchObject({
        propostaId, numeroVersao: 1, temaPublicado: { versao: 7, tema: { nome: 'Marca da proposta' }, temLogo: true },
      });
      expect(leitura.body).not.toContain('Rascunho privado');
      expect(leitura.body).not.toContain('objeto-privado');
      const logo = (versao: number, acesso = token) => requisitar({
        method: 'GET', url: `${publicTarget}/logo?versao=${versao}`, headers: { 'x-os-token': acesso },
      });
      expect((await logo(7)).headers['content-type']).toBe('image/png');
      expect((await logo(7, 'x'.repeat(43))).statusCode).toBe(404);
      await database.whiteLabelTema.update({ where: { empresaId }, data: { revisao: 8, versaoPublicada: 8 } });
      expect((await logo(7)).statusCode).toBe(404);
      expect((await logo(8)).statusCode).toBe(200);
      await pool.query("UPDATE public.empresas_modulos SET habilitado = false WHERE empresa_id = $1 AND codigo = 'WHITE_LABEL'", [empresaId]);
      const semMarca = await requisitar({ method: 'GET', url: publicTarget, headers: { 'x-os-token': token } });
      expect(semMarca.statusCode).toBe(200);
      expect(semMarca.json()).toMatchObject({ propostaId, temaPublicado: null });
      expect((await logo(8)).statusCode).toBe(404);
      await pool.query("UPDATE public.empresas_modulos SET habilitado = true WHERE empresa_id = $1 AND codigo = 'WHITE_LABEL'", [empresaId]);
      expect((await logo(8)).statusCode).toBe(200);
      await database.whiteLabelMidia.updateMany({ where: { empresaId, id: midia.id }, data: { etag: null } });
      const comMidiaInvalida = await requisitar({ method: 'GET', url: publicTarget, headers: { 'x-os-token': token } });
      expect(comMidiaInvalida.statusCode).toBe(200);
      expect(comMidiaInvalida.json()).toMatchObject({ propostaId, temaPublicado: null });
      expect((await logo(8)).statusCode).toBe(404);
      await database.whiteLabelMidia.updateMany({ where: { empresaId, id: midia.id }, data: { etag: midia.etag } });
      expect(JSON.stringify(leitura.json())).not.toContain('52998224725');
      expect(JSON.stringify(leitura.json())).not.toContain('João da Silva');
      expect(await database.ordemServicoDecisao.count()).toBe(0);
      const leituraRepetida = await requisitar({ method: 'GET', url: publicTarget,
        headers: { 'x-os-token': token } });
      expect(leituraRepetida.statusCode).toBe(200);
      const comando = { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'RECUSADA' };
      const versaoErrada = await requisitar({ method: 'POST', url: `${publicTarget}/decisao`,
        headers: { origin, 'x-os-token': token }, payload: { ...comando, numeroVersao: 2 } });
      expect(versaoErrada.statusCode).toBe(404);
      const decidida = await requisitar({ method: 'POST', url: `${publicTarget}/decisao`,
        headers: { origin, 'x-os-token': token }, payload: comando });
      expect(decidida.statusCode, decidida.body).toBe(201);
      expect(decidida.json()).toMatchObject({ situacao: 'RECUSADA_AGUARDANDO_RETIRADA', repetido: false });
      expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).situacao)
        .toBe('RECUSADA_AGUARDANDO_RETIRADA');
      expect((await database.ordemServicoLinkDecisao.findFirstOrThrow()).consumidoEm).not.toBeNull();
      const apos = await requisitar({ method: 'GET', url: publicTarget,
        headers: { 'x-os-token': token } });
      expect(apos.statusCode).toBe(404);
      expect((await logo(8)).statusCode).toBe(404);
      const replay = await requisitar({ method: 'POST', url: `${publicTarget}/decisao`,
        headers: { origin, 'x-os-token': token }, payload: comando });
      expect(replay.statusCode).toBe(201);
      expect(replay.json().repetido).toBe(true);
      const reuso = await requisitar({ method: 'POST', url: `${publicTarget}/decisao`,
        headers: { origin, 'x-os-token': token },
        payload: { ...comando, chaveIdempotencia: randomUUID() } });
      expect(reuso.statusCode).toBe(409);
    } finally {
      await pool.query("UPDATE public.empresas_modulos SET habilitado = false WHERE empresa_id = $1 AND codigo = 'WHITE_LABEL'", [empresaId]);
      await pool.query("UPDATE public.modulos_catalogo SET disponivel = $1 WHERE codigo = 'WHITE_LABEL'", [catalogoMarca.disponivel]);
    }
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
    const antiga = await requisitar({ method: 'POST', url: '/publico/ordens-servico/proposta/decisao',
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
    expect((await requisitar({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': primeira.json().token } })).statusCode).toBe(404);
    expect((await requisitar({ method: 'POST', url: `${publicTarget}/decisao`,
      headers: { origin, 'x-os-token': primeira.json().token },
      payload: { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA' } })).statusCode)
      .toBe(404);
    const segunda = await post(admin.headers, target, { chaveIdempotencia: randomUUID() });
    expect(segunda.statusCode, segunda.body).toBe(201);
    expect((await requisitar({ method: 'GET', url: publicTarget,
      headers: { 'x-os-token': segunda.json().token } })).statusCode).toBe(200);
    const revogacao = await post(admin.headers,
      `${base}/${osId}/links/${segunda.json().linkId}/revogacao`,
      { chaveIdempotencia: randomUUID() });
    expect(revogacao.statusCode, revogacao.body).toBe(201);
    expect((await requisitar({ method: 'GET', url: publicTarget,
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
    expect((await requisitar({ method: 'GET', url: '/publico/ordens-servico/proposta' })).statusCode)
      .toBe(404);
    await database.filial.update({ where: { id: dados.filiais[0].id }, data: { ativa: false } });
    expect((await requisitar({ method: 'GET', url: '/publico/ordens-servico/proposta',
      headers: { 'x-os-token': emitido.json().token } })).statusCode).toBe(404);
    expect((await requisitar({ method: 'POST', url: '/publico/ordens-servico/proposta/decisao',
      headers: { origin, 'x-os-token': emitido.json().token },
      payload: { chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA' } })).statusCode)
      .toBe(404);
  });

  it('validador interno exige autorização da versão vigente na mesma transação', async () => {
    const { dados, admin, base, osId } = await criarOsComProposta();
    const contexto = { scope: 'FILIAL', access: 'READ_WRITE',
      [sessaoInterna]: admin.sessaoId,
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

  async function prepararRecebimento(total = '100.30') {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const base =
      '/empresas/' + dados.empresa.id + '/filiais/' + dados.filiais[0].id;
    const recebida = await post(
      operacional.headers,
      base + '/ordens-servico',
      recepcao(),
    );
    expect(recebida.statusCode).toBe(201);
    const osId = recebida.json().ordemServico.id;
    const osUrl = base + '/ordens-servico/' + osId;
    const proposta = await post(admin.headers, osUrl + '/propostas', {
      chaveIdempotencia: randomUUID(),
      tipo: 'PRECO_ACORDADO',
      diagnostico: 'Substituição de tela',
      valorTotal: total,
    });
    expect(proposta.statusCode).toBe(201);
    const decisao = await post(
      operacional.headers,
      osUrl + '/decisoes/presencial',
      {
        chaveIdempotencia: randomUUID(),
        numeroVersao: 1,
        tipo: 'AUTORIZADA',
        clienteIdentificacao: 'Cliente presente',
        referenciaManifestacao: 'Confirmado presencialmente',
      },
    );
    expect(decisao.statusCode).toBe(201);
    const caixas: string[] = [];
    for (let i = 0; i < 2; i++) {
      const abertura = await post(admin.headers, base + '/caixas', {
        chaveIdempotencia: randomUUID(),
        fundoInicial: '0',
      });
      expect(abertura.statusCode).toBe(201);
      caixas.push(abertura.json().caixa.id as string);
    }
    const pagamento = (valor: string, caixaId = caixas[0], meio = 'PIX') => ({
      chaveIdempotencia: randomUUID(),
      caixaId,
      meio,
      valor,
      numeroVersao: 1,
    });
    return { dados, admin, operacional, base, osUrl, osId, caixas, pagamento };
  }

  it('S04-12 recebe sinal e saldo uma vez em caixas distintos e preserva replay após fechamento', async () => {
    const f = await prepararRecebimento();
    const sinal = f.pagamento('0.10');
    const primeiro = await post(
      f.operacional.headers,
      f.osUrl + '/pagamentos',
      sinal,
    );
    expect(primeiro.statusCode).toBe(201);
    expect(primeiro.json()).toMatchObject({
      totalPago: '0.10',
      saldoRestante: '100.20',
      repetido: false,
    });
    const contagens = {
      DINHEIRO: '0',
      PIX: '0.10',
      CARTAO_DEBITO: '0',
      CARTAO_CREDITO: '0',
    };
    const fechado = await post(
      f.admin.headers,
      f.base + '/caixas/' + f.caixas[0] + '/fechamento',
      {
        chaveIdempotencia: randomUUID(),
        contagens,
      },
    );
    expect(fechado.statusCode).toBe(201);
    expect(fechado.json().fechamento.contagens).toEqual({
      DINHEIRO: { esperado: '0.00', contado: '0.00', diferenca: '0.00' },
      PIX: { esperado: '0.10', contado: '0.10', diferenca: '0.00' },
      CARTAO_DEBITO: { esperado: '0.00', contado: '0.00', diferenca: '0.00' },
      CARTAO_CREDITO: { esperado: '0.00', contado: '0.00', diferenca: '0.00' },
    });
    const replay = await post(
      f.operacional.headers,
      f.osUrl + '/pagamentos',
      sinal,
    );
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual({ ...primeiro.json(), repetido: true });
    expect(
      (
        await post(
          f.operacional.headers,
          f.osUrl + '/pagamentos',
          f.pagamento('1.00'),
        )
      ).statusCode,
    ).toBe(409);
    const saldo = await post(
      f.operacional.headers,
      f.osUrl + '/pagamentos',
      f.pagamento('100.20', f.caixas[1], 'DINHEIRO'),
    );
    expect(saldo.statusCode).toBe(201);
    expect(saldo.json()).toMatchObject({
      totalPago: '100.30',
      saldoRestante: '0.00',
    });
    const consultarCaixa = (id: string) => requisitar({
      method: 'GET', url: f.base + '/caixas/' + id, headers: f.admin.headers,
    });
    const [caixaDoSinal, caixaDoSaldo] = await Promise.all(f.caixas.map(consultarCaixa));
    expect(caixaDoSinal.statusCode).toBe(200);
    expect(caixaDoSaldo.statusCode).toBe(200);
    expect(caixaDoSinal.json()).toMatchObject({
      estado: 'FECHADO',
      fechamento: fechado.json().fechamento,
      movimentos: [{ tipo: 'PAGAMENTO_OS', meio: 'PIX', valor: '0.10' }],
    });
    expect(caixaDoSaldo.json()).toMatchObject({
      estado: 'ABERTO',
      movimentos: [{ tipo: 'PAGAMENTO_OS', meio: 'DINHEIRO', valor: '100.20' }],
    });
    const consulta = await requisitar({
      method: 'GET',
      url: f.osUrl + '/pagamentos',
      headers: f.operacional.headers,
    });
    expect(consulta.statusCode).toBe(200);
    expect(consulta.json()).toMatchObject({
      totalPago: '100.30',
      saldoRestante: '0.00',
    });
    expect(consulta.json().pagamentos).toHaveLength(2);
    const movimentos = await database.caixaMovimento.findMany({
      where: { osId: f.osId },
      orderBy: { valor: 'asc' },
    });
    expect(movimentos.map((m) => [m.caixaId, m.valor.toFixed(2)])).toEqual([
      [f.caixas[0], '0.10'],
      [f.caixas[1], '100.20'],
    ]);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'RECEBER_PAGAMENTO_OS' },
      }),
    ).toBe(2);
    expect(await database.movimentoEstoque.count()).toBe(0);
  });

  it('S04-12 serializa repetições e pagamentos concorrentes em caixas distintos sem exceder o saldo', async () => {
    const f = await prepararRecebimento('100.00');
    const comando = f.pagamento('60.00');
    const repeticoes = await Promise.all(
      [1, 2].map(() =>
        post(f.operacional.headers, f.osUrl + '/pagamentos', comando),
      ),
    );
    expect(repeticoes.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(
      repeticoes
        .map((r) => r.json().repetido)
        .sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    const concorrentes = await Promise.all(
      f.caixas.map((c) =>
        post(
          f.operacional.headers,
          f.osUrl + '/pagamentos',
          f.pagamento('30.00', c),
        ),
      ),
    );
    expect(concorrentes.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual(
      [201, 409],
    );
    const consulta = await requisitar({
      method: 'GET',
      url: f.osUrl + '/pagamentos',
      headers: f.operacional.headers,
    });
    expect(consulta.json()).toMatchObject({
      totalPago: '90.00',
      saldoRestante: '10.00',
    });
    expect(
      await database.caixaMovimento.count({ where: { osId: f.osId } }),
    ).toBe(2);
  });

  it('S04-12 recusa chave divergente, método/valor inválidos, versão antiga e redução abaixo do pago', async () => {
    const f = await prepararRecebimento();
    const comando = f.pagamento('40.00');
    expect(
      (await post(f.operacional.headers, f.osUrl + '/pagamentos', comando))
        .statusCode,
    ).toBe(201);
    for (const payload of [
      { ...comando, valor: '41.00' },
      { ...comando, caixaId: f.caixas[1] },
    ])
      expect(
        (await post(f.operacional.headers, f.osUrl + '/pagamentos', payload))
          .statusCode,
      ).toBe(409);
    for (const valor of ['0', '-1', '1.001', '1e2', 1, '1000000000'])
      expect(
        (
          await post(f.operacional.headers, f.osUrl + '/pagamentos', {
            ...f.pagamento('1'),
            valor,
          })
        ).statusCode,
      ).toBe(400);
    expect(
      (
        await post(f.operacional.headers, f.osUrl + '/pagamentos', {
          ...f.pagamento('1'),
          meio: 'BOLETO',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await post(f.operacional.headers, f.osUrl + '/pagamentos', {
          ...f.pagamento('1'),
          numeroVersao: 2,
        })
      ).statusCode,
    ).toBe(409);
    const proposta = (valorTotal: string) => ({
      chaveIdempotencia: randomUUID(),
      tipo: 'PRECO_ACORDADO',
      diagnostico: 'Nova avaliação',
      valorTotal,
    });
    expect(
      (await post(f.admin.headers, f.osUrl + '/propostas', proposta('39.99')))
        .statusCode,
    ).toBe(409);
    expect(
      (await post(f.admin.headers, f.osUrl + '/propostas', proposta('120.00')))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await post(
          f.operacional.headers,
          f.osUrl + '/pagamentos',
          f.pagamento('1'),
        )
      ).statusCode,
    ).toBe(409);
    const replay = await post(
      f.operacional.headers,
      f.osUrl + '/pagamentos',
      comando,
    );
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toMatchObject({
      totalPago: '40.00',
      saldoRestante: '60.30',
      repetido: true,
    });
    expect(
      (
        await post(f.operacional.headers, f.osUrl + '/decisoes/presencial', {
          chaveIdempotencia: randomUUID(),
          numeroVersao: 2,
          tipo: 'AUTORIZADA',
          clienteIdentificacao: 'Cliente',
          referenciaManifestacao: 'Aprovação',
        })
      ).statusCode,
    ).toBe(201);
    const novo = await post(f.operacional.headers, f.osUrl + '/pagamentos', {
      ...f.pagamento('80'),
      numeroVersao: 2,
    });
    expect(novo.statusCode).toBe(201);
    expect(novo.json()).toMatchObject({
      totalPago: '120.00',
      saldoRestante: '0.00',
    });
  });

  it('S04-12 protege empresa/filial, Super Admin e autoria idempotente', async () => {
    const f = await prepararRecebimento();
    const outra = await prepararRecebimento();
    const superAdmin = await session('SUPER_ADMIN', null);
    expect(
      (
        await post(
          superAdmin.headers,
          f.osUrl + '/pagamentos',
          f.pagamento('1'),
        )
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await post(
          outra.operacional.headers,
          f.osUrl + '/pagamentos',
          f.pagamento('1'),
        )
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await post(
          f.operacional.headers,
          f.osUrl + '/pagamentos',
          f.pagamento('1', outra.caixas[0]),
        )
      ).statusCode,
    ).toBe(409);
    const filialUrl = f.base.replace(
      f.dados.filiais[0].id,
      f.dados.filiais[1].id,
    );
    expect(
      (
        await post(
          f.admin.headers,
          filialUrl + '/ordens-servico/' + f.osId + '/pagamentos',
          f.pagamento('1'),
        )
      ).statusCode,
    ).toBe(404);
    const comando = f.pagamento('1');
    expect(
      (await post(f.operacional.headers, f.osUrl + '/pagamentos', comando))
        .statusCode,
    ).toBe(201);
    expect(
      (await post(f.admin.headers, f.osUrl + '/pagamentos', comando))
        .statusCode,
    ).toBe(409);
    const consulta = await withRuntimeContext(
      outra.dados.empresa.id,
      outra.dados.filiais[0].id,
      outra.operacional.user.id,
      (c) =>
        c.query('SELECT id FROM public.caixa_movimentos WHERE os_id=$1', [
          f.osId,
        ]),
      'OPERACIONAL',
    );
    expect(consulta.rowCount).toBe(0);
  });

  it('S04-12 serializa pagamento com fechamento e não grava mutação parcial', async () => {
    const f = await prepararRecebimento('1.00');
    const [pagamento, fechamento] = await Promise.all([
      post(f.operacional.headers, f.osUrl + '/pagamentos', f.pagamento('1.00')),
      post(f.admin.headers, f.base + '/caixas/' + f.caixas[0] + '/fechamento', {
        chaveIdempotencia: randomUUID(),
        contagens: {
          DINHEIRO: '0',
          PIX: '0',
          CARTAO_DEBITO: '0',
          CARTAO_CREDITO: '0',
        },
      }),
    ]);
    expect(fechamento.statusCode).toBe(201);
    expect([201, 409]).toContain(pagamento.statusCode);
    const registrado = pagamento.statusCode === 201;
    const caixa = await database.caixa.findUniqueOrThrow({
      where: { id: f.caixas[0] },
      include: {
        movimentos: true,
        fechamento: { include: { contagens: true } },
      },
    });
    expect(caixa.movimentos).toHaveLength(registrado ? 1 : 0);
    expect(
      caixa.fechamento?.contagens
        .find((c) => c.meio === 'PIX')
        ?.esperado.toFixed(2),
    ).toBe(registrado ? '1.00' : '0.00');
  });

  it('S04-12 falha de auditoria reverte pagamento, chave e saldo', async () => {
    const f = await prepararRecebimento();
    await database.$executeRawUnsafe(`CREATE FUNCTION public.teste_falha_pagamento() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.acao='RECEBER_PAGAMENTO_OS' THEN RAISE EXCEPTION 'Falha injetada'; END IF; RETURN NEW; END; $$`);
    await database.$executeRawUnsafe(
      'CREATE TRIGGER teste_falha_pagamento BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.teste_falha_pagamento()',
    );
    const comando = f.pagamento('10.00');
    try {
      const falha = await post(
        f.operacional.headers,
        f.osUrl + '/pagamentos',
        comando,
      );
      expect(falha.statusCode).toBe(500);
      expect(
        await database.caixaMovimento.count({ where: { osId: f.osId } }),
      ).toBe(0);
      expect(
        await database.chaveCaixa.count({
          where: { chaveIdempotencia: comando.chaveIdempotencia },
        }),
      ).toBe(0);
    } finally {
      await database.$executeRawUnsafe(
        'DROP TRIGGER teste_falha_pagamento ON public.eventos_auditoria',
      );
      await database.$executeRawUnsafe(
        'DROP FUNCTION public.teste_falha_pagamento()',
      );
    }
    const sucesso = await post(
      f.operacional.headers,
      f.osUrl + '/pagamentos',
      comando,
    );
    expect(sucesso.statusCode).toBe(201);
    expect(sucesso.json()).toMatchObject({
      totalPago: '10.00',
      saldoRestante: '90.30',
    });
  });

  it.each(['CARTAO_DEBITO', 'CARTAO_CREDITO'])(
    'S04-12 registra o meio %s sem recebível ou lançamento duplicado',
    async (meio) => {
      const f = await prepararRecebimento('0.30');
      const resposta = await post(
        f.operacional.headers,
        f.osUrl + '/pagamentos',
        f.pagamento('0.30', f.caixas[0], meio),
      );
      expect(resposta.statusCode).toBe(201);
      expect(resposta.json()).toMatchObject({
        pagamento: {
          meio,
          valor: '0.30',
          atorUsuarioId: f.operacional.user.id,
        },
        totalPago: '0.30',
        saldoRestante: '0.00',
      });
      expect(
        await database.caixaMovimento.count({ where: { osId: f.osId } }),
      ).toBe(1);
    },
  );

  it('S04-12 rejeita reutilização da chave em outra filial da mesma empresa', async () => {
    const f = await prepararRecebimento();
    const comando = f.pagamento('1.00');
    expect(
      (await post(f.admin.headers, f.osUrl + '/pagamentos', comando))
        .statusCode,
    ).toBe(201);
    const base = f.base.replace(f.dados.filiais[0].id, f.dados.filiais[1].id);
    const os = await post(
      f.admin.headers,
      base + '/ordens-servico',
      recepcao(),
    );
    expect(os.statusCode).toBe(201);
    const alvo = base + '/ordens-servico/' + os.json().ordemServico.id;
    expect(
      (
        await post(f.admin.headers, alvo + '/propostas', {
          chaveIdempotencia: randomUUID(),
          tipo: 'PRECO_ACORDADO',
          diagnostico: 'Teste',
          valorTotal: '10.00',
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(f.admin.headers, alvo + '/decisoes/presencial', {
          chaveIdempotencia: randomUUID(),
          numeroVersao: 1,
          tipo: 'AUTORIZADA',
          clienteIdentificacao: 'Cliente',
          referenciaManifestacao: 'Confirmação',
        })
      ).statusCode,
    ).toBe(201);
    const caixa = await post(f.admin.headers, base + '/caixas', {
      chaveIdempotencia: randomUUID(),
      fundoInicial: '0',
    });
    expect(caixa.statusCode).toBe(201);
    const rejeitado = await post(f.admin.headers, alvo + '/pagamentos', {
      ...comando,
      caixaId: caixa.json().caixa.id,
    });
    expect(rejeitado.statusCode).toBe(409);
    expect(
      await database.caixaMovimento.count({ where: { tipo: 'PAGAMENTO_OS' } }),
    ).toBe(1);
  });

  it('S04-12 commit sem auditoria reverte o pagamento mesmo por SQL runtime direto', async () => {
    const f = await prepararRecebimento();
    const proposta = await database.ordemServicoProposta.findFirstOrThrow({
      where: { osId: f.osId },
    });
    const chave = randomUUID(),
      id = randomUUID();
    await expect(
      withRuntimeContext(
        f.dados.empresa.id,
        f.dados.filiais[0].id,
        f.operacional.user.id,
        async (c) => {
          await c.query(
            `INSERT INTO public.chaves_caixa(empresa_id,filial_id,caixa_id,chave_idempotencia,tipo,hash_conteudo,ator_usuario_id)
        VALUES ($1,$2,$3,$4,'PAGAMENTO_OS',$5,$6)`,
            [
              f.dados.empresa.id,
              f.dados.filiais[0].id,
              f.caixas[0],
              chave,
              'a'.repeat(64),
              f.operacional.user.id,
            ],
          );
          const movimento = await c.query(
            `INSERT INTO public.caixa_movimentos(id,empresa_id,filial_id,caixa_id,os_id,tipo,meio,valor,chave_idempotencia,ator_usuario_id)
        VALUES ($1,$2,$3,$4,$5,'PAGAMENTO_OS','PIX',10,$6,$7) RETURNING ocorrido_em`,
            [
              id,
              f.dados.empresa.id,
              f.dados.filiais[0].id,
              f.caixas[0],
              f.osId,
              chave,
              f.operacional.user.id,
            ],
          );
          const resultado = {
            pagamento: {
              id,
              osId: f.osId,
              caixaId: f.caixas[0],
              valor: '10.00',
              meio: 'PIX',
              atorUsuarioId: f.operacional.user.id,
              ocorridoEm: (movimento.rows[0].ocorrido_em as Date).toISOString(),
              propostaId: proposta.id,
              numeroVersao: 1,
            },
            valorTotal: '100.30',
            totalPago: '10.00',
            saldoRestante: '90.30',
          };
          await c.query(
            'UPDATE public.chaves_caixa SET resultado=$1::JSONB WHERE empresa_id=$2 AND chave_idempotencia=$3',
            [JSON.stringify(resultado), f.dados.empresa.id, chave],
          );
        },
        'OPERACIONAL',
      ),
    ).rejects.toThrow(/auditoria/);
    expect(
      await database.caixaMovimento.count({ where: { osId: f.osId } }),
    ).toBe(0);
    expect(
      await database.chaveCaixa.count({ where: { chaveIdempotencia: chave } }),
    ).toBe(0);
  });

  it('S04-12 soma sinal de dia anterior e saldo atual em caixas distintos (relógio controlado no banco descartável)', async () => {
    // Apenas o relógio do trigger é deslocado para montar o histórico de ontem;
    // todas as validações, HTTP, RLS e auditoria continuam reais. Restaura antes do saldo.
    const [definicao] = await database.$queryRaw<
      Array<{ sql: string }>
    >`SELECT pg_get_functiondef('public.korus_caixa_validar_movimento()'::regprocedure) AS sql`;
    let f: Awaited<ReturnType<typeof prepararRecebimento>>;
    let sinal: { pagamento: { ocorridoEm: string } };
    try {
      await database.$executeRawUnsafe(
        definicao.sql.replace(
          'clock_timestamp()',
          "(clock_timestamp() - interval '1 day')",
        ),
      );
      await database.$executeRawUnsafe(
        "ALTER TABLE public.caixas ALTER COLUMN aberta_em SET DEFAULT (CURRENT_TIMESTAMP - interval '1 day')",
      );
      f = await prepararRecebimento('100.00');
      const resposta = await post(
        f.operacional.headers,
        f.osUrl + '/pagamentos',
        f.pagamento('25.00'),
      );
      expect(resposta.statusCode).toBe(201);
      sinal = resposta.json();
    } finally {
      await database.$executeRawUnsafe(definicao.sql);
      await database.$executeRawUnsafe(
        'ALTER TABLE public.caixas ALTER COLUMN aberta_em SET DEFAULT CURRENT_TIMESTAMP',
      );
    }
    const fechado = await post(
      f.admin.headers,
      f.base + '/caixas/' + f.caixas[0] + '/fechamento',
      {
        chaveIdempotencia: randomUUID(),
        contagens: {
          DINHEIRO: '0',
          PIX: '25',
          CARTAO_DEBITO: '0',
          CARTAO_CREDITO: '0',
        },
      },
    );
    expect(fechado.statusCode).toBe(201);
    const novo = await post(f.admin.headers, f.base + '/caixas', {
      chaveIdempotencia: randomUUID(),
      fundoInicial: '0',
    });
    expect(novo.statusCode).toBe(201);
    const saldo = await post(
      f.operacional.headers,
      f.osUrl + '/pagamentos',
      f.pagamento('75.00', novo.json().caixa.id),
    );
    expect(saldo.statusCode).toBe(201);
    expect(saldo.json()).toMatchObject({
      totalPago: '100.00',
      saldoRestante: '0.00',
    });
    const intervalo =
      new Date(saldo.json().pagamento.ocorridoEm).getTime() -
      new Date(sinal.pagamento.ocorridoEm).getTime();
    expect(intervalo).toBeGreaterThanOrEqual(86_400_000);
    expect(
      await database.caixaMovimento.count({ where: { osId: f.osId } }),
    ).toBe(2);
  });

  async function abrirOsAutorizada(
    dados: Awaited<ReturnType<typeof tenant>>,
    admin: Awaited<ReturnType<typeof session>>,
    condicoesGarantia?: string,
  ) {
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const comandoRecepcao = recepcao();
    const recebida = await post(admin.headers, base, comandoRecepcao);
    expect(recebida.statusCode, recebida.body).toBe(201);
    const osId = recebida.json().ordemServico.id as string;
    const comandoProposta = orcamento(condicoesGarantia ? { condicoesGarantia } : {});
    const publicada = await post(
      admin.headers,
      `${base}/${osId}/propostas`,
      comandoProposta,
    );
    expect(publicada.statusCode, publicada.body).toBe(201);
    const decisao = await post(
      admin.headers,
      `${base}/${osId}/decisoes/presencial`,
      {
        chaveIdempotencia: randomUUID(),
        numeroVersao: 1,
        tipo: 'AUTORIZADA',
        clienteIdentificacao: 'Cliente presente',
        referenciaManifestacao: 'Confirmado presencialmente',
      },
    );
    expect(decisao.statusCode, decisao.body).toBe(201);
    return {
      base,
      osId,
      propostaId: publicada.json().proposta.id as string,
      chaves: {
        recepcao: comandoRecepcao.chaveIdempotencia,
        proposta: comandoProposta.chaveIdempotencia,
      },
    };
  }

  it('MVP-25A abre retorno vinculado a uma OS de reparo e preserva a origem', async () => {
    const { admin, operacional, base, osId, osUrl, pagamento } = await prepararRecebimento('100.00');
    expect((await post(operacional.headers, `${osUrl}/pagamentos`, pagamento('100.00'))).statusCode).toBe(201);
    expect((await post(admin.headers, `${osUrl}/execucao/iniciar`, {})).statusCode).toBe(201);
    expect((await post(admin.headers, `${osUrl}/execucao/concluir`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 1,
      resultadoTecnico: 'Reparo concluído', condicaoFinal: 'Funcionando', garantiaPrazoDias: 90,
    })).statusCode).toBe(201);
    expect((await post(admin.headers, `${osUrl}/retirada`, {
      chaveIdempotencia: randomUUID(), recebedorIdentificacao: 'Cliente',
    })).statusCode).toBe(201);

    const comando = {
      ...recepcao(),
      osOrigemGarantiaId: osId,
      entreganteIdentificacao: 'Pessoa que trouxe o aparelho',
      aparelhoConferido: true,
    };
    const retorno = await post(admin.headers, `${base}/ordens-servico`, comando);
    expect(retorno.statusCode, retorno.body).toBe(201);
    const novaOs = retorno.json().ordemServico;
    expect(novaOs).toMatchObject({
      situacao: 'RECEBIDA',
      retornoGarantia: { origemId: osId, raizId: osId, vigencia: 'VIGENTE' },
    });
    expect(novaOs.id).not.toBe(osId);
    expect((await post(admin.headers, `${base}/ordens-servico`, comando)).json()).toMatchObject({
      ordemServico: { id: novaOs.id }, repetido: true,
    });
    const origem = await requisitar({ method: 'GET', url: osUrl, headers: admin.headers });
    expect(origem.statusCode, origem.body).toBe(200);
    expect(origem.json()).toMatchObject({
      situacao: 'ENCERRADA', motivoEncerramento: 'REPARO_REALIZADO',
      retornosGarantia: [{ id: novaOs.id }],
    });
    const retornoUrl = `${base}/ordens-servico/${novaOs.id}`;
    const diagnostico = await post(admin.headers, `${retornoUrl}/diagnostico/iniciar`, {});
    expect(diagnostico.statusCode, diagnostico.body).toBe(201);
    expect((await post(admin.headers, `${retornoUrl}/propostas`, orcamento())).statusCode).toBe(409);
    const decisao = {
      chaveIdempotencia: randomUUID(), resultado: 'COBERTA', diagnostico: 'Defeito reapareceu',
      justificativa: 'O defeito está coberto pelo reparo', servicosCobertos: 'Garantia da tela',
    };
    const cobertura = await post(admin.headers, `${retornoUrl}/garantia/decisao`, decisao);
    expect(cobertura.statusCode, cobertura.body).toBe(201);
    expect((await post(admin.headers, `${retornoUrl}/garantia/decisao`, decisao)).json()).toEqual({ repetido: true });
    expect((await post(admin.headers, `${retornoUrl}/propostas`, orcamento())).statusCode).toBe(409);
    const propostaZero = await post(admin.headers, `${retornoUrl}/propostas`, orcamento({
      itens: [{ descricao: 'Garantia da tela', quantidade: 1, valorUnitario: '0.00' }],
    }));
    expect(propostaZero.statusCode, propostaZero.body).toBe(201);
    expect((await post(admin.headers, `${retornoUrl}/execucao/iniciar`, {})).statusCode).toBe(409);
    expect((await post(admin.headers, `${retornoUrl}/decisoes/presencial`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA',
      clienteIdentificacao: 'João da Silva', referenciaManifestacao: 'Aceitou o reparo coberto',
    })).statusCode).toBe(201);
    expect((await post(admin.headers, `${retornoUrl}/execucao/iniciar`, {})).statusCode).toBe(201);
    expect((await post(admin.headers, `${retornoUrl}/execucao/concluir`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 1, garantiaPrazoDias: 30,
      resultadoTecnico: 'Atendimento de garantia concluído', condicaoFinal: 'Funcionando',
    })).statusCode).toBe(201);
    expect((await post(admin.headers, `${retornoUrl}/retirada`, {
      chaveIdempotencia: randomUUID(), recebedorIdentificacao: 'João da Silva',
    })).statusCode).toBe(201);
    const novoRetorno = await post(admin.headers, `${base}/ordens-servico`, {
      ...comando, chaveIdempotencia: randomUUID(), osOrigemGarantiaId: novaOs.id,
    });
    expect(novoRetorno.statusCode, novoRetorno.body).toBe(201);
    expect(novoRetorno.json().ordemServico.retornoGarantia).toMatchObject({ origemId: novaOs.id, raizId: osId, vigencia: 'VIGENTE' });
  });

  it('MVP-25A vincula taxa à autorização anterior, cobra na recusa e preserva dívida na exceção de retirada', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operador = await session('OPERACIONAL', dados.empresa.id, dados.filiais[0].id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const criada = await post(operador.headers, base, recepcao());
    expect(criada.statusCode, criada.body).toBe(201);
    const osUrl = `${base}/${criada.json().ordemServico.id}`;
    const evento = (headers: Record<string, string>, input: Record<string, unknown>) => post(headers, `${osUrl}/financeiro/eventos`, {
      chaveIdempotencia: randomUUID(), confirmada: true, ...input,
    });
    expect((await post(admin.headers, `${osUrl}/propostas`, orcamento({ incluirTaxaDiagnostico: true }))).statusCode).toBe(409);
    const consentimento = {
      tipo: 'CONSENTIR_DIAGNOSTICO', valor: '30.00', clienteIdentificacao: 'João da Silva',
      textoApresentado: 'Taxa de R$ 30 apenas na recusa do orçamento.',
    };
    const autorizado = await evento(operador.headers, consentimento);
    expect(autorizado.statusCode, autorizado.body).toBe(201);
    expect((await post(admin.headers, `${osUrl}/diagnostico/iniciar`, {})).statusCode).toBe(201);
    expect((await evento(operador.headers, { ...consentimento, valor: '31.00' })).statusCode).toBe(409);
    const proposta = await post(admin.headers, `${osUrl}/propostas`, orcamento({ incluirTaxaDiagnostico: true }));
    expect(proposta.statusCode, proposta.body).toBe(201);
    expect(proposta.json().proposta.taxaDiagnostico).toEqual({ valor: '30.00', autorizadaPreviamente: true });
    const recusada = await post(operador.headers, `${osUrl}/decisoes/presencial`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'RECUSADA',
      clienteIdentificacao: 'João', referenciaManifestacao: 'Recusou presencialmente',
    });
    expect(recusada.statusCode, recusada.body).toBe(201);
    const consultar = () => requisitar({ method: 'GET', url: `${osUrl}/pagamentos`, headers: operador.headers });
    expect((await consultar()).json()).toMatchObject({ valorTotal: '30.00', totalPago: '0.00', saldoRestante: '30.00', valorADevolver: '0.00' });
    const retirada = { chaveIdempotencia: randomUUID(), recebedorIdentificacao: 'João' };
    expect((await post(operador.headers, `${osUrl}/retirada`, retirada)).statusCode).toBe(409);
    const excepcional = { ...retirada, excecaoFinanceira: { confirmada: true, justificativa: 'Pagamento posterior acordado' } };
    expect((await post(operador.headers, `${osUrl}/retirada`, excepcional)).statusCode).toBe(403);
    const entregue = await post(admin.headers, `${osUrl}/retirada`, excepcional);
    expect(entregue.statusCode, entregue.body).toBe(201);
    const caixaBase = `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/caixas`;
    const caixa = await post(admin.headers, caixaBase, { chaveIdempotencia: randomUUID(), fundoInicial: '0' });
    const recebido = await post(operador.headers, `${osUrl}/pagamentos`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 1, caixaId: caixa.json().caixa.id, meio: 'PIX', valor: '30.00',
    });
    expect(recebido.statusCode, recebido.body).toBe(201);
    expect((await consultar()).json()).toMatchObject({ totalPago: '30.00', saldoRestante: '0.00' });
    const detalhe = await requisitar({ method: 'GET', url: osUrl, headers: operador.headers });
    expect(detalhe.json()).toMatchObject({ situacao: 'ENCERRADA', eventosFinanceiros: [
      { tipo: 'CONSENTIR_DIAGNOSTICO', dados: { textoApresentado: consentimento.textoApresentado } },
      { tipo: 'EXCECAO_RETIRADA' },
    ] });
  });

  it('MVP-25A devolve em outro caixa e retifica o original fechado sem movimentação fictícia', async () => {
    const f = await prepararRecebimento('100.00');
    const recebido = await post(f.operacional.headers, `${f.osUrl}/pagamentos`, f.pagamento('100.00'));
    expect(recebido.statusCode, recebido.body).toBe(201);
    const pagamentoId = recebido.json().pagamento.id;
    const financeiro = (input: Record<string, unknown>) => post(f.admin.headers, `${f.osUrl}/financeiro/eventos`, {
      chaveIdempotencia: randomUUID(), confirmada: true, ...input,
    });
    const reducao = await financeiro({ tipo: 'AJUSTAR_VALOR_SERVICO', numeroVersao: 1, valor: '60.00', motivo: 'Redução comercial' });
    expect(reducao.statusCode, reducao.body).toBe(201);
    const fechado = await post(f.admin.headers, `${f.base}/caixas/${f.caixas[0]}/fechamento`, {
      chaveIdempotencia: randomUUID(), contagens: { DINHEIRO: '0.00', PIX: '100.00', CARTAO_DEBITO: '0.00', CARTAO_CREDITO: '0.00' },
    });
    expect(fechado.statusCode, fechado.body).toBe(201);
    const devolvido = await financeiro({ tipo: 'DEVOLVER_PAGAMENTO', pagamentoId, caixaId: f.caixas[1], valor: '40.00', motivo: 'PIX devolvido' });
    expect(devolvido.statusCode, devolvido.body).toBe(201);
    expect(devolvido.json().evento.movimentoId).toEqual(expect.any(String));
    const retificado = await financeiro({ tipo: 'RETIFICAR_PAGAMENTO', pagamentoId, valor: '20.00', motivo: 'Parcela lançada por engano' });
    expect(retificado.statusCode, retificado.body).toBe(201);
    expect(retificado.json().evento.movimentoId).toBeNull();
    const resumo = await requisitar({ method: 'GET', url: `${f.osUrl}/pagamentos`, headers: f.admin.headers });
    expect(resumo.json()).toMatchObject({ valorTotal: '60.00', totalPago: '40.00', saldoRestante: '20.00', valorADevolver: '0.00' });
    const caixa = await requisitar({ method: 'GET', url: `${f.base}/caixas/${f.caixas[0]}`, headers: f.admin.headers });
    expect(caixa.json()).toMatchObject({
      retificacoesOs: [{ pagamentoId, valor: '20.00' }],
      movimentos: [expect.objectContaining({ tipo: 'PAGAMENTO_OS', valor: '100.00' })],
    });
  });

  it('MVP-25A restringe o resumo financeiro ao contexto autorizado da filial', async () => {
    const { ctx, run, dados } = await sqlContext();
    const osId = await run((client) => inserirRecepcaoSql(client, ctx));
    const consultar = (client: PoolClient) => client.query(
      'SELECT round(valor_devido, 2)::TEXT AS valor_devido FROM public.korus_os_estado_financeiro($1)', [osId],
    );
    expect((await run(consultar)).rows).toEqual([{ valor_devido: '0.00' }]);
    expect((await runtime.query('SELECT * FROM public.korus_os_estado_financeiro($1)', [osId])).rows).toEqual([]);
    const outraFilial = await withRuntimeContext(ctx.empresaId, dados.filiais[1].id, ctx.usuarioId, consultar);
    expect(outraFilial.rows).toEqual([]);
    const outraEmpresa = await sqlContext();
    expect((await outraEmpresa.run(consultar)).rows).toEqual([]);
    await expect(run((client) => client.query('SELECT * FROM public.ordens_servico_decisoes'))).rejects.toThrow(/permission denied/);
  });

  it('S04-14 conclui com garantia individual e inicia vigência somente na entrega', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const { base, osId } = await abrirOsAutorizada(
      dados,
      admin,
      'Cobertura descrita nesta proposta; início na entrega.',
    );
    const inicio = await post(
      admin.headers,
      `${base}/${osId}/execucao/iniciar`,
      {},
    );
    expect(inicio.statusCode, inicio.body).toBe(201);
    const comando = {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      resultadoTecnico: 'Tela substituída e testes concluídos',
      condicaoFinal: 'Aparelho funcionando', garantiaPrazoDias: 90,
    };
    const concluir = await post(
      admin.headers,
      `${base}/${osId}/execucao/concluir`,
      comando,
    );
    expect(concluir.statusCode, concluir.body).toBe(201);
    expect(concluir.json()).toMatchObject({
      ordemServicoSituacao: 'PRONTA_PARA_RETIRADA',
      garantia: {
        termos: 'Cobertura descrita nesta proposta; início na entrega.',
        inicioEm: null,
      },
      repetido: false,
    });
    const replay = await post(
      admin.headers,
      `${base}/${osId}/execucao/concluir`,
      comando,
    );
    expect(replay.statusCode, replay.body).toBe(201);
    expect(replay.json().repetido).toBe(true);
    const antes = await database.ordemServico.findUniqueOrThrow({
      where: { id: osId },
    });
    expect(antes.retiradaEm).toBeNull();
    expect(antes.garantiaTermos).toBe(
      'Cobertura descrita nesta proposta; início na entrega.',
    );
    expect(
      await database.ordemServicoCustodiaEvento.count({ where: { osId } }),
    ).toBe(1);

    const retirada = {
      chaveIdempotencia: randomUUID(),
      recebedorIdentificacao: 'João da Silva',
      excecaoFinanceira: { confirmada: true, justificativa: 'Pagamento posterior autorizado' },
    };
    const entregas = await Promise.all([
      post(admin.headers, `${base}/${osId}/retirada`, retirada),
      post(admin.headers, `${base}/${osId}/retirada`, retirada),
    ]);
    expect(entregas.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(entregas.map((r) => r.json().repetido).sort((a: boolean, b: boolean) => Number(a) - Number(b))).toEqual([
      false,
      true,
    ]);
    const atual = await database.ordemServico.findUniqueOrThrow({
      where: { id: osId },
    });
    expect(atual).toMatchObject({
      situacao: 'ENCERRADA',
      motivoEncerramento: 'REPARO_REALIZADO',
      retiradaPor: admin.user.id,
    });
    expect(atual.retiradaEm).not.toBeNull();
    expect(
      await database.ordemServicoCustodiaEvento.count({
        where: { osId, tipo: 'ENTREGA_CLIENTE' },
      }),
    ).toBe(1);
    expect(
      await database.ordemServicoReciboEvento.count({ where: { osId } }),
    ).toBe(5);
    expect(
      await database.eventoAuditoria.count({
        where: { entidadeId: osId, acao: 'REGISTRAR_RETIRADA_OS' },
      }),
    ).toBe(1);
    expect(await database.caixaMovimento.count({ where: { osId } })).toBe(0);
    const detalhe = await requisitar({
      method: 'GET',
      url: `${base}/${osId}`,
      headers: admin.headers,
    });
    expect(detalhe.statusCode).toBe(200);
    expect(detalhe.json().garantia.inicioEm).toBe(
      atual.retiradaEm?.toISOString(),
    );
    expect(detalhe.json().recibo.conteudo.garantia.inicioEm).toBe(
      atual.retiradaEm?.toISOString(),
    );
    const replayDepoisDaRetirada = await post(
      admin.headers,
      `${base}/${osId}/execucao/concluir`,
      comando,
    );
    expect(replayDepoisDaRetirada.statusCode).toBe(201);
    expect(replayDepoisDaRetirada.json()).toMatchObject({
      ordemServicoSituacao: 'ENCERRADA',
      garantia: { inicioEm: atual.retiradaEm?.toISOString() },
      repetido: true,
    });
    const segundaChave = await post(admin.headers, `${base}/${osId}/retirada`, {
      ...retirada,
      chaveIdempotencia: randomUUID(),
    });
    expect(segundaChave.statusCode).toBe(409);
    expect(
      (await post(admin.headers, `${base}/${osId}/execucao/iniciar`, {}))
        .statusCode,
    ).toBe(409);
  });

  it('S04-14 reserva chaves globalmente e mantém replay concorrente da conclusão', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const { base, osId, chaves } = await abrirOsAutorizada(dados, admin);
    expect((await post(admin.headers, `${base}/${osId}/execucao/iniciar`, {})).statusCode).toBe(201);
    const comando = { chaveIdempotencia: randomUUID(), numeroVersao: 1,
      resultadoTecnico: 'Serviço concluído', condicaoFinal: 'Funcionando', garantiaPrazoDias: 90 };
    expect((await post(admin.headers, `${base}/${osId}/execucao/concluir`,
      { ...comando, chaveIdempotencia: chaves.recepcao })).statusCode).toBe(409);
    const respostas = await Promise.all([
      post(admin.headers, `${base}/${osId}/execucao/concluir`, comando),
      post(admin.headers, `${base}/${osId}/execucao/concluir`, comando),
    ]);
    expect(respostas.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(respostas.map((r) => r.json().repetido)
      .sort((a: boolean, b: boolean) => Number(a) - Number(b))).toEqual([false, true]);
    expect((await post(admin.headers, `${base}/${osId}/retirada`, {
      chaveIdempotencia: comando.chaveIdempotencia,
      recebedorIdentificacao: 'Cliente',
    })).statusCode).toBe(409);
    expect(await database.ordemServicoCustodiaEvento.count({
      where: { osId, tipo: 'ENTREGA_CLIENTE' },
    })).toBe(0);
    const retirada = { chaveIdempotencia: randomUUID(), recebedorIdentificacao: 'Cliente', excecaoFinanceira: { confirmada: true, justificativa: 'Pagamento posterior autorizado' } };
    expect((await post(admin.headers, `${base}/${osId}/retirada`, retirada)).statusCode).toBe(201);
    const outra = await abrirOsAutorizada(dados, admin);
    expect((await post(admin.headers, `${outra.base}/${outra.osId}/execucao/iniciar`, {})).statusCode).toBe(201);
    expect((await post(admin.headers, `${outra.base}/${outra.osId}/execucao/concluir`, {
      ...comando, chaveIdempotencia: retirada.chaveIdempotencia,
    })).statusCode).toBe(409);
    expect(await database.ordemServicoReciboEvento.count({ where: { osId } })).toBe(5);
    expect(await database.eventoAuditoria.count({
      where: { entidadeId: osId, acao: 'CONCLUIR_SERVICO_OS' },
    })).toBe(1);
  });

  it('S04-14 fotografa peças aplicadas no recibo sem movimentar estoque ou bloquear conferência pendente', async () => {
    const f = await prepararPeca(5);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const primeiro = await post(f.admin.headers, raiz,
      comandoUsoPeca(f, { quantidade: 3 }));
    const segundo = await post(f.admin.headers, raiz,
      comandoUsoPeca(f, { quantidade: 1 }));
    expect(primeiro.statusCode, primeiro.body).toBe(201);
    expect(segundo.statusCode, segundo.body).toBe(201);
    for (const [usoId, quantidade] of [
      [primeiro.json().uso.id as string, 1],
      [segundo.json().uso.id as string, 1],
    ] as const) {
      const estorno = await post(f.admin.headers, `${raiz}/${usoId}/estornos`, {
        chaveIdempotencia: randomUUID(), quantidade, motivo: 'Peça não aplicada',
      });
      expect(estorno.statusCode, estorno.body).toBe(201);
    }
    const reciboAnterior = await database.ordemServicoReciboEvento.findFirstOrThrow({
      where: { osId: f.osId }, orderBy: { versao: 'desc' },
    });
    const movimentosAntes = await database.movimentoEstoque.count({
      where: { operacaoVinculadaId: f.osId },
    });
    const concluida = await post(f.admin.headers, `${f.base}/${f.osId}/execucao/concluir`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 1,
      resultadoTecnico: 'Serviço concluído', condicaoFinal: 'Funcionando', garantiaPrazoDias: 90,
    });
    expect(concluida.statusCode, concluida.body).toBe(201);
    const recibo = await database.ordemServicoReciboEvento.findFirstOrThrow({
      where: { osId: f.osId }, orderBy: { versao: 'desc' },
    });
    expect((recibo.conteudo as { conclusao: { pecasAplicadas: unknown } })
      .conclusao.pecasAplicadas).toEqual([{
      usoId: primeiro.json().uso.id,
      produtoId: f.produto.id,
      numeroVersao: 1,
      quantidadeAplicada: 2,
    }]);
    expect((await database.ordemServicoReciboEvento.findUniqueOrThrow({
      where: { id: reciboAnterior.id },
    })).conteudo).toEqual(reciboAnterior.conteudo);
    expect(await database.movimentoEstoque.count({
      where: { operacaoVinculadaId: f.osId },
    })).toBe(movimentosAntes);
    expect(await database.ordemServicoPecaConferencia.count({
      where: { osId: f.osId },
    })).toBe(0);
  });

  it('S04-14 impede conclusão durante custódia externa e reverte retirada se auditoria falhar', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const recebida = await post(admin.headers, base, recepcao());
    expect(recebida.statusCode).toBe(201);
    const osId = recebida.json().ordemServico.id as string;
    const terceirizacaoId = randomUUID();
    expect(
      (
        await post(
          admin.headers,
          `${base}/${osId}/propostas`,
          orcamento({
            terceirizacoes: [
              {
                id: terceirizacaoId,
                escopo: 'Troca de tela',
                prestadorAcordado: 'Oficina Alfa',
              },
            ],
          }),
        )
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(admin.headers, `${base}/${osId}/decisoes/presencial`, {
          chaveIdempotencia: randomUUID(),
          numeroVersao: 1,
          tipo: 'AUTORIZADA',
          clienteIdentificacao: 'João',
          referenciaManifestacao: 'Autorizado',
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(admin.headers, `${base}/${osId}/custodia/saida-terceiro`, {
          numeroVersao: 1,
          terceirizacaoId,
          observacao: 'Oficina Alfa',
        })
      ).statusCode,
    ).toBe(201);
    const conclusao = {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      resultadoTecnico: 'Tela substituída',
      condicaoFinal: 'Funcionando', garantiaPrazoDias: 90,
    };
    expect(
      (
        await post(
          admin.headers,
          `${base}/${osId}/execucao/concluir`,
          conclusao,
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(admin.headers, `${base}/${osId}/custodia/retorno-filial`, {
          observacao: 'Aparelho conferido na filial',
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(
          admin.headers,
          `${base}/${osId}/execucao/concluir`,
          conclusao,
        )
      ).statusCode,
    ).toBe(201);

    await pool.query(`CREATE FUNCTION public.test_os97_audit_failure() RETURNS TRIGGER
      LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'REGISTRAR_RETIRADA_OS' THEN
        RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$`);
    await pool.query(`CREATE CONSTRAINT TRIGGER test_os97_audit_failure
      AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION public.test_os97_audit_failure()`);
    const retirada = {
      chaveIdempotencia: randomUUID(),
      recebedorIdentificacao: 'João',
      excecaoFinanceira: { confirmada: true, justificativa: 'Pagamento posterior autorizado' },
    };
    try {
      const falha = await post(
        admin.headers,
        `${base}/${osId}/retirada`,
        retirada,
      );
      expect(falha.statusCode).toBe(500);
      expect(falha.body).not.toContain('falha controlada');
      const os = await database.ordemServico.findUniqueOrThrow({
        where: { id: osId },
      });
      expect(os).toMatchObject({
        situacao: 'PRONTA_PARA_RETIRADA',
        retiradaChave: null,
        retiradaEm: null,
      });
      expect(
        await database.ordemServicoCustodiaEvento.count({
          where: { osId, tipo: 'ENTREGA_CLIENTE' },
        }),
      ).toBe(0);
      expect(
        await database.ordemServicoReciboEvento.count({ where: { osId } }),
      ).toBe(4);
    } finally {
      await pool.query(
        'DROP TRIGGER test_os97_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_os97_audit_failure()');
    }
    expect(
      (await post(admin.headers, `${base}/${osId}/retirada`, retirada))
        .statusCode,
    ).toBe(201);
  });

  it('S04-14 exige autorização da versão material vigente antes de concluir', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const { base, osId } = await abrirOsAutorizada(dados, admin, 'Termos v1');
    expect((await post(admin.headers, `${base}/${osId}/execucao/iniciar`, {})).statusCode).toBe(201);
    const nova = await post(admin.headers, `${base}/${osId}/propostas`,
      orcamento({ condicoesGarantia: 'Termos v2', condicoes: 'Novo escopo' }));
    expect(nova.statusCode, nova.body).toBe(201);
    const conclusao = { chaveIdempotencia: randomUUID(), numeroVersao: 1,
      resultadoTecnico: 'Reparo efetuado', condicaoFinal: 'Funcionando', garantiaPrazoDias: 90 };
    expect((await post(admin.headers, `${base}/${osId}/execucao/concluir`, conclusao)).statusCode).toBe(409);
    expect((await database.ordemServico.findUniqueOrThrow({ where: { id: osId } })).garantiaPropostaId).toBeNull();
    expect((await post(admin.headers, `${base}/${osId}/decisoes/presencial`, {
      chaveIdempotencia: randomUUID(), numeroVersao: 2, tipo: 'AUTORIZADA',
      clienteIdentificacao: 'João', referenciaManifestacao: 'Termos v2 autorizados',
    })).statusCode).toBe(201);
    expect((await post(admin.headers, `${base}/${osId}/execucao/iniciar`, {})).statusCode).toBe(201);
    const final = await post(admin.headers, `${base}/${osId}/execucao/concluir`,
      { ...conclusao, numeroVersao: 2 });
    expect(final.statusCode, final.body).toBe(201);
    expect(final.json().garantia.termos).toBe('Termos v2');
  });

  it('S04-14 recusa reparo e entrega sem garantia; nega ator, filial e tenant indevidos', async () => {
    const dados = await tenant();
    const outroTenant = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const outraFilial = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[1].id,
    );
    const adminAlheio = await session('ADMINISTRADOR', outroTenant.empresa.id);
    const superAdmin = await session('SUPER_ADMIN', null);
    const { base, osId } = await abrirOsAutorizada(dados, admin);
    const inicio = await post(
      admin.headers,
      `${base}/${osId}/execucao/iniciar`,
      {},
    );
    expect(inicio.statusCode).toBe(201);
    const conclusao = {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      resultadoTecnico: 'Testado',
      condicaoFinal: 'Pronto', garantiaPrazoDias: 90,
    };
    for (const headers of [
      operacional.headers,
      outraFilial.headers,
      adminAlheio.headers,
      superAdmin.headers,
    ]) {
      const resposta = await post(
        headers,
        `${base}/${osId}/execucao/concluir`,
        conclusao,
      );
      expect(resposta.statusCode).toBe(403);
    }
    expect(
      (
        await post(admin.headers, `${base}/${osId}/execucao/concluir`, {
          ...conclusao,
          numeroVersao: 2,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await database.ordemServico.findUniqueOrThrow({ where: { id: osId } }))
        .situacao,
    ).toBe('EM_EXECUCAO');

    const recusada = await post(admin.headers, base, recepcao());
    expect(recusada.statusCode).toBe(201);
    const recusadaId = recusada.json().ordemServico.id as string;
    expect(
      (
        await post(
          admin.headers,
          `${base}/${recusadaId}/propostas`,
          orcamento(),
        )
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(admin.headers, `${base}/${recusadaId}/decisoes/presencial`, {
          chaveIdempotencia: randomUUID(),
          numeroVersao: 1,
          tipo: 'RECUSADA',
          clienteIdentificacao: 'João da Silva',
          referenciaManifestacao: 'Orçamento recusado',
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(
          admin.headers,
          `${base}/${recusadaId}/execucao/concluir`,
          conclusao,
        )
      ).statusCode,
    ).toBe(409);
    const entregue = await post(
      operacional.headers,
      `${base}/${recusadaId}/retirada`,
      {
        chaveIdempotencia: randomUUID(),
        recebedorIdentificacao: 'João da Silva',
      },
    );
    expect(entregue.statusCode, entregue.body).toBe(201);
    const final = await database.ordemServico.findUniqueOrThrow({
      where: { id: recusadaId },
    });
    expect(final).toMatchObject({
      situacao: 'ENCERRADA',
      motivoEncerramento: 'ORCAMENTO_RECUSADO',
      garantiaPropostaId: null,
      garantiaTermos: null,
    });
  });

  async function prepararPeca(saldo = 5) {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const local = await database.localEstoque.findFirstOrThrow({
      where: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        protegido: true,
      },
    });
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
    const entrada = await post(
      admin.headers,
      `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/estoque/movimentos`,
      {
        tipo: 'ENTRADA',
        produtoId: produto.id,
        localId: local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: saldo,
        custoUnitario: '100.00',
        origem: 'Compra teste',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(entrada.statusCode, entrada.body).toBe(201);
    const os = await abrirOsAutorizada(dados, admin);
    await database.ordemServico.update({
      where: { id: os.osId },
      data: { situacao: 'EM_EXECUCAO' },
    });
    return { dados, admin, local, produto, ...os };
  }

  function comandoUsoPeca(
    f: Awaited<ReturnType<typeof prepararPeca>>,
    extra: Record<string, unknown> = {},
  ) {
    return {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: f.produto.id,
      localId: f.local.id,
      quantidade: 1,
      ...extra,
    };
  }

  async function prepararProdutoUnidades(
    dados: Awaited<ReturnType<typeof tenant>>,
    admin: Awaited<ReturnType<typeof session>>,
    localId: string,
    nome: string,
    quantidade: number,
    modoRecebimento: 'ENTRADA' | 'AJUSTE' = 'ENTRADA',
  ) {
    const filialUrl = `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}`;
    const produto = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome,
        controleEstoque: 'UNIDADES',
        precoVenda: '299.90',
      },
    });
    const reconciliacaoUrl = `${filialUrl}/estoque/reconciliacao/${produto.id}`;
    const diagnostico = (
      await requisitar({
        method: 'GET',
        url: reconciliacaoUrl,
        headers: admin.headers,
      })
    ).json();
    const reconciliacaoInicial = await post(
      admin.headers,
      reconciliacaoUrl,
      {
        base: diagnostico.base,
        chaveIdempotencia: randomUUID(),
        justificativa: 'Conferência inicial sem estoque atual',
        locais: diagnostico.locais
          .filter((l: { ativo: boolean }) => l.ativo)
          .map((l: { id: string }) => ({
            localId: l.id,
            contagem: 0,
            unidadesIds: [],
            novas: [],
          })),
        naoEncontradas: [],
      },
    );
    expect(
      reconciliacaoInicial.statusCode,
      reconciliacaoInicial.body,
    ).toBe(201);
    const unidadesIds: string[] = [];
    for (let i = 0; i < quantidade; i++) {
      const criada = await post(
        admin.headers,
        `${filialUrl}/unidades-fisicas`,
        { produtoId: produto.id },
      );
      expect(criada.statusCode, criada.body).toBe(201);
      unidadesIds.push(criada.json().id as string);
    }
    const recebimento = await post(
      admin.headers,
      `${filialUrl}/estoque/movimentos`,
      modoRecebimento === 'ENTRADA'
        ? {
            tipo: 'ENTRADA',
            produtoId: produto.id,
            localId,
            classificacao: 'PROPRIO_LOJA',
            quantidade,
            unidadesIds,
            custoUnitario: '100.00',
            origem: 'Recebimento HTTP de unidades',
            chaveIdempotencia: randomUUID(),
          }
        : {
            tipo: 'AJUSTE',
            sentido: 'AUMENTO',
            produtoId: produto.id,
            localId,
            classificacao: 'PROPRIO_LOJA',
            quantidade,
            unidadesIds,
            justificativa: 'Ajuste positivo auditado HTTP',
            chaveIdempotencia: randomUUID(),
          },
    );
    expect(recebimento.statusCode, recebimento.body).toBe(201);
    return { produto, unidadesIds };
  }

  it('MVP-16 impede consumir em OS uma peça comprometida pela venda', async () => {
    const f = await prepararPeca(1);
    const base = `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}`;
    const caixa = await post(f.admin.headers, base + '/caixas', {
      chaveIdempotencia: randomUUID(),
      fundoInicial: '0.00',
    });
    expect(caixa.statusCode, caixa.body).toBe(201);
    const venda = await post(f.admin.headers, base + '/vendas', {
      chaveIdempotencia: randomUUID(),
      caixaId: caixa.json().caixa.id,
    });
    expect(venda.statusCode, venda.body).toBe(201);
    const item = await post(
      f.admin.headers,
      base + '/vendas/' + venda.json().venda.id + '/itens',
      {
        chaveIdempotencia: randomUUID(),
        versaoEsperada: 1,
        produtoId: f.produto.id,
        localId: f.local.id,
        quantidade: 1,
      },
    );
    expect(item.statusCode, item.body).toBe(201);
    const uso = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f),
    );
    expect(uso.statusCode, uso.body).toBe(409);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);
    expect(
      await database.saldoEstoque.findFirstOrThrow({
        where: { produtoId: f.produto.id },
      }),
    ).toMatchObject({ quantidadeDisponivel: 0, quantidadeReservada: 1 });
  });

  it('S04-13 baixa a peça uma única vez, vincula o movimento e audita sem dados pessoais', async () => {
    const f = await prepararPeca(5);
    const comando = comandoUsoPeca(f);
    const resposta = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comando,
    );
    expect(resposta.statusCode, resposta.body).toBe(201);
    const body = resposta.json();
    expect(body.repetido).toBe(false);
    expect(body.uso).toMatchObject({
      osId: f.osId,
      propostaId: f.propostaId,
      numeroVersao: 1,
      produtoId: f.produto.id,
      localId: f.local.id,
      quantidade: 1,
      unidadesIds: [],
      atorUsuarioId: f.admin.user.id,
    });
    expect(body.uso).not.toHaveProperty('empresaId');
    expect(body.uso).not.toHaveProperty('filialId');
    expect(body.uso).not.toHaveProperty('chaveIdempotencia');
    expect(body.uso).not.toHaveProperty('hashConteudo');

    const movimento = await database.movimentoEstoque.findUniqueOrThrow({
      where: { id: body.uso.movimentoEstoqueId },
    });
    expect(movimento).toMatchObject({
      tipo: 'SAIDA',
      sentido: 'REDUCAO',
      classificacao: 'PROPRIO_LOJA',
      produtoId: f.produto.id,
      localId: f.local.id,
      quantidade: 1,
      operacaoVinculadaId: f.osId,
      atorUsuarioId: f.admin.user.id,
    });
    expect(movimento.unidadesIds).toEqual([]);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(4);
    expect(
      (
        await database.saldoLocal.findFirstOrThrow({
          where: { produtoId: f.produto.id, localId: f.local.id },
        })
      ).quantidade,
    ).toBe(4);

    const auditoria = await database.eventoAuditoria.findFirstOrThrow({
      where: {
        entidade: 'ORDEM_SERVICO_PECA',
        entidadeId: body.uso.id,
        acao: 'CONSUMIR_PECA_OS',
      },
    });
    expect(auditoria).toMatchObject({
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: f.dados.empresa.id,
      filialId: f.dados.filiais[0].id,
      antes: {},
      depois: {
        osId: f.osId,
        propostaId: f.propostaId,
        numeroVersao: 1,
        produtoId: f.produto.id,
        localId: f.local.id,
        quantidade: 1,
        unidadesIds: [],
        movimentoEstoqueId: body.uso.movimentoEstoqueId,
      },
    });
    expect(JSON.stringify(auditoria)).not.toContain('52998224725');
    expect(JSON.stringify(auditoria)).not.toContain('João da Silva');
    expect(
      await database.ordemServicoReciboEvento.count({
        where: { osId: f.osId },
      }),
    ).toBe(3);
    expect(
      (
        await database.ordemServicoReciboEvento.findFirstOrThrow({
          where: { osId: f.osId },
          orderBy: { versao: 'desc' },
        })
      ).versao,
    ).toBe(3);

    const replay = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comando,
    );
    expect(replay.statusCode, replay.body).toBe(201);
    expect(replay.json()).toEqual({ ...body, repetido: true });
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id },
      }),
    ).toBe(2);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { entidade: 'ORDEM_SERVICO_PECA' },
      }),
    ).toBe(1);

    const divergente = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      { ...comando, quantidade: 2 },
    );
    expect(divergente.statusCode).toBe(409);

    const chaveDeOutroComando = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      { ...comando, chaveIdempotencia: f.chaves.recepcao },
    );
    expect(chaveDeOutroComando.statusCode).toBe(409);
    expect(
      await database.ordemServicoPecaUtilizada.count({ where: { osId: f.osId } }),
    ).toBe(1);

    const segundoAdmin = await session('ADMINISTRADOR', f.dados.empresa.id);
    const replayOutroAtor = await post(
      segundoAdmin.headers,
      `${f.base}/${f.osId}/pecas`,
      comando,
    );
    expect(replayOutroAtor.statusCode).toBe(409);

    const outro = await tenant();
    const outroAdmin = await session('ADMINISTRADOR', outro.empresa.id);
    const leituraCruzada = await withRuntimeContext(
      outro.empresa.id,
      outro.filiais[0].id,
      outroAdmin.user.id,
      (client) =>
        client.query<{ total: number }>(
          'SELECT count(*)::int AS total FROM public.ordens_servico_pecas_utilizadas',
        ),
    );
    expect(leituraCruzada.rows[0].total).toBe(0);
  });

  it('S04-13 individualiza unidades e recusa unidade de outro produto', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const local = await database.localEstoque.findFirstOrThrow({
      where: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        protegido: true,
      },
    });
    const {
      produto,
      unidadesIds: [unidadeId],
    } = await prepararProdutoUnidades(
      dados,
      admin,
      local.id,
      'Tela individualizada',
      1,
      'ENTRADA',
    );
    const {
      unidadesIds: [unidadeOutroProdutoId],
    } = await prepararProdutoUnidades(
      dados,
      admin,
      local.id,
      'Outra tela individualizada',
      1,
      'AJUSTE',
    );
    const os = await abrirOsAutorizada(dados, admin);
    await database.ordemServico.update({
      where: { id: os.osId },
      data: { situacao: 'EM_EXECUCAO' },
    });
    const comando = {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: produto.id,
      localId: local.id,
      quantidade: 1,
      unidadesIds: [unidadeId],
    };
    const resposta = await post(
      admin.headers,
      `${os.base}/${os.osId}/pecas`,
      comando,
    );
    expect(resposta.statusCode, resposta.body).toBe(201);
    expect(resposta.json().uso.unidadesIds).toEqual([unidadeId]);
    expect(
      await database.unidadeFisica.findUniqueOrThrow({
        where: { id: unidadeId },
      }),
    ).toMatchObject({ classificacaoAtual: null, localAtualId: null });
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(0);
    const unidadeAlheia = await post(
      admin.headers,
      `${os.base}/${os.osId}/pecas`,
      {
        ...comando,
        chaveIdempotencia: randomUUID(),
        unidadesIds: [unidadeOutroProdutoId],
      },
    );
    expect(unidadeAlheia.statusCode).toBe(409);
  });

  it('S04-13 não consome antes da autorização nem versão substituída', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filiais[0].id);
    const local = await database.localEstoque.findFirstOrThrow({
      where: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        protegido: true,
      },
    });
    const produto = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome: 'Peça antes da autorização',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
      },
    });
    await post(
      admin.headers,
      `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/estoque/movimentos`,
      {
        tipo: 'ENTRADA',
        produtoId: produto.id,
        localId: local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 5,
        custoUnitario: '10.00',
        origem: 'Compra teste',
        chaveIdempotencia: randomUUID(),
      },
    );
    const recebida = await post(admin.headers, base, recepcao());
    expect(recebida.statusCode, recebida.body).toBe(201);
    const osSemDecisao = recebida.json().ordemServico.id as string;
    const publicada = await post(
      admin.headers,
      `${base}/${osSemDecisao}/propostas`,
      orcamento(),
    );
    expect(publicada.statusCode, publicada.body).toBe(201);
    const comando = {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: produto.id,
      localId: local.id,
      quantidade: 1,
    };
    const semAutorizacao = await post(
      admin.headers,
      `${base}/${osSemDecisao}/pecas`,
      comando,
    );
    expect(semAutorizacao.statusCode).toBe(409);

    const v2 = await post(
      admin.headers,
      `${base}/${osSemDecisao}/propostas`,
      orcamento({
        itens: [
          {
            descricao: 'Outra peça',
            quantidade: 1,
            valorUnitario: '399.90',
          },
        ],
      }),
    );
    expect(v2.statusCode, v2.body).toBe(201);
    const versaoSubstituida = await post(
      admin.headers,
      `${base}/${osSemDecisao}/pecas`,
      { ...comando, chaveIdempotencia: randomUUID() },
    );
    expect(versaoSubstituida.statusCode).toBe(409);

    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(0);
  });

  it('S04-13 exige OS em execução, versão autorizada e perfil permitido', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const local = await database.localEstoque.findFirstOrThrow({
      where: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        protegido: true,
      },
    });
    const produto = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome: 'Peça para estado',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
      },
    });
    const ajustePositivo = await post(
      admin.headers,
      `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}/estoque/movimentos`,
      {
        tipo: 'AJUSTE',
        sentido: 'AUMENTO',
        produtoId: produto.id,
        localId: local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 5,
        justificativa: 'Ajuste positivo auditado de estoque inicial',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(ajustePositivo.statusCode, ajustePositivo.body).toBe(201);
    const os = await abrirOsAutorizada(dados, admin);
    const comando = {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: produto.id,
      localId: local.id,
      quantidade: 1,
    };

    const semExecucao = await post(
      admin.headers,
      `${os.base}/${os.osId}/pecas`,
      comando,
    );
    expect(semExecucao.statusCode).toBe(409);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);

    await database.ordemServico.update({
      where: { id: os.osId },
      data: { situacao: 'EM_EXECUCAO' },
    });
    const versaoErrada = await post(
      admin.headers,
      `${os.base}/${os.osId}/pecas`,
      { ...comando, chaveIdempotencia: randomUUID(), numeroVersao: 2 },
    );
    expect(versaoErrada.statusCode).toBe(409);

    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const negadoOperacional = await post(
      operacional.headers,
      `${os.base}/${os.osId}/pecas`,
      { ...comando, chaveIdempotencia: randomUUID() },
    );
    expect(negadoOperacional.statusCode).toBe(403);

    const superAdmin = await session('SUPER_ADMIN', null);
    const negadoSuperAdmin = await post(
      superAdmin.headers,
      `${os.base}/${os.osId}/pecas`,
      { ...comando, chaveIdempotencia: randomUUID() },
    );
    expect(negadoSuperAdmin.statusCode).toBe(403);

    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(5);
  });

  it('S04-13 recusa saldo insuficiente, produto de outro tenant e local inativo', async () => {
    const f = await prepararPeca(1);
    const primeira = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f),
    );
    expect(primeira.statusCode, primeira.body).toBe(201);

    const semSaldo = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f),
    );
    expect(semSaldo.statusCode).toBe(409);
    expect(semSaldo.json().code).toBe('CONFLICT');

    const outro = await tenant();
    const produtoOutroTenant = await database.produto.create({
      data: {
        empresaId: outro.empresa.id,
        filialId: outro.filiais[0].id,
        categoriaId: outro.categoria.id,
        nome: 'Peça de outro tenant',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
      },
    });
    const cruzado = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f, { produtoId: produtoOutroTenant.id }),
    );
    expect(cruzado.statusCode).toBe(404);
    expect(cruzado.json().code).toBe('NOT_FOUND');

    const localInativo = await database.localEstoque.create({
      data: {
        empresaId: f.dados.empresa.id,
        filialId: f.dados.filiais[0].id,
        codigo: 'INATIVO',
        descricao: 'Local inativo',
        ativo: false,
      },
    });
    const inativo = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f, { localId: localInativo.id }),
    );
    expect(inativo.statusCode).toBe(409);

    expect(await database.ordemServicoPecaUtilizada.count()).toBe(1);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(0);
  });

  it('S04-13 recusa peça inexistente, excluída, de outra filial e UNIDADES sem reconciliação', async () => {
    const f = await prepararPeca(5);
    const inexistente = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f, { produtoId: randomUUID() }),
    );
    expect(inexistente.statusCode).toBe(404);
    expect(inexistente.json().code).toBe('NOT_FOUND');

    const produtoExcluido = await database.produto.create({
      data: {
        empresaId: f.dados.empresa.id,
        filialId: f.dados.filiais[0].id,
        categoriaId: f.dados.categoria.id,
        nome: 'Peça excluída',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
        excluidoEm: new Date(),
      },
    });
    const excluido = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f, { produtoId: produtoExcluido.id }),
    );
    expect(excluido.statusCode).toBe(404);

    const produtoOutraFilial = await database.produto.create({
      data: {
        empresaId: f.dados.empresa.id,
        filialId: f.dados.filiais[1].id,
        categoriaId: f.dados.categoria.id,
        nome: 'Peça de outra filial',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '10.00',
      },
    });
    const outraFilial = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f, { produtoId: produtoOutraFilial.id }),
    );
    expect(outraFilial.statusCode).toBe(404);

    const produtoUnidades = await database.produto.create({
      data: {
        empresaId: f.dados.empresa.id,
        filialId: f.dados.filiais[0].id,
        categoriaId: f.dados.categoria.id,
        nome: 'Peça individualizada sem reconciliação',
        controleEstoque: 'UNIDADES',
        precoVenda: '10.00',
      },
    });
    const semReconciliacao = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comandoUsoPeca(f, {
        produtoId: produtoUnidades.id,
        unidadesIds: [randomUUID()],
      }),
    );
    expect(semReconciliacao.statusCode).toBe(409);

    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(0);
  });

  it('S04-13 serializa concorrência e repetição sem saldo negativo ou dupla baixa', async () => {
    const f = await prepararPeca(1);
    const [a, b] = await Promise.all([
      post(
        f.admin.headers,
        `${f.base}/${f.osId}/pecas`,
        comandoUsoPeca(f),
      ),
      post(
        f.admin.headers,
        `${f.base}/${f.osId}/pecas`,
        comandoUsoPeca(f),
      ),
    ]);
    expect([a.statusCode, b.statusCode].sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(1);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(0);

    const g = await prepararPeca(1);
    const comando = comandoUsoPeca(g);
    const [mesmaA, mesmaB] = await Promise.all([
      post(g.admin.headers, `${g.base}/${g.osId}/pecas`, comando),
      post(g.admin.headers, `${g.base}/${g.osId}/pecas`, comando),
    ]);
    expect(mesmaA.statusCode).toBe(201);
    expect(mesmaB.statusCode).toBe(201);
    const resultados = [mesmaA.json(), mesmaB.json()];
    expect(resultados.filter((resultado) => resultado.repetido === false)).toHaveLength(1);
    expect(resultados.filter((resultado) => resultado.repetido === true)).toHaveLength(1);
    expect(
      await database.ordemServicoPecaUtilizada.count({
        where: { osId: g.osId },
      }),
    ).toBe(1);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: g.produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(1);
  });

  it('S04-13 concorrência entre OSs distintas não deixa saldo negativo', async () => {
    const f = await prepararPeca(1);
    const outra = await abrirOsAutorizada(f.dados, f.admin);
    await database.ordemServico.update({
      where: { id: outra.osId },
      data: { situacao: 'EM_EXECUCAO' },
    });
    const comando = () => ({
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: f.produto.id,
      localId: f.local.id,
      quantidade: 1,
    });
    const [a, b] = await Promise.all([
      post(f.admin.headers, `${f.base}/${f.osId}/pecas`, comando()),
      post(f.admin.headers, `${outra.base}/${outra.osId}/pecas`, comando()),
    ]);
    expect([a.statusCode, b.statusCode].sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(0);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(1);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: {
          entidade: 'ORDEM_SERVICO_PECA',
          acao: 'CONSUMIR_PECA_OS',
        },
      }),
    ).toBe(1);
  });

  it('S04-13 concorrência com saída geral de estoque não deixa saldo negativo', async () => {
    const f = await prepararPeca(1);
    const [peca, saida] = await Promise.all([
      post(
        f.admin.headers,
        `${f.base}/${f.osId}/pecas`,
        comandoUsoPeca(f),
      ),
      post(
        f.admin.headers,
        `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}/estoque/movimentos`,
        {
          tipo: 'SAIDA',
          produtoId: f.produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          destino: 'Saída geral concorrente',
          chaveIdempotencia: randomUUID(),
        },
      ),
    ]);
    expect([peca.statusCode, saida.statusCode].sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(0);
    expect(
      (
        await database.saldoLocal.findFirstOrThrow({
          where: { produtoId: f.produto.id, localId: f.local.id },
        })
      ).quantidade,
    ).toBe(0);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(1);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(
      peca.statusCode === 201 ? 1 : 0,
    );
  });

  it('S04-13 falha de auditoria reverte estoque, uso, movimento e chave', async () => {
    const f = await prepararPeca(5);
    const comando = comandoUsoPeca(f);
    await database.$executeRawUnsafe(
      `CREATE FUNCTION public.teste_falha_peca() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN IF NEW.acao = 'CONSUMIR_PECA_OS' THEN
         RAISE EXCEPTION 'falha de auditoria de peça';
       END IF; RETURN NEW; END $$`,
    );
    await database.$executeRawUnsafe(
      `CREATE TRIGGER teste_falha_peca BEFORE INSERT ON public.eventos_auditoria
       FOR EACH ROW EXECUTE FUNCTION public.teste_falha_peca()`,
    );
    try {
      const resposta = await post(
        f.admin.headers,
        `${f.base}/${f.osId}/pecas`,
        comando,
      );
      expect(resposta.statusCode).toBe(500);
    } finally {
      await database.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS teste_falha_peca ON public.eventos_auditoria',
      );
      await database.$executeRawUnsafe(
        'DROP FUNCTION IF EXISTS public.teste_falha_peca()',
      );
    }
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(0);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id, tipo: 'SAIDA' },
      }),
    ).toBe(0);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(5);
    expect(
      await database.chaveOs.count({
        where: { chave: comando.chaveIdempotencia },
      }),
    ).toBe(0);
    expect(
      await database.chaveEstoque.count({
        where: { chave: comando.chaveIdempotencia },
      }),
    ).toBe(0);
    expect(
      (
        await database.saldoLocal.findFirstOrThrow({
          where: { produtoId: f.produto.id, localId: f.local.id },
        })
      ).quantidade,
    ).toBe(5);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: f.produto.id },
      }),
    ).toBe(1);
    expect(
      await database.ordemServicoReciboEvento.count({
        where: { osId: f.osId },
      }),
    ).toBe(3);

    const retry = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/pecas`,
      comando,
    );
    expect(retry.statusCode, retry.body).toBe(201);
    expect(await database.ordemServicoPecaUtilizada.count()).toBe(1);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: f.produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(4);
    expect(
      await database.chaveEstoque.count({
        where: { chave: comando.chaveIdempotencia },
      }),
    ).toBe(1);
  });

  it('D13 estorno parcial, conferência mista e leitura preservam o consumo original', async () => {
    const f = await prepararPeca(5);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const consumo = await post(f.admin.headers, raiz, comandoUsoPeca(f, { quantidade: 3 }));
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    const movimentoSaidaId = consumo.json().uso.movimentoEstoqueId as string;
    const comandoEstorno = { chaveIdempotencia: randomUUID(), quantidade: 2, motivo: 'Correção do apontamento' };
    const estorno = await post(f.admin.headers, `${raiz}/${usoId}/estornos`, comandoEstorno);
    expect(estorno.statusCode, estorno.body).toBe(201);
    expect(estorno.json().conferencia).toEqual({ apta: 0, inapta: 0, pendente: 2 });
    const estornoId = estorno.json().estorno.id as string;
    const repetido = await post(f.admin.headers, `${raiz}/${usoId}/estornos`, comandoEstorno);
    expect(repetido.statusCode).toBe(201);
    expect(repetido.json().repetido).toBe(true);
    const segundoAdmin = await session('ADMINISTRADOR', f.dados.empresa.id);
    expect((await post(segundoAdmin.headers, `${raiz}/${usoId}/estornos`, comandoEstorno)).statusCode).toBe(409);
    expect((await post(f.admin.headers, `${raiz}/${usoId}/estornos`,
      { ...comandoEstorno, quantidade: 1 })).statusCode).toBe(409);
    const inapta = await post(f.admin.headers, `${raiz}/estornos/${estornoId}/conferencias`, {
      chaveIdempotencia: randomUUID(), condicao: 'INAPTA', quantidade: 1,
      observacao: 'Peça danificada na retirada',
    });
    expect(inapta.statusCode, inapta.body).toBe(201);
    expect(inapta.json().conferencia.movimentoEntradaId).toBeNull();
    const apta = await post(f.admin.headers, `${raiz}/estornos/${estornoId}/conferencias`, {
      chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 1,
      localId: f.local.id,
    });
    expect(apta.statusCode, apta.body).toBe(201);
    const entradaId = apta.json().conferencia.movimentoEntradaId as string;
    expect(await database.movimentoEstoque.findUniqueOrThrow({ where: { id: entradaId } })).toMatchObject({
      tipo: 'ENTRADA', quantidade: 1, produtoId: f.produto.id,
      localId: f.local.id, operacaoVinculadaId: estornoId,
    });
    expect((await database.movimentoEstoque.findUniqueOrThrow({ where: { id: movimentoSaidaId } })).tipo).toBe('SAIDA');
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(3);
    expect((await database.saldoLocal.findFirstOrThrow({ where: {
      produtoId: f.produto.id, localId: f.local.id,
    } })).quantidade).toBe(3);
    const operador = await session('OPERACIONAL', f.dados.empresa.id, f.dados.filiais[0].id);
    const leitura = await requisitar({ method: 'GET', url: raiz, headers: operador.headers });
    expect(leitura.statusCode, leitura.body).toBe(200);
    expect(leitura.json()).toMatchObject({
      total: 1,
      itens: [{ quantidadeEstornada: 2, quantidadeAplicada: 1,
        quantidadeDevolvida: 1, quantidadeInapta: 1, quantidadePendente: 0,
        estornos: [{ id: estornoId, motivo: 'Correção do apontamento',
          conferencias: [{ condicao: 'INAPTA' }, { condicao: 'APTA', movimentoEntradaId: entradaId }],
        }],
      }],
    });
    expect(leitura.body).not.toContain('52998224725');
    expect(leitura.body).not.toContain('João da Silva');
    expect(await database.eventoAuditoria.count({ where: {
      entidade: { in: ['ORDEM_SERVICO_PECA_ESTORNO', 'ORDEM_SERVICO_PECA_CONFERENCIA'] },
    } })).toBe(3);
  });

  it('D13 serializa estornos e conferências sem exceder quantidades', async () => {
    const f = await prepararPeca(2);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const consumo = await post(f.admin.headers, raiz, comandoUsoPeca(f, { quantidade: 2 }));
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    const estornar = () => post(f.admin.headers, `${raiz}/${usoId}/estornos`, {
      chaveIdempotencia: randomUUID(), quantidade: 2, motivo: 'Correção concorrente',
    });
    const [a, b] = await Promise.all([estornar(), estornar()]);
    expect([a.statusCode, b.statusCode].sort((x, y) => x - y)).toEqual([201, 409]);
    const estornoId = (a.statusCode === 201 ? a : b).json().estorno.id as string;
    const operador = await session('OPERACIONAL', f.dados.empresa.id, f.dados.filiais[0].id);
    expect((await post(operador.headers, `${raiz}/estornos/${estornoId}/conferencias`, {
      chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 1, localId: f.local.id,
    })).statusCode).toBe(403);
    const conferir = () => post(f.admin.headers, `${raiz}/estornos/${estornoId}/conferencias`, {
      chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 2, localId: f.local.id,
    });
    const [c, d] = await Promise.all([conferir(), conferir()]);
    expect([c.statusCode, d.statusCode].sort((x, y) => x - y)).toEqual([201, 409]);
    expect(await database.ordemServicoPecaEstorno.count()).toBe(1);
    expect(await database.ordemServicoPecaConferencia.count()).toBe(1);
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(2);
  });

  it('D13 bloqueia correção por perfil, escopo e conclusão técnica; aceita versão histórica aberta', async () => {
    const f = await prepararPeca(3);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const consumo = await post(f.admin.headers, raiz, comandoUsoPeca(f));
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    const caminho = `${raiz}/${usoId}/estornos`;
    const comando = { chaveIdempotencia: randomUUID(), quantidade: 1, motivo: 'Correção da peça usada' };
    const operador = await session('OPERACIONAL', f.dados.empresa.id, f.dados.filiais[0].id);
    expect((await post(operador.headers, caminho, comando)).statusCode).toBe(403);
    const superAdmin = await session('SUPER_ADMIN', null);
    expect((await post(superAdmin.headers, caminho, comando)).statusCode).toBe(403);
    const outro = await tenant();
    const adminAlheio = await session('ADMINISTRADOR', outro.empresa.id);
    expect((await post(adminAlheio.headers, caminho, comando)).statusCode).toBe(403);
    const outraFilial = `${url(f.dados.empresa.id, f.dados.filiais[1].id)}/${f.osId}/pecas/${usoId}/estornos`;
    expect((await post(f.admin.headers, outraFilial, comando)).statusCode).toBe(404);
    const v2 = await post(
      f.admin.headers,
      `${f.base}/${f.osId}/propostas`,
      orcamento({
        diagnostico: 'Constatado dano adicional no cabo flat durante execução.',
        itens: [
          {
            descricao: 'Tela original e cabo flat',
            quantidade: 1,
            valorUnitario: '399.90',
          },
        ],
      }),
    );
    expect(v2.statusCode, v2.body).toBe(201);
    expect(v2.json()).toMatchObject({
      ordemServicoSituacao: 'AGUARDANDO_DECISAO',
      proposta: { numeroVersao: 2, situacao: 'AGUARDANDO_DECISAO' },
    });
    const detalheAposV2 = await requisitar({
      method: 'GET',
      url: `${f.base}/${f.osId}`,
      headers: f.admin.headers,
    });
    expect(detalheAposV2.statusCode, detalheAposV2.body).toBe(200);
    expect(detalheAposV2.json().propostas).toEqual([
      expect.objectContaining({
        id: f.propostaId,
        numeroVersao: 1,
        situacao: 'SUBSTITUIDA',
      }),
      expect.objectContaining({
        numeroVersao: 2,
        situacao: 'AGUARDANDO_DECISAO',
      }),
    ]);
    const estorno = await post(f.admin.headers, caminho, comando);
    expect(estorno.statusCode, estorno.body).toBe(201);
    expect(
      await database.ordemServicoPecaUtilizada.findUniqueOrThrow({
        where: { id: usoId },
      }),
    ).toMatchObject({
      propostaId: f.propostaId,
      numeroVersao: 1,
      quantidade: 1,
    });
    expect(
      (
        await database.ordemServicoProposta.findUniqueOrThrow({
          where: { id: f.propostaId },
        })
      ).situacao,
    ).toBe('SUBSTITUIDA');
    expect(
      (
        await post(
          f.admin.headers,
          raiz,
          comandoUsoPeca(f, { numeroVersao: 1 }),
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(
          f.admin.headers,
          raiz,
          comandoUsoPeca(f, { numeroVersao: 2 }),
        )
      ).statusCode,
    ).toBe(409);
    const concluida = await prepararPeca(2);
    const raizConcluida = `${concluida.base}/${concluida.osId}/pecas`;
    const usoConcluido = await post(concluida.admin.headers, raizConcluida, comandoUsoPeca(concluida));
    expect(usoConcluido.statusCode, usoConcluido.body).toBe(201);
    await database.ordemServico.update({ where: { id: concluida.osId }, data: { situacao: 'PRONTA_PARA_RETIRADA' } });
    expect((await post(concluida.admin.headers,
      `${raizConcluida}/${usoConcluido.json().uso.id}/estornos`,
      { ...comando, chaveIdempotencia: randomUUID() })).statusCode).toBe(409);
    const leituraAlheia = await requisitar({ method: 'GET', url: raiz, headers: adminAlheio.headers });
    expect(leituraAlheia.statusCode).toBe(403);
    expect((await requisitar({ method: 'GET', url: raiz, headers: superAdmin.headers })).statusCode).toBe(403);
  });

  it('D13 falha de auditoria reverte estorno e permite retry da mesma chave', async () => {
    const f = await prepararPeca(2);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const consumo = await post(f.admin.headers, raiz, comandoUsoPeca(f));
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    const comando = { chaveIdempotencia: randomUUID(), quantidade: 1, motivo: 'Correção auditada' };
    await database.$executeRawUnsafe(`CREATE FUNCTION public.teste_falha_estorno() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'ESTORNAR_PECA_OS' THEN
      RAISE EXCEPTION 'falha estorno'; END IF; RETURN NEW; END $$`);
    await database.$executeRawUnsafe(`CREATE TRIGGER teste_falha_estorno BEFORE INSERT ON public.eventos_auditoria
      FOR EACH ROW EXECUTE FUNCTION public.teste_falha_estorno()`);
    try {
      expect((await post(f.admin.headers, `${raiz}/${usoId}/estornos`, comando)).statusCode).toBe(500);
    } finally {
      await database.$executeRawUnsafe('DROP TRIGGER IF EXISTS teste_falha_estorno ON public.eventos_auditoria');
      await database.$executeRawUnsafe('DROP FUNCTION IF EXISTS public.teste_falha_estorno()');
    }
    expect(await database.ordemServicoPecaEstorno.count()).toBe(0);
    expect(await database.chaveOs.count({ where: { chave: comando.chaveIdempotencia } })).toBe(0);
    expect((await post(f.admin.headers, `${raiz}/${usoId}/estornos`, comando)).statusCode).toBe(201);
  });

  it('D13 consumo e transferência do mesmo local não perdem saldo', async () => {
    const f = await prepararPeca(1);
    const destino = await database.localEstoque.create({ data: {
      empresaId: f.dados.empresa.id, filialId: f.dados.filiais[0].id,
      codigo: 'BALCAO', descricao: 'Balcão',
    } });
    const [consumo, transferencia] = await Promise.all([
      post(f.admin.headers, `${f.base}/${f.osId}/pecas`, comandoUsoPeca(f)),
      post(f.admin.headers,
        `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}/locais/movimentos`, {
          produtoId: f.produto.id, origemLocalId: f.local.id,
          destinoLocalId: destino.id, quantidade: 1, chaveIdempotencia: randomUUID(),
        }),
    ]);
    expect([consumo.statusCode, transferencia.statusCode].sort((x, y) => x - y)).toEqual([201, 409]);
    const saldos = await database.saldoLocal.findMany({ where: { produtoId: f.produto.id } });
    expect(saldos.reduce((sum, saldo) => sum + saldo.quantidade, 0))
      .toBe(consumo.statusCode === 201 ? 0 : 1);
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(consumo.statusCode === 201 ? 0 : 1);
  });

  it('D13 estorno integral em parcelas e conferência excessiva não alteram estoque', async () => {
    const f = await prepararPeca(3);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const consumo = await post(f.admin.headers, raiz, comandoUsoPeca(f, { quantidade: 3 }));
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    const estornar = (quantidade: number) => post(f.admin.headers, `${raiz}/${usoId}/estornos`, {
      chaveIdempotencia: randomUUID(), quantidade, motivo: 'Acerto do consumo',
    });
    expect((await estornar(1)).statusCode).toBe(201);
    const final = await estornar(2);
    expect(final.statusCode, final.body).toBe(201);
    expect((await estornar(1)).statusCode).toBe(409);
    const destino = `${raiz}/estornos/${final.json().estorno.id}/conferencias`;
    expect((await post(f.admin.headers, destino, {
      chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 3, localId: f.local.id,
    })).statusCode).toBe(409);
    const comando = {
      chaveIdempotencia: randomUUID(), condicao: 'INAPTA', quantidade: 2,
      observacao: 'Material sem condições de uso',
    };
    const conferencia = await post(f.admin.headers, destino, comando);
    expect(conferencia.statusCode, conferencia.body).toBe(201);
    expect((await post(f.admin.headers, destino, comando)).json().repetido).toBe(true);
    expect((await post(f.admin.headers, destino, { ...comando, quantidade: 1 })).statusCode).toBe(409);
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(0);
    expect(await database.movimentoEstoque.count({ where: {
      produtoId: f.produto.id, tipo: 'ENTRADA', operacaoVinculadaId: final.json().estorno.id,
    } })).toBe(0);
  });

  it('D13 falha da auditoria de conferência reverte entrada e permite retry', async () => {
    const f = await prepararPeca(1);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const uso = await post(f.admin.headers, raiz, comandoUsoPeca(f));
    expect(uso.statusCode, uso.body).toBe(201);
    const estorno = await post(f.admin.headers, `${raiz}/${uso.json().uso.id}/estornos`, {
      chaveIdempotencia: randomUUID(), quantidade: 1, motivo: 'Peça não aplicada',
    });
    expect(estorno.statusCode, estorno.body).toBe(201);
    const estornoId = estorno.json().estorno.id as string;
    const destino = `${raiz}/estornos/${estornoId}/conferencias`;
    const comando = {
      chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 1, localId: f.local.id,
    };
    await database.$executeRawUnsafe(`CREATE FUNCTION public.teste_falha_conferencia() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'CONFERIR_PECA_OS' THEN
      RAISE EXCEPTION 'falha conferencia'; END IF; RETURN NEW; END $$`);
    await database.$executeRawUnsafe(`CREATE TRIGGER teste_falha_conferencia BEFORE INSERT ON public.eventos_auditoria
      FOR EACH ROW EXECUTE FUNCTION public.teste_falha_conferencia()`);
    try {
      expect((await post(f.admin.headers, destino, comando)).statusCode).toBe(500);
    } finally {
      await database.$executeRawUnsafe('DROP TRIGGER IF EXISTS teste_falha_conferencia ON public.eventos_auditoria');
      await database.$executeRawUnsafe('DROP FUNCTION IF EXISTS public.teste_falha_conferencia()');
    }
    expect(await database.ordemServicoPecaConferencia.count()).toBe(0);
    expect(await database.movimentoEstoque.count({ where: { operacaoVinculadaId: estornoId } })).toBe(0);
    expect(await database.chaveOs.count({ where: { chave: comando.chaveIdempotencia } })).toBe(0);
    expect(await database.chaveEstoque.count({ where: { chave: comando.chaveIdempotencia } })).toBe(0);
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(0);
    expect((await post(f.admin.headers, destino, comando)).statusCode).toBe(201);
  });

  it('D13 RLS das correções protege leitura e impede mutação de histórico', async () => {
    const f = await prepararPeca(1);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const uso = await post(f.admin.headers, raiz, comandoUsoPeca(f));
    const estorno = await post(f.admin.headers, `${raiz}/${uso.json().uso.id}/estornos`, {
      chaveIdempotencia: randomUUID(), quantidade: 1, motivo: 'Acerto auditado',
    });
    const estornoId = estorno.json().estorno.id as string;
    const conferencia = await post(f.admin.headers, `${raiz}/estornos/${estornoId}/conferencias`, {
      chaveIdempotencia: randomUUID(), condicao: 'INAPTA', quantidade: 1,
      observacao: 'Material descartado',
    });
    expect(conferencia.statusCode, conferencia.body).toBe(201);
    const outro = await tenant();
    const adminAlheio = await session('ADMINISTRADOR', outro.empresa.id);
    const leitura = await withRuntimeContext(outro.empresa.id, outro.filiais[0].id,
      adminAlheio.user.id, (client) => client.query(
        'SELECT count(*)::int AS total FROM public.ordens_servico_pecas_estornos'));
    expect(leitura.rows[0].total).toBe(0);
    const semContexto = await runtime.query(
      'SELECT count(*)::int AS total FROM public.ordens_servico_pecas_conferencias');
    expect(semContexto.rows[0].total).toBe(0);
    const privilegios = await runtime.query(`SELECT
      has_table_privilege('korus_runtime', 'public.ordens_servico_pecas_estornos', 'UPDATE') AS atualizar_estorno,
      has_table_privilege('korus_runtime', 'public.ordens_servico_pecas_estornos', 'DELETE') AS excluir_estorno,
      has_table_privilege('korus_runtime', 'public.ordens_servico_pecas_conferencias', 'UPDATE') AS atualizar_conferencia,
      has_table_privilege('korus_runtime', 'public.ordens_servico_pecas_conferencias', 'DELETE') AS excluir_conferencia`);
    expect(Object.values(privilegios.rows[0])).toEqual([false, false, false, false]);
    await expect(withRuntimeContext(outro.empresa.id, outro.filiais[0].id,
      adminAlheio.user.id, (client) => client.query(`INSERT INTO public.ordens_servico_pecas_estornos
        (id, empresa_id, filial_id, os_id, uso_id, movimento_saida_id, quantidade,
         motivo, chave_idempotencia, hash_conteudo, ator_usuario_id)
        VALUES ($1,$2,$3,$4,$5,$6,1,'Vínculo cruzado',$7,$8,$9)`, [
        randomUUID(), outro.empresa.id, outro.filiais[0].id, f.osId,
        uso.json().uso.id, uso.json().uso.movimentoEstoqueId,
        randomUUID(), 'a'.repeat(64), adminAlheio.user.id,
      ]))).rejects.toThrow();
    expect(await database.ordemServicoPecaEstorno.count()).toBe(1);
    expect((await requisitar({ method: 'GET', url: raiz, headers: adminAlheio.headers })).statusCode).toBe(403);
  });

  it('D13 corrige unidades individualizadas sem duplicar identidade ou devolução', async () => {
    const f = await prepararPeca(1);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const { produto, unidadesIds } = await prepararProdutoUnidades(
      f.dados,
      f.admin,
      f.local.id,
      'Tela serializada D13',
      2,
      'ENTRADA',
    );
    const {
      unidadesIds: [outraUnidadeId],
    } = await prepararProdutoUnidades(
      f.dados,
      f.admin,
      f.local.id,
      'Outra tela serializada D13',
      1,
      'AJUSTE',
    );
    const consumo = await post(f.admin.headers, raiz, {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: produto.id,
      localId: f.local.id,
      quantidade: 2,
      unidadesIds,
    });
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    const estornar = (unidadeId: string) =>
      post(f.admin.headers, `${raiz}/${usoId}/estornos`, {
        chaveIdempotencia: randomUUID(),
        quantidade: 1,
        motivo: 'Peça não instalada',
        unidadesIds: [unidadeId],
      });
    expect((await estornar(outraUnidadeId)).statusCode).toBe(409);
    const estorno = await estornar(unidadesIds[0]);
    expect(estorno.statusCode, estorno.body).toBe(201);
    expect((await estornar(unidadesIds[0])).statusCode).toBe(409);
    const estornoId = estorno.json().estorno.id as string;
    const destino = `${raiz}/estornos/${estornoId}/conferencias`;
    expect(
      (
        await post(f.admin.headers, destino, {
          chaveIdempotencia: randomUUID(),
          condicao: 'APTA',
          quantidade: 1,
          unidadesIds: [unidadesIds[1]],
          localId: f.local.id,
        })
      ).statusCode,
    ).toBe(409);
    const localInativo = await database.localEstoque.create({
      data: {
        empresaId: f.dados.empresa.id,
        filialId: f.dados.filiais[0].id,
        codigo: 'INATIVO_D13',
        descricao: 'Local inativo D13',
        ativo: false,
      },
    });
    expect(
      (
        await post(f.admin.headers, destino, {
          chaveIdempotencia: randomUUID(),
          condicao: 'APTA',
          quantidade: 1,
          unidadesIds: [unidadesIds[0]],
          localId: localInativo.id,
        })
      ).statusCode,
    ).toBe(409);
    const apta = await post(f.admin.headers, destino, {
      chaveIdempotencia: randomUUID(),
      condicao: 'APTA',
      quantidade: 1,
      unidadesIds: [unidadesIds[0]],
      localId: f.local.id,
    });
    expect(apta.statusCode, apta.body).toBe(201);
    expect(
      (
        await post(f.admin.headers, destino, {
          chaveIdempotencia: randomUUID(),
          condicao: 'INAPTA',
          quantidade: 1,
          unidadesIds: [unidadesIds[0]],
          observacao: 'Duplicidade',
        })
      ).statusCode,
    ).toBe(409);
    const localDestino = await database.localEstoque.create({
      data: {
        empresaId: f.dados.empresa.id,
        filialId: f.dados.filiais[0].id,
        codigo: 'VITRINE_D13',
        descricao: 'Vitrine D13',
      },
    });
    const transferencia = await post(
      f.admin.headers,
      `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}/locais/movimentos`,
      {
        produtoId: produto.id,
        origemLocalId: f.local.id,
        destinoLocalId: localDestino.id,
        quantidade: 1,
        unidadesIds: [unidadesIds[0]],
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(transferencia.statusCode, transferencia.body).toBe(201);
    expect(
      (
        await database.unidadeFisica.findUniqueOrThrow({
          where: { id: unidadesIds[0] },
        })
      ).localAtualId,
    ).toBe(localDestino.id);
    expect(
      (
        await database.unidadeFisica.findUniqueOrThrow({
          where: { id: unidadesIds[1] },
        })
      ).localAtualId,
    ).toBeNull();
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: {
            produtoId: produto.id,
            classificacao: 'PROPRIO_LOJA',
          },
        })
      ).quantidadeDisponivel,
    ).toBe(1);
  });

  it('D13 saída manual concorrente com consumo preserva saldo e uso único', async () => {
    const f = await prepararPeca(1);
    const saida = {
      tipo: 'SAIDA', produtoId: f.produto.id, localId: f.local.id,
      classificacao: 'PROPRIO_LOJA', quantidade: 1,
      destino: 'Saída manual concorrente', chaveIdempotencia: randomUUID(),
    };
    const [consumo, manual] = await Promise.all([
      post(f.admin.headers, `${f.base}/${f.osId}/pecas`, comandoUsoPeca(f)),
      post(f.admin.headers,
        `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}/estoque/movimentos`,
        saida),
    ]);
    expect([consumo.statusCode, manual.statusCode].sort((x, y) => x - y)).toEqual([201, 409]);
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(0);
    expect(await database.ordemServicoPecaUtilizada.count({ where: { osId: f.osId } }))
      .toBe(consumo.statusCode === 201 ? 1 : 0);
    expect(await database.movimentoEstoque.count({ where: {
      produtoId: f.produto.id, tipo: 'SAIDA',
    } })).toBe(1);
  });

  it('D13 saída manual concorrente com devolução apta não perde saldo', async () => {
    const f = await prepararPeca(1);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const consumo = await post(f.admin.headers, raiz, comandoUsoPeca(f));
    expect(consumo.statusCode, consumo.body).toBe(201);
    const estorno = await post(f.admin.headers, `${raiz}/${consumo.json().uso.id}/estornos`, {
      chaveIdempotencia: randomUUID(), quantidade: 1, motivo: 'Peça recuperada',
    });
    expect(estorno.statusCode, estorno.body).toBe(201);
    const estornoId = estorno.json().estorno.id as string;
    const [devolucao, manual] = await Promise.all([
      post(f.admin.headers, `${raiz}/estornos/${estornoId}/conferencias`, {
        chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 1,
        localId: f.local.id,
      }),
      post(f.admin.headers,
        `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}/estoque/movimentos`, {
          tipo: 'SAIDA', produtoId: f.produto.id, localId: f.local.id,
          classificacao: 'PROPRIO_LOJA', quantidade: 1,
          destino: 'Saída manual após recuperação', chaveIdempotencia: randomUUID(),
        }),
    ]);
    expect(devolucao.statusCode, devolucao.body).toBe(201);
    expect([201, 409]).toContain(manual.statusCode);
    expect((await database.saldoEstoque.findFirstOrThrow({ where: {
      produtoId: f.produto.id, classificacao: 'PROPRIO_LOJA',
    } })).quantidadeDisponivel).toBe(manual.statusCode === 201 ? 0 : 1);
    expect(await database.movimentoEstoque.count({ where: {
      produtoId: f.produto.id, tipo: 'ENTRADA', operacaoVinculadaId: estornoId,
    } })).toBe(1);
    expect(await database.ordemServicoPecaConferencia.count({ where: { estornoId } })).toBe(1);
  });

  it('D13 paginação de usos, limite de histórico aninhado e resumo consolidado preservam totais e ocultam dados internos', async () => {
    const f = await prepararPeca(10);
    const raiz = `${f.base}/${f.osId}/pecas`;
    const u1 = await post(
      f.admin.headers,
      raiz,
      comandoUsoPeca(f, { quantidade: 5 }),
    );
    const u2 = await post(
      f.admin.headers,
      raiz,
      comandoUsoPeca(f, { quantidade: 2 }),
    );
    const u3 = await post(
      f.admin.headers,
      raiz,
      comandoUsoPeca(f, { quantidade: 1 }),
    );
    expect(u1.statusCode, u1.body).toBe(201);
    expect(u2.statusCode, u2.body).toBe(201);
    expect(u3.statusCode, u3.body).toBe(201);
    const uso1Id = u1.json().uso.id as string;
    const uso2Id = u2.json().uso.id as string;
    const uso3Id = u3.json().uso.id as string;

    const e1 = await post(f.admin.headers, `${raiz}/${uso1Id}/estornos`, {
      chaveIdempotencia: randomUUID(),
      quantidade: 3,
      motivo: 'Estorno 1',
    });
    const e2 = await post(f.admin.headers, `${raiz}/${uso1Id}/estornos`, {
      chaveIdempotencia: randomUUID(),
      quantidade: 1,
      motivo: 'Estorno 2',
    });
    const e3 = await post(f.admin.headers, `${raiz}/${uso1Id}/estornos`, {
      chaveIdempotencia: randomUUID(),
      quantidade: 1,
      motivo: 'Estorno 3',
    });
    expect(e1.statusCode, e1.body).toBe(201);
    expect(e2.statusCode, e2.body).toBe(201);
    expect(e3.statusCode, e3.body).toBe(201);
    const estorno1Id = e1.json().estorno.id as string;
    const estorno2Id = e2.json().estorno.id as string;

    const c1 = await post(
      f.admin.headers,
      `${raiz}/estornos/${estorno1Id}/conferencias`,
      {
        chaveIdempotencia: randomUUID(),
        condicao: 'APTA',
        quantidade: 1,
        localId: f.local.id,
        observacao: 'Conf 1',
      },
    );
    const c2 = await post(
      f.admin.headers,
      `${raiz}/estornos/${estorno1Id}/conferencias`,
      {
        chaveIdempotencia: randomUUID(),
        condicao: 'INAPTA',
        quantidade: 1,
        observacao: 'Conf 2',
      },
    );
    const c3 = await post(
      f.admin.headers,
      `${raiz}/estornos/${estorno1Id}/conferencias`,
      {
        chaveIdempotencia: randomUUID(),
        condicao: 'APTA',
        quantidade: 1,
        localId: f.local.id,
        observacao: 'Conf 3',
      },
    );
    expect(c1.statusCode, c1.body).toBe(201);
    expect(c2.statusCode, c2.body).toBe(201);
    expect(c3.statusCode, c3.body).toBe(201);

    const estornoUso3 = await post(
      f.admin.headers,
      `${raiz}/${uso3Id}/estornos`,
      {
        chaveIdempotencia: randomUUID(),
        quantidade: 1,
        motivo: 'Estorno na página 2',
      },
    );
    expect(estornoUso3.statusCode, estornoUso3.body).toBe(201);

    const pag1 = await requisitar({
      method: 'GET',
      url: `${raiz}?pagina=1&limite=2&limiteHistorico=2`,
      headers: f.admin.headers,
    });
    expect(pag1.statusCode, pag1.body).toBe(200);
    const body1 = pag1.json();
    expect(body1).toMatchObject({
      total: 3,
      pagina: 1,
      limite: 2,
      limiteHistorico: 2,
      resumo: {
        quantidadeUtilizada: 8,
        quantidadeEstornada: 6,
        quantidadeAplicada: 2,
        quantidadeDevolvida: 2,
        quantidadeInapta: 1,
        quantidadePendente: 3,
      },
    });
    expect(body1.itens).toHaveLength(2);
    expect(body1.itens.map((item: { uso: { id: string } }) => item.uso.id)).toEqual([
      uso1Id,
      uso2Id,
    ]);
    const item1 = body1.itens[0];
    expect(item1).toMatchObject({
      produto: { id: f.produto.id, nome: f.produto.nome },
      local: {
        id: f.local.id,
        codigo: f.local.codigo,
        descricao: f.local.descricao,
      },
      totalEstornos: 3,
      quantidadeEstornada: 5,
      quantidadeAplicada: 0,
      quantidadeDevolvida: 2,
      quantidadeInapta: 1,
      quantidadePendente: 2,
    });
    expect(item1.estornos).toHaveLength(2);
    expect(item1.estornos.map((e: { id: string }) => e.id)).toEqual([
      estorno1Id,
      estorno2Id,
    ]);
    expect(item1.estornos[0]).toMatchObject({
      id: estorno1Id,
      totalConferencias: 3,
      quantidadeDevolvida: 2,
      quantidadeInapta: 1,
      quantidadePendente: 0,
    });
    expect(item1.estornos[0].conferencias).toHaveLength(2);
    expect(
      item1.estornos[0].conferencias.map((c: { id: string }) => c.id),
    ).toEqual([c1.json().conferencia.id, c2.json().conferencia.id]);

    const pag2 = await requisitar({
      method: 'GET',
      url: `${raiz}?pagina=2&limite=2&limiteHistorico=2`,
      headers: f.admin.headers,
    });
    expect(pag2.statusCode, pag2.body).toBe(200);
    const body2 = pag2.json();
    expect(body2).toMatchObject({
      total: 3,
      pagina: 2,
      limite: 2,
      limiteHistorico: 2,
      resumo: body1.resumo,
    });
    expect(body2.itens).toHaveLength(1);
    expect(body2.itens[0].uso.id).toBe(uso3Id);
    expect(body2.itens[0]).toMatchObject({
      totalEstornos: 1,
      quantidadeEstornada: 1,
      quantidadeAplicada: 0,
      quantidadeDevolvida: 0,
      quantidadeInapta: 0,
      quantidadePendente: 1,
    });

    const serializado = JSON.stringify(body1);
    expect(serializado).not.toContain('chaveIdempotencia');
    expect(serializado).not.toContain('hashConteudo');
    expect(serializado).not.toContain('52998224725');
    expect(serializado).not.toContain('João da Silva');
    expect(serializado).not.toContain('11988887777');

    expect(
      (
        await requisitar({
          method: 'GET',
          url: `${raiz}?limiteHistorico=0`,
          headers: f.admin.headers,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await requisitar({
          method: 'GET',
          url: `${raiz}?limiteHistorico=101`,
          headers: f.admin.headers,
        })
      ).statusCode,
    ).toBe(400);
  });

  it('D13 P1 impede devolução de unidade consumida sem conferência APTA na API geral e no banco', async () => {
    const f = await prepararPeca(4);
    const filialUrl = `/empresas/${f.dados.empresa.id}/filiais/${f.dados.filiais[0].id}`;
    const movimentosUrl = `${filialUrl}/estoque/movimentos`;
    const raiz = `${f.base}/${f.osId}/pecas`;
    const operador = await session(
      'OPERACIONAL',
      f.dados.empresa.id,
      f.dados.filiais[0].id,
    );

    // 1. Cadastra e recebe unidades físicas legitimamente (ENTRADA + AJUSTE positivo)
    const {
      produto,
      unidadesIds: [u1, u2],
    } = await prepararProdutoUnidades(
      f.dados,
      f.admin,
      f.local.id,
      'Módulo câmera serializado P1',
      2,
      'ENTRADA',
    );
    const criadaU3 = await post(
      f.admin.headers,
      `${filialUrl}/unidades-fisicas`,
      { produtoId: produto.id },
    );
    const criadaU4 = await post(
      f.admin.headers,
      `${filialUrl}/unidades-fisicas`,
      { produtoId: produto.id },
    );
    expect(criadaU3.statusCode, criadaU3.body).toBe(201);
    expect(criadaU4.statusCode, criadaU4.body).toBe(201);
    const u3 = criadaU3.json().id as string;
    const u4 = criadaU4.json().id as string;

    // 2. Consome u1 e u2 em OS autorizada
    const consumo = await post(f.admin.headers, raiz, {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: produto.id,
      localId: f.local.id,
      quantidade: 2,
      unidadesIds: [u1, u2],
    });
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;

    // 3. Tenta devolver pela API geral como Operacional (ENTRADA)
    expect(
      (
        await post(operador.headers, movimentosUrl, {
          tipo: 'ENTRADA',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u1],
          custoUnitario: '100.00',
          origem: 'Tentativa indevida operacional',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);

    // 4. Tenta novamente como Administrador (ENTRADA e reconciliação)
    expect(
      (
        await post(f.admin.headers, movimentosUrl, {
          tipo: 'ENTRADA',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u1],
          custoUnitario: '100.00',
          origem: 'Tentativa indevida admin',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);
    const diagnosticoAposConsumo = (
      await requisitar({
        method: 'GET',
        url: `${filialUrl}/estoque/reconciliacao/${produto.id}`,
        headers: f.admin.headers,
      })
    ).json();
    expect(
      (
        await post(
          f.admin.headers,
          `${filialUrl}/estoque/reconciliacao/${produto.id}`,
          {
            base: diagnosticoAposConsumo.base,
            chaveIdempotencia: randomUUID(),
            justificativa: 'Tentativa de recolocar u1 via reconciliação',
            locais: diagnosticoAposConsumo.locais
              .filter((l: { ativo: boolean }) => l.ativo)
              .map((l: { id: string }) => ({
                localId: l.id,
                contagem: l.id === f.local.id ? 1 : 0,
                unidadesIds: l.id === f.local.id ? [u1] : [],
                novas: [],
              })),
            naoEncontradas: [],
          },
        )
      ).statusCode,
    ).toBe(409);

    // 5. Referências de OS no escopo continuam sujeitas às guardas de consumo e devolução.
    for (const refId of [f.osId, f.propostaId, usoId]) {
      expect(
        (
          await post(f.admin.headers, movimentosUrl, {
            tipo: 'ENTRADA',
            produtoId: produto.id,
            localId: f.local.id,
            classificacao: 'PROPRIO_LOJA',
            quantidade: 1,
            unidadesIds: [u1],
            custoUnitario: '100.00',
            origem: 'Tentativa com vínculo de OS',
            operacaoVinculadaId: refId,
            chaveIdempotencia: randomUUID(),
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await post(f.admin.headers, movimentosUrl, {
            tipo: 'ENTRADA',
            produtoId: f.produto.id,
            localId: f.local.id,
            classificacao: 'PROPRIO_LOJA',
            quantidade: 1,
            custoUnitario: '100.00',
            origem: 'Tentativa QUANTIDADE com vínculo de OS',
            operacaoVinculadaId: refId,
            chaveIdempotencia: randomUUID(),
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await post(f.admin.headers, movimentosUrl, {
            tipo: 'SAIDA',
            produtoId: f.produto.id,
            localId: f.local.id,
            classificacao: 'PROPRIO_LOJA',
            quantidade: 1,
            destino: 'Saída geral falsificando vínculo de OS',
            operacaoVinculadaId: refId,
            chaveIdempotencia: randomUUID(),
          })
        ).statusCode,
      ).toBe(409);
    }

    // 6. Tenta por ajuste positivo
    expect(
      (
        await post(f.admin.headers, movimentosUrl, {
          tipo: 'AJUSTE',
          sentido: 'AUMENTO',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u1],
          justificativa: 'Tentativa de ajuste positivo sem conferência',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);

    // 7. Verifica que todas as tentativas indevidas falharam sem alterar saldos nem posição
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: { produtoId: produto.id, classificacao: 'PROPRIO_LOJA' },
        })
      ).quantidadeDisponivel,
    ).toBe(0);
    expect(
      (
        await database.saldoLocal.findFirstOrThrow({
          where: { produtoId: produto.id, localId: f.local.id },
        })
      ).quantidade,
    ).toBe(0);
    for (const id of [u1, u2]) {
      expect(
        await database.unidadeFisica.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({ classificacaoAtual: null, localAtualId: null });
    }

    // 8. Executa estorno legítimo
    const estorno = await post(f.admin.headers, `${raiz}/${usoId}/estornos`, {
      chaveIdempotencia: randomUUID(),
      quantidade: 2,
      unidadesIds: [u1, u2],
      motivo: 'Retirada para conferência técnica',
    });
    expect(estorno.statusCode, estorno.body).toBe(201);
    const estornoId = estorno.json().estorno.id as string;

    // 9. Verifica que estorno sem conferência ainda não permite reposição pela API geral
    expect(
      (
        await post(operador.headers, movimentosUrl, {
          tipo: 'ENTRADA',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u1],
          custoUnitario: '100.00',
          origem: 'Tentativa após estorno sem conferência',
          operacaoVinculadaId: estornoId,
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(f.admin.headers, movimentosUrl, {
          tipo: 'AJUSTE',
          sentido: 'AUMENTO',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u1],
          justificativa: 'Tentativa ajuste após estorno sem conferência',
          operacaoVinculadaId: estornoId,
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);

    // 10. Executa conferência INAPTA para u1 e valida ausência de entrada e bloqueio contínuo
    const inapta = await post(
      f.admin.headers,
      `${raiz}/estornos/${estornoId}/conferencias`,
      {
        chaveIdempotencia: randomUUID(),
        condicao: 'INAPTA',
        quantidade: 1,
        unidadesIds: [u1],
        observacao: 'Unidade u1 avariada em bancada',
      },
    );
    expect(inapta.statusCode, inapta.body).toBe(201);
    expect(inapta.json().conferencia.movimentoEntradaId).toBeNull();
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: { produtoId: produto.id, classificacao: 'PROPRIO_LOJA' },
        })
      ).quantidadeDisponivel,
    ).toBe(0);
    expect(
      (
        await post(f.admin.headers, movimentosUrl, {
          tipo: 'ENTRADA',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u1],
          custoUnitario: '100.00',
          origem: 'Tentativa devolver unidade INAPTA',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);

    // 11. Executa conferência APTA para u2 e valida entrada única e ciclo posterior
    const chaveApta = randomUUID();
    const comandoApta = {
      chaveIdempotencia: chaveApta,
      condicao: 'APTA',
      quantidade: 1,
      unidadesIds: [u2],
      localId: f.local.id,
      observacao: 'Unidade u2 íntegra',
    };
    const [apta1, apta2] = await Promise.all([
      post(
        f.admin.headers,
        `${raiz}/estornos/${estornoId}/conferencias`,
        comandoApta,
      ),
      post(
        f.admin.headers,
        `${raiz}/estornos/${estornoId}/conferencias`,
        { ...comandoApta, chaveIdempotencia: randomUUID() },
      ),
    ]);
    expect([apta1.statusCode, apta2.statusCode].sort((x, y) => x - y)).toEqual([
      201, 409,
    ]);
    const vencedora = apta1.statusCode === 201 ? apta1 : apta2;
    const entradaId = vencedora.json().conferencia.movimentoEntradaId as string;
    expect(entradaId).toBeTruthy();

    // 12. Replay idempotente, proibição de segunda devolução e prova de rollback/trigger SQL
    const replayApta = await post(
      f.admin.headers,
      `${raiz}/estornos/${estornoId}/conferencias`,
      vencedora === apta1
        ? comandoApta
        : { ...comandoApta, chaveIdempotencia: vencedora.json().conferencia.id },
    );
    if (vencedora === apta1) {
      expect(replayApta.statusCode).toBe(201);
      expect(replayApta.json().repetido).toBe(true);
    }
    expect(
      (
        await post(
          f.admin.headers,
          `${raiz}/estornos/${estornoId}/conferencias`,
          {
            chaveIdempotencia: randomUUID(),
            condicao: 'APTA',
            quantidade: 1,
            unidadesIds: [u2],
            localId: f.local.id,
          },
        )
      ).statusCode,
    ).toBe(409);
    expect(
      await database.movimentoEstoque.count({
        where: { produtoId: produto.id, tipo: 'ENTRADA', operacaoVinculadaId: estornoId },
      }),
    ).toBe(1);
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: { produtoId: produto.id, classificacao: 'PROPRIO_LOJA' },
        })
      ).quantidadeDisponivel,
    ).toBe(1);

    // Unidade regularizada (u2) participa de ciclos posteriores sem bloqueio permanente
    const novoConsumoU2 = await post(f.admin.headers, raiz, {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: produto.id,
      localId: f.local.id,
      quantidade: 1,
      unidadesIds: [u2],
    });
    expect(novoConsumoU2.statusCode, novoConsumoU2.body).toBe(201);
    expect(
      (
        await post(f.admin.headers, movimentosUrl, {
          tipo: 'ENTRADA',
          produtoId: produto.id,
          localId: f.local.id,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 1,
          unidadesIds: [u2],
          custoUnitario: '100.00',
          origem: 'Bypass após segundo consumo em OS',
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);

    // Prova do trigger diferido no banco: reposição direta de u1 no runtime falha no COMMIT com 23514 e faz rollback
    await expect(
      withRuntimeContext(
        f.dados.empresa.id,
        f.dados.filiais[0].id,
        f.admin.user.id,
        async (client) => {
          await client.query(
            `UPDATE public.unidades_fisicas
             SET classificacao_atual = 'PROPRIO_LOJA', local_atual_id = $1
             WHERE id = $2`,
            [f.local.id, u1],
          );
        },
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      await database.unidadeFisica.findUniqueOrThrow({ where: { id: u1 } }),
    ).toMatchObject({ classificacaoAtual: null, localAtualId: null });

    // 13. Comprova que recebimentos independentes (ENTRADA e AJUSTE positivo) do mesmo produto (UNIDADES e QUANTIDADE) continuam permitidos
    const entradaIndependenteUnidades = await post(
      operador.headers,
      movimentosUrl,
      {
        tipo: 'ENTRADA',
        produtoId: produto.id,
        localId: f.local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        unidadesIds: [u3],
        custoUnitario: '110.00',
        origem: 'Compra lote independente',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(
      entradaIndependenteUnidades.statusCode,
      entradaIndependenteUnidades.body,
    ).toBe(201);
    const ajusteIndependenteUnidades = await post(
      f.admin.headers,
      movimentosUrl,
      {
        tipo: 'AJUSTE',
        sentido: 'AUMENTO',
        produtoId: produto.id,
        localId: f.local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        unidadesIds: [u4],
        justificativa: 'Ajuste positivo de unidade nova independente',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(
      ajusteIndependenteUnidades.statusCode,
      ajusteIndependenteUnidades.body,
    ).toBe(201);

    const consumoQuantidade = await post(
      f.admin.headers,
      raiz,
      comandoUsoPeca(f, { quantidade: 1 }),
    );
    expect(consumoQuantidade.statusCode, consumoQuantidade.body).toBe(201);
    const entradaIndependenteQuantidade = await post(
      operador.headers,
      movimentosUrl,
      {
        tipo: 'ENTRADA',
        produtoId: f.produto.id,
        localId: f.local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 2,
        custoUnitario: '95.00',
        origem: 'Reposição normal de item por quantidade',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(
      entradaIndependenteQuantidade.statusCode,
      entradaIndependenteQuantidade.body,
    ).toBe(201);
    const ajusteIndependenteQuantidade = await post(
      f.admin.headers,
      movimentosUrl,
      {
        tipo: 'AJUSTE',
        sentido: 'AUMENTO',
        produtoId: f.produto.id,
        localId: f.local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        justificativa: 'Inventário de item por quantidade',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(
      ajusteIndependenteQuantidade.statusCode,
      ajusteIndependenteQuantidade.body,
    ).toBe(201);
  }, 15000);

  it('S04-13 + S04-10 fluxo E2E completo via HTTP: OS -> proposta v1 -> autorização -> técnico atribuído -> execução -> consumo -> rejeição não atribuído -> estorno parcial/integral -> conferência APTA/INAPTA -> auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const tecnicoAtribuido = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const tecnicoNaoAtribuido = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filiais[0].id,
    );
    const filialUrl = `/empresas/${dados.empresa.id}/filiais/${dados.filiais[0].id}`;
    const base = url(dados.empresa.id, dados.filiais[0].id);

    const local = await database.localEstoque.findFirstOrThrow({
      where: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        protegido: true,
      },
    });
    const produto = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome: 'Bateria original E2E',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '199.90',
      },
    });
    const entradaInicial = await post(
      admin.headers,
      `${filialUrl}/estoque/movimentos`,
      {
        tipo: 'ENTRADA',
        produtoId: produto.id,
        localId: local.id,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 5,
        custoUnitario: '80.00',
        origem: 'Estoque inicial E2E',
        chaveIdempotencia: randomUUID(),
      },
    );
    expect(entradaInicial.statusCode, entradaInicial.body).toBe(201);

    // 1–3. Recepção -> proposta v1 -> autorização via HTTP (sem alterar situacao no banco)
    const { osId, propostaId } = await abrirOsAutorizada(dados, admin);

    // 4. Atribuição de técnico via HTTP
    const atribuicao = await post(admin.headers, `${base}/${osId}/tecnico`, {
      usuarioId: tecnicoAtribuido.user.id,
    });
    expect(atribuicao.statusCode, atribuicao.body).toBe(201);

    // 5. Início de execução via HTTP pelo técnico atribuído
    const execucao = await post(
      tecnicoAtribuido.headers,
      `${base}/${osId}/execucao/iniciar`,
      {},
    );
    expect(execucao.statusCode, execucao.body).toBe(201);
    expect(execucao.json().situacao).toBe('EM_EXECUCAO');

    // 6. Técnico não atribuído é rejeitado ao tentar consumir peça
    const consumoNaoAtribuido = await post(
      tecnicoNaoAtribuido.headers,
      `${base}/${osId}/pecas`,
      {
        chaveIdempotencia: randomUUID(),
        numeroVersao: 1,
        produtoId: produto.id,
        localId: local.id,
        quantidade: 1,
      },
    );
    expect(consumoNaoAtribuido.statusCode).toBe(403);

    // 7. Técnico atribuído consome 3 unidades via HTTP
    const chaveConsumo = randomUUID();
    const consumo = await post(
      tecnicoAtribuido.headers,
      `${base}/${osId}/pecas`,
      {
        chaveIdempotencia: chaveConsumo,
        numeroVersao: 1,
        produtoId: produto.id,
        localId: local.id,
        quantidade: 3,
      },
    );
    expect(consumo.statusCode, consumo.body).toBe(201);
    const usoId = consumo.json().uso.id as string;
    expect(consumo.json().uso).toMatchObject({
      osId,
      propostaId,
      numeroVersao: 1,
      quantidade: 3,
      atorUsuarioId: tecnicoAtribuido.user.id,
    });

    // 8. Verifica movimento SAIDA e saldo reduzido (5 -> 2)
    const saldoAposConsumo = await database.saldoEstoque.findFirstOrThrow({
      where: { produtoId: produto.id, classificacao: 'PROPRIO_LOJA' },
    });
    expect(saldoAposConsumo.quantidadeDisponivel).toBe(2);
    const movSaida = await database.movimentoEstoque.findUniqueOrThrow({
      where: { id: consumo.json().uso.movimentoEstoqueId as string },
    });
    expect(movSaida).toMatchObject({
      tipo: 'SAIDA',
      sentido: 'REDUCAO',
      quantidade: 3,
      operacaoVinculadaId: osId,
      atorUsuarioId: tecnicoAtribuido.user.id,
    });

    // 9. Estorno parcial (1) + estorno integral do saldo restante (2) pelo Administrador
    const estornoParcial = await post(
      admin.headers,
      `${base}/${osId}/pecas/${usoId}/estornos`,
      {
        chaveIdempotencia: randomUUID(),
        quantidade: 1,
        motivo: 'Peça sobressalente não aplicada',
      },
    );
    expect(estornoParcial.statusCode, estornoParcial.body).toBe(201);
    const estorno1Id = estornoParcial.json().estorno.id as string;

    const estornoRestante = await post(
      admin.headers,
      `${base}/${osId}/pecas/${usoId}/estornos`,
      {
        chaveIdempotencia: randomUUID(),
        quantidade: 2,
        motivo: 'Substituição de diagnóstico na execução',
      },
    );
    expect(estornoRestante.statusCode, estornoRestante.body).toBe(201);
    const estorno2Id = estornoRestante.json().estorno.id as string;

    // Estorno não devolve automaticamente ao estoque
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: { produtoId: produto.id, classificacao: 'PROPRIO_LOJA' },
        })
      ).quantidadeDisponivel,
    ).toBe(2);

    // 10. Conferência APTA (1 unidade) e INAPTA (2 unidades) pelo Administrador
    const confApta = await post(
      admin.headers,
      `${base}/${osId}/pecas/estornos/${estorno1Id}/conferencias`,
      {
        chaveIdempotencia: randomUUID(),
        condicao: 'APTA',
        quantidade: 1,
        observacao: 'Embalagem intacta, apta para retorno',
        localId: local.id,
      },
    );
    expect(confApta.statusCode, confApta.body).toBe(201);
    expect(confApta.json().conferencia.movimentoEntradaId).toBeTruthy();

    const confInapta = await post(
      admin.headers,
      `${base}/${osId}/pecas/estornos/${estorno2Id}/conferencias`,
      {
        chaveIdempotencia: randomUUID(),
        condicao: 'INAPTA',
        quantidade: 2,
        observacao: 'Conector danificado durante teste',
      },
    );
    expect(confInapta.statusCode, confInapta.body).toBe(201);
    expect(confInapta.json().conferencia.movimentoEntradaId).toBeNull();

    // 11. Saldo final: 2 + 1 (APTA) = 3; INAPTA não retorna ao estoque
    expect(
      (
        await database.saldoEstoque.findFirstOrThrow({
          where: { produtoId: produto.id, classificacao: 'PROPRIO_LOJA' },
        })
      ).quantidadeDisponivel,
    ).toBe(3);

    // 12. Consulta consolidada, histórico de movimentos e auditoria
    const consulta = await requisitar({
      method: 'GET',
      url: `${base}/${osId}/pecas`,
      headers: tecnicoAtribuido.headers,
    });
    expect(consulta.statusCode, consulta.body).toBe(200);
    expect(consulta.json().resumo).toMatchObject({
      quantidadeUtilizada: 3,
      quantidadeEstornada: 3,
      quantidadeAplicada: 0,
      quantidadeDevolvida: 1,
      quantidadeInapta: 2,
      quantidadePendente: 0,
    });
    expect(consulta.json().itens).toHaveLength(1);
    expect(consulta.json().itens[0].estornos).toHaveLength(2);
    expect(consulta.json().itens[0].estornos[0].conferencias).toHaveLength(1);
    expect(consulta.json().itens[0].estornos[1].conferencias).toHaveLength(1);

    const movimentos = await database.movimentoEstoque.findMany({
      where: { produtoId: produto.id },
      orderBy: { ocorridoEm: 'asc' },
    });
    expect(movimentos.map((m) => [m.tipo, m.quantidade])).toEqual([
      ['ENTRADA', 5],
      ['SAIDA', 3],
      ['ENTRADA', 1],
    ]);

    const auditorias = await database.eventoAuditoria.findMany({
      where: {
        empresaId: dados.empresa.id,
        acao: {
          in: [
            'ATRIBUIR_TECNICO_OS',
            'INICIAR_EXECUCAO_OS',
            'CONSUMIR_PECA_OS',
            'ESTORNAR_PECA_OS',
            'CONFERIR_PECA_OS',
          ],
        },
      },
    });
    expect(auditorias.map((a) => a.acao)).toEqual(
      expect.arrayContaining([
        'ATRIBUIR_TECNICO_OS',
        'INICIAR_EXECUCAO_OS',
        'CONSUMIR_PECA_OS',
        'ESTORNAR_PECA_OS',
        'CONFERIR_PECA_OS',
      ]),
    );
  });
});
