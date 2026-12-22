import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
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

describe('Dashboard Super Admin em PostgreSQL real', () => {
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
      {
        logger: false,
      },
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
  });

  async function criarEmpresa(status: 'ATIVA' | 'BLOQUEADA') {
    return database.$transaction(async (transaction) => {
      const empresa = await transaction.empresa.create({
        data: { ...cadastroPersistidoParaTeste(), status },
      });
      const filial = await transaction.filial.create({
        data: {
          empresaId: empresa.id,
          nome: 'Filial de teste',
          cnpj: empresa.cnpj,
          endereco: 'Endereço privado',
          contato: 'contato-privado@test',
        },
      });
      return { empresa, filial };
    });
  }

  async function session(perfil: UsuarioPerfil = 'SUPER_ADMIN') {
    let empresaId: string | null = null;
    let filialId: string | null = null;
    if (perfil !== 'SUPER_ADMIN') {
      const cadastro = await criarEmpresa('ATIVA');
      empresaId = cadastro.empresa.id;
      if (perfil === 'OPERACIONAL') filialId = cadastro.filial.id;
    }
    const user = await database.usuario.create({
      data: {
        nome: 'Ator de teste',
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
    const cookie = response.cookies.find(
      (item) => item.name === 'korus_session',
    );
    if (!cookie) throw new Error('Cookie de sessão obrigatório.');
    return { headers: { origin, cookie: `korus_session=${cookie.value}` } };
  }

  it('retorna contagens reais e somente filiais agregadas', async () => {
    const { headers } = await session();
    const active = await criarEmpresa('ATIVA');
    await database.filial.create({
      data: {
        empresaId: active.empresa.id,
        nome: 'Outra filial',
        cnpj: `${active.empresa.cnpj.slice(0, 8)}000200`,
        endereco: 'Endereço privado',
        contato: 'contato-privado@test',
        ativa: false,
      },
    });
    await criarEmpresa('BLOQUEADA');
    await database.usuario.create({
      data: {
        nome: 'Usuário habilitado',
        email: `${randomUUID()}@test`,
        perfil: 'ADMINISTRADOR',
        empresaId: active.empresa.id,
        estado: 'ATIVA',
        habilitada: true,
      },
    });
    await database.usuario.create({
      data: {
        nome: 'Usuário bloqueado',
        email: `${randomUUID()}@test`,
        perfil: 'ADMINISTRADOR',
        empresaId: active.empresa.id,
        estado: 'BLOQUEADA',
        habilitada: true,
      },
    });

    const response = await app.inject({
      url: '/super-admin/dashboard',
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      empresasCadastradas: 2,
      empresasAtivas: 1,
      empresasBloqueadas: 1,
      usuariosHabilitados: 3,
      filiaisAtivas: 2,
      convitesPendentes: 0,
    });
    expect(Object.keys(response.json()).sort()).toEqual([
      'convitesPendentes',
      'empresasAtivas',
      'empresasBloqueadas',
      'empresasCadastradas',
      'filiaisAtivas',
      'usuariosHabilitados',
    ]);
    expect(JSON.stringify(response.json())).not.toContain(active.filial.id);
    expect(JSON.stringify(response.json())).not.toContain('Endereço privado');
  });

  it('conta convites solicitados, em processamento e enviados válidos sem inferir da conta', async () => {
    const { headers } = await session();
    const empresa = (await criarEmpresa('ATIVA')).empresa;
    const criarConvidado = async () =>
      database.usuario.create({
        data: {
          nome: 'Convidado',
          email: `${randomUUID()}@test`,
          perfil: 'ADMINISTRADOR',
          empresaId: empresa.id,
          estado: 'PENDENTE_ATIVACAO',
          habilitada: false,
        },
      });
    await criarConvidado(); // Cadastro sem convite não entra na contagem.
    const estados = [
      'SOLICITADO',
      'PROCESSANDO',
      'ENVIADO',
      'ENVIADO',
      'CONSUMIDO',
    ] as const;
    for (const [indice, estado] of estados.entries()) {
      const usuario = await criarConvidado();
      const expiraEm = new Date(Date.now() + (indice === 3 ? -60_000 : 60_000));
      await database.conviteAdministrador.create({
        data: {
          usuarioId: usuario.id,
          estado,
          ...(estado === 'SOLICITADO'
            ? {}
            : { tokenHash: indice.toString(16).padStart(64, '0'), expiraEm }),
          ...(estado === 'PROCESSANDO'
            ? { tentativaId: randomUUID(), leaseAte: expiraEm }
            : {}),
          ...(estado === 'ENVIADO' || estado === 'CONSUMIDO'
            ? { enviadoEm: new Date() }
            : {}),
          ...(estado === 'CONSUMIDO' ? { consumidoEm: new Date() } : {}),
        },
      });
    }
    const response = await app.inject({
      url: '/super-admin/dashboard',
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().convitesPendentes).toBe(3);
  });

  it.each(['ADMINISTRADOR', 'OPERACIONAL'] as const)(
    'rejeita perfil %s',
    async (perfil) => {
      const { headers } = await session(perfil);
      const response = await app.inject({
        url: '/super-admin/dashboard',
        headers,
      });
      expect(response.statusCode).toBe(403);
    },
  );
});
