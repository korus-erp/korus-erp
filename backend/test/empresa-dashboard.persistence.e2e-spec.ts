import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';
import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';

describe('dashboard operacional com PostgreSQL e RLS', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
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
      await limparBancoDePersistencia(database);
    });
  });

  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
  });

  async function tenant() {
    return database.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: cadastroPersistidoParaTeste(),
      });
      const filial = await tx.filial.create({
        data: {
          empresaId: empresa.id,
          nome: 'Centro',
          cnpj: empresa.cnpj,
          endereco: 'Rua teste',
          contato: 'Teste',
        },
      });
      const categoria = await tx.categoria.create({
        data: { empresaId: empresa.id, nome: 'Aparelhos' },
      });
      const produto = await tx.produto.create({
        data: {
          empresaId: empresa.id,
          filialId: filial.id,
          categoriaId: categoria.id,
          nome: 'Celular de teste',
          controleEstoque: 'QUANTIDADE',
          precoVenda: '100.00',
        },
      });
      const local = await tx.localEstoque.create({
        data: {
          empresaId: empresa.id,
          filialId: filial.id,
          codigo: 'PRINCIPAL',
          descricao: 'Estoque principal',
        },
      });
      return { empresa, filial, categoria, produto, local };
    });
  }

  async function login(empresaId: string | null, filialId: string | null) {
    const usuario = await database.usuario.create({
      data: {
        nome: 'Ator de teste',
        email: `${randomUUID()}@test`,
        perfil: empresaId ? (filialId ? 'OPERACIONAL' : 'ADMINISTRADOR') : 'SUPER_ADMIN',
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
      payload: { email: usuario.email, senha: 'senha-de-teste' },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find(
      (item) => item.name === 'korus_session',
    );
    if (!cookie) throw new Error('Cookie obrigatório.');
    return { usuario, headers: { cookie: `korus_session=${cookie.value}` } };
  }

  it('aplica capacidades por sessão na API e omite os blocos do dashboard sem autorização', async () => {
    const loja = await tenant();
    const outra = await tenant();
    const ator = await login(loja.empresa.id, null);
    const global = await login(null, null);
    const empresa = `/empresas/${loja.empresa.id}`;
    const base = `${empresa}/filiais/${loja.filial.id}`;
    const get = (headers: typeof ator.headers, url: string) =>
      app.inject({ url, headers });
    const alterar = async (
      versaoEsperada: string,
      codigos: string[],
      habilitado: boolean,
    ) => {
      const response = await app.inject({
        method: 'PATCH',
        url: `/super-admin${empresa}/modulos`,
        headers: { ...global.headers, origin },
        payload: {
          versaoEsperada,
          justificativa: 'Teste de autorização operacional',
          alteracoes: codigos.map((codigo) => ({ codigo, habilitado })),
        },
      });
      expect(response.statusCode, response.body).toBe(200);
    };

    await alterar('1', ['VENDAS_CAIXA', 'ESTOQUE'], false);
    const catalogo = await login(loja.empresa.id, null);
    const painelCatalogo = await get(catalogo.headers, `${empresa}/dashboard?dias=7`);
    expect(painelCatalogo.statusCode).toBe(200);
    expect(painelCatalogo.json()).toEqual({
      periodoDias: 7,
      filiaisAtivas: 1,
      produtosAtivos: 1,
      produtosCriados: 1,
      serie: expect.arrayContaining([expect.objectContaining({ produtos: 1 })]),
    });
    for (const dia of painelCatalogo.json().serie) {
      expect(Object.keys(dia).sort()).toEqual(['dia', 'produtos']);
    }

    expect((await get(catalogo.headers, `${base}/produtos?paraVenda=true`)).json().code)
      .toBe('MODULE_DISABLED');
    expect((await get(catalogo.headers, `${base}/produtos/${loja.produto.id}?paraVenda=true`)).json().code)
      .toBe('MODULE_DISABLED');
    await alterar('2', ['CATALOGO'], false);
    const limitado = await login(loja.empresa.id, null);
    const op = await login(loja.empresa.id, loja.filial.id);
    for (const path of [
      'produtos', `produtos/${loja.produto.id}`, 'produtos/exportar',
      'categorias', `categorias/${loja.categoria.id}`, 'locais',
      'locais/saldos', 'locais/movimentos', 'estoque/saldos',
      `estoque/saldos/${loja.produto.id}`, 'estoque/movimentos',
      `estoque/reconciliacao/${loja.produto.id}`, 'unidades-fisicas',
      'vendas', 'vendas/politica', 'vendas/aprovacoes', 'caixas',
      'ordens-servico',
    ]) {
      const resposta = await get(limitado.headers, `${base}/${path}`);
      expect(resposta.statusCode, path).toBe(403);
      expect(resposta.json(), path).toMatchObject({
        code: 'MODULE_DISABLED',
        message: 'Este módulo não está habilitado para a empresa.',
        requestId: expect.any(String),
      });
    }
    const mutacoes = [
      { method: 'POST' as const, path: 'produtos/importacao/previa',
        payload: { modo: 'LIVRE', csv: 'Produto\nCapa' } },
      { method: 'POST' as const, path: 'produtos/importacao/confirmar',
        payload: { modo: 'DEFINIDO', csv: 'nome;precoVenda\nCapa;10.00' } },
      { method: 'POST' as const, path: 'categorias', payload: { nome: 'Teste' } },
      { method: 'PATCH' as const, path: `produtos/${loja.produto.id}`,
        payload: { precoVenda: '101.00' } },
      { method: 'DELETE' as const, path: `produtos/${loja.produto.id}` },
      { method: 'POST' as const, path: 'locais', payload: { codigo: 'ESTANTE', descricao: 'Estante' } },
    ];
    for (const { method, path, payload } of mutacoes) {
      const resposta = await app.inject({
        method, url: `${base}/${path}`, headers: { ...limitado.headers, origin }, payload,
      });
      expect(resposta.statusCode, `${path} ${resposta.body}`).toBe(403);
      expect(resposta.json().code).toBe('MODULE_DISABLED');
    }
    for (const path of ['categorias', 'ordens-servico']) {
      expect((await get(limitado.headers, `${empresa}/${path}`)).json().code)
        .toBe('MODULE_DISABLED');
    }
    expect((await get(op.headers, `${base}/vendas/politica`)).json().code)
      .not.toBe('MODULE_DISABLED');
    expect((await get(op.headers,
      `/empresas/${outra.empresa.id}/filiais/${outra.filial.id}/produtos`)).json().code)
      .not.toBe('MODULE_DISABLED');

    expect((await get(ator.headers, `${base}/produtos/exportar`)).statusCode).toBe(200);
    expect((await get(ator.headers, `${base}/estoque/movimentos`)).statusCode).toBe(200);
    expect((await get(catalogo.headers, `${base}/produtos`)).statusCode).toBe(200);
    const painel = await get(limitado.headers, `${empresa}/dashboard?dias=7`);
    expect(painel.statusCode).toBe(200);
    expect(painel.json()).toEqual({ periodoDias: 7, filiaisAtivas: 1 });

    await alterar('3', ['CATALOGO', 'ESTOQUE', 'VENDAS_CAIXA'], true);
    expect((await get(limitado.headers, `${base}/produtos`)).json().code)
      .toBe('MODULE_DISABLED');
    const reativado = await login(loja.empresa.id, null);
    const produto = await get(reativado.headers, `${base}/produtos/${loja.produto.id}`);
    expect(produto.statusCode, produto.body).toBe(200);
    expect(produto.json()).toMatchObject({ id: loja.produto.id });
    expect(await database.eventoAuditoria.count({
      where: { entidadeId: loja.empresa.id, atorUsuarioId: global.usuario.id },
    })).toBe(3);
  });

  it('mostra apenas dados reais da filial autorizada e rejeita outra empresa', async () => {
    const own = await tenant();
    const other = await tenant();
    const session = await login(own.empresa.id, own.filial.id);
    await database.saldoEstoque.create({
      data: {
        empresaId: own.empresa.id,
        filialId: own.filial.id,
        produtoId: own.produto.id,
        classificacao: 'PROPRIO_LOJA',
        quantidadeDisponivel: 4,
      },
    });
    await database.movimentoEstoque.create({
      data: {
        empresaId: own.empresa.id,
        filialId: own.filial.id,
        produtoId: own.produto.id,
        classificacao: 'PROPRIO_LOJA',
        tipo: 'ENTRADA',
        sentido: 'AUMENTO',
        quantidade: 4,
        localId: own.local.id,
        origem: 'Compra',
        chaveIdempotencia: randomUUID(),
        hashConteudo: 'a'.repeat(64),
        disponivelAnterior: 0,
        disponivelPosterior: 4,
        atorUsuarioId: session.usuario.id,
      },
    });
    const response = await app.inject({
      method: 'GET',
      url: `/empresas/${own.empresa.id}/filiais/${own.filial.id}/dashboard?dias=7`,
      headers: session.headers,
    });
    expect(response.statusCode).toBe(200);
    const data = response.json();
    expect(data).toMatchObject({
      periodoDias: 7,
      produtosAtivos: 1,
      produtosCriados: 1,
      movimentos: 1,
      unidadesDisponiveisLoja: 4,
      filiaisAtivas: 1,
    });
    expect(data.serie).toHaveLength(7);
    expect(
      data.serie.reduce(
        (total: number, dia: { entradas: number }) => total + dia.entradas,
        0,
      ),
    ).toBe(1);
    expect(data.recentes).toMatchObject([
      {
        produto: 'Celular de teste',
        filial: 'Centro',
        tipo: 'ENTRADA',
        quantidade: 4,
      },
    ]);
    const forbidden = await app.inject({
      method: 'GET',
      url: `/empresas/${other.empresa.id}/filiais/${other.filial.id}/dashboard`,
      headers: session.headers,
    });
    expect(forbidden.statusCode).toBe(403);
    const admin = await login(own.empresa.id, null);
    const adminResponse = await app.inject({
      method: 'GET',
      url: `/empresas/${own.empresa.id}/filiais/${own.filial.id}/dashboard?dias=30`,
      headers: admin.headers,
    });
    expect(adminResponse.statusCode).toBe(200);
    expect(adminResponse.json().unidadesDisponiveisLoja).toBe(4);

    async function criarFilial(
      nome: string,
      ativa: boolean,
      quantidade: number,
    ) {
      const filial = await database.$transaction(async (tx) => {
        const filial = await tx.filial.create({
          data: {
            empresaId: own.empresa.id,
            nome,
            cnpj: cadastroPersistidoParaTeste().cnpj,
            endereco: 'Rua teste',
            contato: 'Teste',
          },
        });
        const produto = await tx.produto.create({
          data: {
            empresaId: own.empresa.id,
            filialId: filial.id,
            categoriaId: own.categoria.id,
            nome: `Produto ${nome}`,
            controleEstoque: 'QUANTIDADE',
            precoVenda: '100.00',
          },
        });
        await tx.saldoEstoque.create({
          data: {
            empresaId: own.empresa.id,
            filialId: filial.id,
            produtoId: produto.id,
            classificacao: 'PROPRIO_LOJA',
            quantidadeDisponivel: quantidade,
          },
        });
        return filial;
      });
      if (!ativa)
        await database.filial.update({
          where: { id: filial.id },
          data: { ativa: false },
        });
      return filial;
    }
    const norte = await criarFilial('Norte', true, 3);
    await criarFilial('Inativa', false, 7);
    const consolidado = await app.inject({
      method: 'GET',
      url: `/empresas/${own.empresa.id}/dashboard?dias=7`,
      headers: admin.headers,
    });
    expect(consolidado.statusCode).toBe(200);
    expect(consolidado.json()).toMatchObject({
      filiaisAtivas: 2,
      produtosAtivos: 2,
      produtosCriados: 2,
      unidadesDisponiveisLoja: 7,
      movimentos: 1,
    });
    const operadorConsolidado = await app.inject({
      method: 'GET',
      url: `/empresas/${own.empresa.id}/dashboard`,
      headers: session.headers,
    });
    expect(operadorConsolidado.statusCode).toBe(403);
    const filialSelecionada = await app.inject({
      method: 'GET',
      url: `/empresas/${own.empresa.id}/filiais/${norte.id}/dashboard`,
      headers: admin.headers,
    });
    expect(filialSelecionada.json()).toMatchObject({
      filiaisAtivas: 1,
      produtosAtivos: 1,
      unidadesDisponiveisLoja: 3,
    });
  });
});
