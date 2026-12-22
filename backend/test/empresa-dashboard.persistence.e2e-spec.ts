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
      await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.recuperacoes_senha, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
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

  async function login(empresaId: string, filialId: string | null) {
    const usuario = await database.usuario.create({
      data: {
        nome: 'Ator de teste',
        email: `${randomUUID()}@test`,
        perfil: filialId ? 'OPERACIONAL' : 'ADMINISTRADOR',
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
