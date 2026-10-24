import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync, rmSync } from 'node:fs';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { relayLogin } from '../../frontend/src/features/session/services/login-relay.ts';
import { relayCatalogoItem } from '../../frontend/src/features/empresa/produtos/services/catalogo-actions-relay.ts';
import { relayProdutos } from '../../frontend/src/features/empresa/produtos/services/catalogo-relay.ts';
import {
  relayCriarCategoria,
  relayEditarCategoria,
  relayListaCategorias,
} from '../../frontend/src/features/empresa/categorias/services/categoria-relay.ts';
import {
  criarCategoria,
  editarCategoria,
  listarCategoriasPage,
  CategoriaRequestError,
} from '../../frontend/src/features/empresa/categorias/services/categoria-service.ts';
import {
  salvarProduto,
  registrarUnidade,
  listarUnidades,
  excluirProduto,
} from '../../frontend/src/features/empresa/produtos/services/catalogo-actions-service.ts';
import {
  listarProdutos,
  CatalogoRequestError,
} from '../../frontend/src/features/empresa/produtos/services/catalogo-service.ts';
const origin = process.env.KORUS_BROWSER_ORIGIN ?? 'http://localhost:3000';
const browserFile = new URL('../../.catalogo-browser.log', import.meta.url);
const browserDone = new URL(
  '../../.catalogo-browser.done.log',
  import.meta.url,
);
describe('catálogo: serviços frontend → BFF → HTTP real → PostgreSQL/RLS', () => {
  let app;
  let database;
  let pool;
  let backendUrl;
  let empresaId;
  let filialId;
  let segundaFilialId;
  let outraEmpresaId;
  let outraFilialId;
  const suffix = randomUUID();
  const emails = {
    ADMINISTRADOR: `admin-${suffix}@example.test`,
    OPERACIONAL: `operacional-${suffix}@example.test`,
    SUPER_ADMIN: `super-${suffix}@example.test`,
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
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    // Mesmo isolamento das demais suítes: o runner exige banco descartável.
    await database.$executeRaw`TRUNCATE TABLE public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas`;
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = module.createNestApplication(new FastifyAdapter(), { logger: false });
    await configureAuthHttp(app, config);
    await app.listen(0, '127.0.0.1');
    backendUrl = await app.getUrl();
    async function tenant(nomes) {
      return database.$transaction(async (tx) => {
        const empresa = await tx.empresa.create({
          data: cadastroPersistidoParaTeste(),
        });
        const filiais = [];
        for (const [index, nome] of nomes.entries())
          filiais.push(
            await tx.filial.create({
              data: {
                empresaId: empresa.id,
                nome,
                cnpj:
                  index === 0
                    ? empresa.cnpj
                    : `${empresa.cnpj.slice(0, 8)}000002`,
                endereco: 'Rua teste',
                contato: 'Teste',
                ativa: true,
              },
            }),
          );
        return { empresa, filiais };
      });
    }
    const a = await tenant(['Centro BFF', 'Norte BFF']);
    const b = await tenant(['Outra empresa BFF']);
    empresaId = a.empresa.id;
    filialId = a.filiais[0].id;
    segundaFilialId = a.filiais[1].id;
    outraEmpresaId = b.empresa.id;
    outraFilialId = b.filiais[0].id;
    const senhaHash = await criarHashDeSenha('senha-de-teste');
    for (const perfil of ['ADMINISTRADOR', 'OPERACIONAL', 'SUPER_ADMIN'])
      await database.usuario.create({
        data: {
          nome: `Teste ${perfil}`,
          email: emails[perfil],
          perfil,
          empresaId: perfil === 'SUPER_ADMIN' ? null : empresaId,
          filialId: perfil === 'OPERACIONAL' ? filialId : null,
          estado: 'ATIVA',
          habilitada: true,
          credencial: { create: { senhaHash } },
        },
      });
  });
  afterAll(async () => {
    if (process.env.KORUS_BROWSER_SMOKE === '1') {
      rmSync(browserFile, { force: true });
      rmSync(browserDone, { force: true });
    }
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
  });
  async function session(perfil) {
    const login = await relayLogin(
      new Request(`${origin}/api/auth/login`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emails[perfil],
          senha: 'senha-de-teste',
        }),
      }),
      backendUrl,
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    // Somente o transporte do navegador é adaptado; serviços, BFF, guards,
    // transações, auditoria e banco são as implementações reais.
    return async (input, init) => {
      const request = new Request(new URL(String(input), origin), {
        ...init,
        headers: { ...init?.headers, Cookie: cookie, Origin: origin },
      });
      const parts = new URL(request.url).pathname.split('/');
      const empresa = parts[4];
      const filial = parts[6];
      const recurso = parts[7];
      const id = parts[8];
      if (recurso === 'categorias') {
        if (request.method === 'POST')
          return relayCriarCategoria(request, backendUrl, empresa, filial);
        if (request.method === 'PATCH')
          return relayEditarCategoria(request, backendUrl, empresa, filial, id);
        return relayListaCategorias(request, backendUrl, empresa, filial);
      }
      if (recurso === 'produtos' && request.method === 'GET' && !id)
        return relayProdutos(request, backendUrl, empresa, filial);
      return relayCatalogoItem(request, backendUrl, {
        empresaId: empresa,
        filialId: filial,
        recurso: recurso,
        id,
      });
    };
  }
  const query = (filial) => ({
    filialId: filial,
    busca: '',
    categoriaId: '',
    condicao: '',
    pagina: 1,
    limite: 20,
  });
  it('administrador cadastra/edita categoria e produto, troca filial sem novo login e exclui logicamente', async () => {
    const request = await session('ADMINISTRADOR');
    const categoria = await criarCategoria(
      empresaId,
      filialId,
      { nome: 'Acessórios BFF' },
      request,
    );
    await editarCategoria(
      empresaId,
      filialId,
      categoria.id,
      { nome: 'Acessórios editados BFF' },
      request,
    );
    expect(
      (
        await listarCategoriasPage(
          empresaId,
          filialId,
          { busca: 'editados BFF', pagina: 1, limite: 20 },
          undefined,
          request,
        )
      ).itens[0]?.nome,
    ).toBe('Acessórios editados BFF');
    const produto = await salvarProduto(
      empresaId,
      filialId,
      null,
      {
        nome: 'Capa BFF',
        categoriaId: categoria.id,
        precoVenda: '19.90',
        controleEstoque: 'QUANTIDADE',
      },
      request,
    );
    await salvarProduto(
      empresaId,
      filialId,
      produto.id,
      {
        nome: 'Capa editada BFF',
        categoriaId: categoria.id,
        precoVenda: '20.01',
        marca: null,
      },
      request,
    );
    expect(
      (
        await listarProdutos(
          empresaId,
          { ...query(filialId), busca: 'editada BFF' },
          undefined,
          request,
        )
      ).itens[0]?.precoVenda,
    ).toBe('20.01');
    expect(
      (
        await listarProdutos(
          empresaId,
          query(segundaFilialId),
          undefined,
          request,
        )
      ).total,
    ).toBe(0);
    await expect(
      registrarUnidade(
        empresaId,
        filialId,
        { produtoId: produto.id, imeis: [] },
        request,
      ),
    ).rejects.toMatchObject({ kind: 'conflict' });
    await excluirProduto(empresaId, filialId, produto.id, request);
    expect(
      (
        await listarProdutos(
          empresaId,
          { ...query(filialId), busca: 'Capa editada BFF' },
          undefined,
          request,
        )
      ).total,
    ).toBe(0);
  });
  it('operacional usa categoria existente, registra identidade/IMEI e recebe erros neutros de conflito e escopo', async () => {
    const admin = await session('ADMINISTRADOR');
    const request = await session('OPERACIONAL');
    const categoria = await criarCategoria(
      empresaId,
      filialId,
      { nome: 'Aparelhos BFF' },
      admin,
    );
    const produto = await salvarProduto(
      empresaId,
      filialId,
      null,
      {
        nome: 'Telefone BFF',
        categoriaId: categoria.id,
        precoVenda: '1234.56',
        controleEstoque: 'UNIDADES',
        marca: 'Teste',
        modelo: 'X',
        cor: 'Preto',
        armazenamento: '128 GB',
        condicao: 'SEMINOVO',
        bateria: '90%',
        garantia: '90 dias',
        codigoBarras: '000123',
      },
      request,
    );
    const unidade = await registrarUnidade(
      empresaId,
      filialId,
      { produtoId: produto.id, imeis: ['490154203237518'] },
      request,
    );
    expect(unidade).toMatchObject({
      conferida: false,
      classificacaoAtual: null,
      localAtualId: null,
    });
    expect(
      (
        await listarUnidades(
          empresaId,
          filialId,
          produto.id,
          1,
          undefined,
          request,
        )
      ).itens,
    ).toContainEqual(unidade);
    await expect(
      registrarUnidade(
        empresaId,
        filialId,
        { produtoId: produto.id, imeis: ['490154203237518'] },
        request,
      ),
    ).rejects.toEqual(new CatalogoRequestError('conflict'));
    await expect(
      excluirProduto(empresaId, filialId, produto.id, request),
    ).rejects.toEqual(new CatalogoRequestError('conflict'));
    await expect(
      criarCategoria(empresaId, filialId, { nome: 'Negada' }, request),
    ).rejects.toEqual(new CategoriaRequestError('forbidden'));
    await expect(
      listarProdutos(empresaId, query(segundaFilialId), undefined, request),
    ).rejects.toEqual(new CatalogoRequestError('forbidden'));
    await expect(
      listarProdutos(outraEmpresaId, query(outraFilialId), undefined, request),
    ).rejects.toEqual(new CatalogoRequestError('forbidden'));
    const superAdmin = await session('SUPER_ADMIN');
    await expect(
      listarProdutos(empresaId, query(filialId), undefined, superAdmin),
    ).rejects.toEqual(new CatalogoRequestError('forbidden'));
  });
  it.skipIf(process.env.KORUS_BROWSER_SMOKE !== '1')(
    'mantém somente o ambiente descartável disponível para smoke no navegador',
    async () => {
      rmSync(browserDone, { force: true });
      writeFileSync(
        browserFile,
        JSON.stringify({
          backendUrl,
          empresaId,
          filialId,
          segundaFilialId,
          emails,
        }),
      );
      console.log(
        'Smoke disponível; finalize criando .catalogo-browser.done.log na raiz.',
      );
      await new Promise((resolve, reject) => {
        const started = Date.now();
        const timer = setInterval(() => {
          if (existsSync(browserDone)) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() - started > 15 * 60_000) {
            clearInterval(timer);
            reject(new Error('Smoke não finalizado em 15 minutos.'));
          }
        }, 500);
      });
    },
    16 * 60_000,
  );
});
