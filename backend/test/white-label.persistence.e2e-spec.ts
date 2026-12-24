import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { PrismaAuditRepositoryFactory } from '../src/audit/infrastructure/prisma-audit.repository.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { configurarWhiteLabelHttp } from '../src/white-label/white-label-http.js';
import { WhiteLabelStorage } from '../src/white-label/white-label.storage.js';
import { StorageUnavailableException } from '../src/common/errors/storage-unavailable.js';
import type { RegistroMidia } from '../src/white-label/white-label.repository.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';
const objetos = new Map<string, Buffer>();
let storageIndisponivel = false;
let falharAuditoriaPublicacao = false;

class AuditoriaTeste extends PrismaAuditRepositoryFactory {
  override forTransaction(tx: Prisma.TransactionClient) {
    const repositorio = super.forTransaction(tx);
    return {
      append: async (evento: Parameters<typeof repositorio.append>[0]) => {
        if (falharAuditoriaPublicacao && evento.acao === 'WHITE_LABEL_PUBLICAR') {
          throw new Error('Falha de auditoria controlada no teste.');
        }
        await repositorio.append(evento);
      },
    };
  }
}

class StorageTeste extends WhiteLabelStorage {
  readonly configurado = false;
  async gravar(midia: RegistroMidia, dados: Buffer) {
    objetos.set(midia.chaveObjeto, dados);
    return '"etag-de-teste"';
  }
  verificar(midia: RegistroMidia) {
    if (storageIndisponivel || objetos.get(midia.chaveObjeto)?.length !== midia.tamanho) {
      return Promise.reject(new StorageUnavailableException());
    }
    return Promise.resolve();
  }
  async ler(midia: RegistroMidia) {
    await this.verificar(midia);
    return Readable.from([objetos.get(midia.chaveObjeto)!]);
  }
  remover(chave: string) {
    objetos.delete(chave);
    return Promise.resolve();
  }
}

describe('White-label administrativo com PostgreSQL e RLS', () => {
  let app: NestFastifyApplication;
  let fixture: PrismaClient;
  let pool: Pool;
  let runtime: Pool;

  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL || !process.env.TEST_MIGRATION_DATABASE_URL) {
      throw new Error('Banco descartável obrigatório.');
    }
    pool = new Pool({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    runtime = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    fixture = new PrismaClient({ adapter: new PrismaPg(pool) });
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig).useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig).useValue(config)
      .overrideProvider(PrismaAuditRepositoryFactory).useClass(AuditoriaTeste)
      .overrideProvider(WhiteLabelStorage).useClass(StorageTeste).compile();
    app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
    await configureAuthHttp(app, config);
    configurarWhiteLabelHttp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await fixture?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function entrar(empresaId?: string, filialId?: string) {
    const senha = 'senha-de-teste';
    const email = `${randomUUID()}@white-label.test`;
    await fixture.usuario.create({ data: {
      nome: 'Usuário de teste', email, perfil: filialId ? 'OPERACIONAL' : empresaId ? 'ADMINISTRADOR' : 'SUPER_ADMIN',
      empresaId, filialId, estado: 'ATIVA', habilitada: true, credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
    } });
    const resposta = await app.inject({ method: 'POST', url: '/auth/login', headers: { origin }, payload: { email, senha } });
    expect(resposta.statusCode).toBe(200);
    const cookie = resposta.cookies.find(({ name }) => name === 'korus_session');
    if (!cookie) throw new Error('Cookie de sessão obrigatório.');
    return { origin, cookie: `korus_session=${cookie.value}` };
  }

  function criarEmpresa() {
    const cadastro = cadastroPersistidoParaTeste();
    return fixture.empresa.create({
      data: {
        ...cadastro,
        filiais: { create: { nome: 'Matriz', cnpj: cadastro.cnpj, endereco: 'Endereço', contato: 'Contato' } },
      },
      include: { filiais: true },
    });
  }

  async function definirHabilitacao(
    headers: Awaited<ReturnType<typeof entrar>>,
    empresaId: string,
    versaoEsperada: string,
    habilitado: boolean,
  ) {
    const resposta = await app.inject({
      method: 'PATCH', url: `/super-admin/empresas/${empresaId}/modulos`, headers,
      payload: { versaoEsperada, alteracoes: [{ codigo: 'WHITE_LABEL', habilitado }] },
    });
    expect(resposta.statusCode, resposta.body).toBe(200);
  }

  it('isola rascunhos por empresa, limita a edição ao Super Admin e publica uma única revisão concorrente', async () => {
    const a = await criarEmpresa();
    const b = await criarEmpresa();
    const c = await criarEmpresa();
    const admin = await entrar();
    await definirHabilitacao(admin, a.id, '1', true);
    await definirHabilitacao(admin, b.id, '1', true);
    const filial = await fixture.filial.create({ data: {
      empresaId: a.id, nome: 'Norte', cnpj: `${a.cnpj.slice(0, 8)}000200`,
      endereco: 'Endereço', contato: 'Contato',
    } });
    const acessosTenant = [await entrar(a.id), await entrar(a.id, a.filiais[0].id), await entrar(a.id, filial.id)];
    const base = (id: string) => `/super-admin/empresas/${id}/white-label`;
    const consultaInicial = await app.inject({ method: 'GET', url: base(b.id), headers: admin });
    expect(consultaInicial.json()).toMatchObject({ publicada: null, revisao: 0 });
    const desabilitada = await app.inject({ method: 'GET', url: base(c.id), headers: admin });
    expect(desabilitada.statusCode).toBe(200);
    expect(desabilitada.json()).toMatchObject({ habilitado: false });
    const edicaoDesabilitada = await app.inject({
      method: 'PATCH', url: `${base(c.id)}/rascunho`, headers: admin, payload: { revisao: 0, nome: 'Empresa C' },
    });
    expect(edicaoDesabilitada.statusCode).toBe(403);
    expect(edicaoDesabilitada.json()).toMatchObject({ code: 'MODULE_DISABLED' });
    for (const tenant of acessosTenant) {
      const leitura = await app.inject({ method: 'GET', url: base(a.id), headers: tenant });
      expect(leitura.statusCode).toBe(403);
      const edicaoNegada = await app.inject({
        method: 'PATCH', url: `${base(a.id)}/rascunho`, headers: tenant, payload: { revisao: 0, nome: 'Empresa A' },
      });
      expect(edicaoNegada.statusCode).toBe(403);
    }
    const edicao = await app.inject({
      method: 'PATCH', url: `${base(a.id)}/rascunho`, headers: admin, payload: { revisao: 0, nome: 'Empresa A' },
    });
    expect(edicao.statusCode).toBe(200);
    const registroEdicao = await fixture.eventoAuditoria.findFirstOrThrow({
      where: { empresaId: a.id, acao: 'WHITE_LABEL_EDITAR' },
    });
    expect(registroEdicao.depois).toMatchObject({ revisao: 1, nomeExibicaoAlterado: true });
    expect(JSON.stringify(registroEdicao.depois)).not.toContain('Empresa A');
    const preview = await app.inject({ method: 'GET', url: `${base(a.id)}/preview`, headers: admin });
    expect(preview.json()).toMatchObject({ revisao: 1, tema: { nome: 'Empresa A' } });
    expect(preview.headers['cache-control']).toContain('no-store');
    expect((await app.inject({ method: 'GET', url: base(a.id), headers: admin })).json().publicada).toBeNull();
    const projetar = (headers: { origin: string; cookie: string }) =>
      app.inject({ method: 'GET', url: '/empresa/white-label/publicado', headers });
    expect((await projetar(acessosTenant[0])).json()).toEqual({ empresa: a.id, publicacao: null });
    const publicar = () => app.inject({ method: 'POST', url: `${base(a.id)}/publicar`, headers: admin, payload: { revisao: 1 } });
    const respostas = await Promise.all([publicar(), publicar()]);
    expect(respostas.map(({ statusCode }) => statusCode).sort((x, y) => x - y)).toEqual([200, 409]);
    expect((await app.inject({ method: 'GET', url: base(a.id), headers: admin })).json())
      .toMatchObject({ publicada: { versao: 2, tema: { nome: 'Empresa A' } } });
    expect((await app.inject({ method: 'GET', url: base(b.id), headers: admin })).json())
      .toMatchObject({ publicada: null, rascunho: { nome: 'Korus' } });
    expect((await app.inject({ method: 'PATCH', url: `${base(b.id)}/rascunho`, headers: admin,
      payload: { revisao: 0, nome: 'Empresa B' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `${base(b.id)}/publicar`, headers: admin,
      payload: { revisao: 1 } })).statusCode).toBe(200);
    for (const acesso of acessosTenant) {
      const resposta = await projetar(acesso);
      expect(resposta.statusCode, resposta.body).toBe(200);
      expect(resposta.headers['cache-control']).toBe('private, no-store');
      expect(resposta.json()).toMatchObject({ empresa: a.id, publicacao: { versao: 2, tema: { nome: 'Empresa A' } } });
      expect(resposta.json().publicacao).not.toHaveProperty('rascunho');
    }
    expect((await projetar(await entrar(b.id))).json()).toMatchObject({ empresa: b.id, publicacao: { tema: { nome: 'Empresa B' } } });
    expect((await projetar(await entrar(c.id))).json()).toEqual({ empresa: c.id, publicacao: null });
    await definirHabilitacao(admin, a.id, '2', false);
    expect((await projetar(acessosTenant[0])).json()).toMatchObject({ publicacao: { versao: 2 } });
    const novaSessao = await entrar(a.id);
    expect((await projetar(novaSessao)).json()).toEqual({ empresa: a.id, publicacao: null });
    const midiaDesabilitada = await app.inject({
      method: 'GET', url: `/empresa/white-label/publicado/logo?empresa=${a.id}&versao=2`, headers: novaSessao,
    });
    expect(midiaDesabilitada.statusCode).toBe(403);
    expect(midiaDesabilitada.json()).toMatchObject({ code: 'MODULE_DISABLED' });
    const consultaDesligada = await app.inject({ method: 'GET', url: base(a.id), headers: admin });
    expect(consultaDesligada.statusCode).toBe(200);
    expect(consultaDesligada.json()).toMatchObject({ habilitado: false, publicada: { versao: 2 } });
    const previaDesligada = await app.inject({ method: 'GET', url: `${base(a.id)}/preview`, headers: admin });
    expect(previaDesligada.statusCode).toBe(403);
    expect(previaDesligada.json()).toMatchObject({ code: 'MODULE_DISABLED' });
    await definirHabilitacao(admin, a.id, '3', true);
    expect((await projetar(novaSessao)).json()).toEqual({ empresa: a.id, publicacao: null });
    expect((await projetar(await entrar(a.id))).json()).toMatchObject({ publicacao: { versao: 2 } });
    expect((await projetar(admin)).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/empresa/white-label/publicado' })).statusCode).toBe(401);
    const sessao = await app.inject({ method: 'GET', url: '/auth/session', headers: admin });
    const eventos = await fixture.eventoAuditoria.findMany({
      where: { empresaId: a.id, acao: 'WHITE_LABEL_PUBLICAR' },
    });
    expect(eventos).toMatchObject([{
      atorUsuarioId: sessao.json().usuarioId, entidadeId: a.id, empresaId: a.id,
      escopo: 'ADMINISTRATIVO', antes: { versaoPublicada: null }, depois: { versaoPublicada: 2 },
    }]);
    expect((await runtime.query('SELECT empresa_id FROM public.white_label_temas')).rows).toEqual([]);
  });

  it('recebe mídia validada via HTTP e preserva a publicação se o armazenamento falhar', async () => {
    const empresa = await criarEmpresa();
    const admin = await entrar();
    await definirHabilitacao(admin, empresa.id, '1', true);
    const base = `/super-admin/empresas/${empresa.id}/white-label`;
    const publicada = await app.inject({
      method: 'POST', url: `${base}/publicar`, headers: admin, payload: { revisao: 0 },
    });
    expect(publicada.statusCode).toBe(200);
    const imagem = await sharp({ create: { width: 32, height: 32, channels: 4, background: 'green' } }).png().toBuffer();
    const upload = await app.inject({
      method: 'PUT', url: `${base}/rascunho/favicon?revisao=1`,
      headers: { ...admin, 'content-type': 'image/png' }, payload: imagem,
    });
    expect(upload.statusCode).toBe(200);
    expect(upload.json()).toMatchObject({ revisao: 2, temFavicon: true, publicada: { versao: 1 } });
    const previa = await app.inject({ method: 'GET', url: `${base}/preview/favicon?revisao=2`, headers: admin });
    expect(previa.headers['content-type']).toBe('image/png');
    expect(previa.headers['cache-control']).toContain('no-store');
    expect((await sharp(previa.rawPayload).metadata()).width).toBe(32);
    storageIndisponivel = true;
    try {
      const falha = await app.inject({
        method: 'POST', url: `${base}/publicar`, headers: admin, payload: { revisao: 2 },
      });
      expect(falha.statusCode).toBe(503);
      const consulta = await app.inject({ method: 'GET', url: base, headers: admin });
      expect(consulta.json()).toMatchObject({ revisao: 2, publicada: { versao: 1 } });
    } finally {
      storageIndisponivel = false;
    }
    falharAuditoriaPublicacao = true;
    try {
      const falha = await app.inject({
        method: 'POST', url: `${base}/publicar`, headers: admin, payload: { revisao: 2 },
      });
      expect(falha.statusCode).toBe(500);
      expect((await app.inject({ method: 'GET', url: base, headers: admin })).json())
        .toMatchObject({ revisao: 2, publicada: { versao: 1 } });
      expect(await fixture.eventoAuditoria.count({
        where: { empresaId: empresa.id, acao: 'WHITE_LABEL_PUBLICAR' },
      })).toBe(1);
    } finally {
      falharAuditoriaPublicacao = false;
    }
    const publicacaoFinal = await app.inject({
      method: 'POST', url: `${base}/publicar`, headers: admin, payload: { revisao: 2 },
    });
    expect(publicacaoFinal.statusCode).toBe(200);
    const tenant = await entrar(empresa.id);
    const projetar = () => app.inject({
      method: 'GET', url: '/empresa/white-label/publicado', headers: tenant,
    });
    expect((await projetar()).json()).toEqual({
      empresa: empresa.id,
      publicacao: expect.objectContaining({ versao: 3, temFavicon: true }),
    });
    const publicado = await fixture.whiteLabelTema.findUniqueOrThrow({ where: { empresaId: empresa.id } });
    const midiaPublicada = { empresaId: empresa.id, id: publicado.faviconPublicadoId! };
    const { etag } = await fixture.whiteLabelMidia.findFirstOrThrow({ where: midiaPublicada });
    await fixture.whiteLabelMidia.updateMany({ where: midiaPublicada, data: { etag: null } });
    try {
      const semMarca = await projetar();
      expect(semMarca.statusCode).toBe(200);
      expect(semMarca.json()).toEqual({ empresa: empresa.id, publicacao: null });
    } finally {
      await fixture.whiteLabelMidia.updateMany({ where: midiaPublicada, data: { etag } });
    }
    const favicon = (versao: number, alvo = empresa.id) => app.inject({
      method: 'GET', url: `/empresa/white-label/publicado/favicon?empresa=${alvo}&versao=${versao}`, headers: tenant,
    });
    expect((await favicon(1)).statusCode).toBe(404);
    expect((await favicon(3, randomUUID())).statusCode).toBe(404);
    const midia = await favicon(3);
    expect(midia.statusCode, midia.body).toBe(200);
    expect(midia.headers['content-type']).toBe('image/png');
    expect((await sharp(midia.rawPayload).metadata()).width).toBe(32);
    const idAbandonado = randomUUID();
    await fixture.whiteLabelMidia.create({ data: {
      empresaId: empresa.id, id: idAbandonado, tipo: 'logo', mime: 'image/png',
      tamanho: imagem.length, chaveObjeto: `white-label/${empresa.id}/${idAbandonado}`,
      criadaEm: new Date(Date.now() - 11 * 60_000),
    } });
    const lote = await runtime.query<{ empresa: string; midia: string; token: string }>(
      'SELECT * FROM public.korus_white_label_reservar_limpeza()',
    );
    const daEmpresa = lote.rows.filter(({ empresa: alvo }) => alvo === empresa.id);
    expect(daEmpresa.map(({ midia }) => midia)).toEqual([idAbandonado]);
    await runtime.query('SELECT public.korus_white_label_concluir_limpeza($1, $2, $3)', [
      empresa.id, idAbandonado, daEmpresa[0].token,
    ]);
    expect(await fixture.whiteLabelMidia.count({ where: { empresaId: empresa.id } })).toBe(1);
  });
});
