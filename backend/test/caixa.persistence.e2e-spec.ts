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
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';

describe('caixa HTTP/PostgreSQL', () => {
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
    await database.$executeRaw`TRUNCATE TABLE
      public.caixa_fechamento_contagens, public.caixa_fechamentos,
      public.caixa_movimentos, public.chaves_caixa, public.caixas,
      public.importacoes_produtos, public.ordens_servico_identificadores,
      public.ordens_servico_checklist_itens, public.ordens_servico_custodia_eventos,
      public.ordens_servico_proposta_itens, public.ordens_servico_propostas,
      public.ordens_servico_recibo_eventos, public.chaves_os,
      public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque,
      public.movimentos_locais, public.saldos_locais, public.locais_estoque,
      public.recuperacoes_senha, public.convites_administrador,
      public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao,
      public.sessoes, public.usuario_filial_historico, public.usuario_credenciais,
      public.usuarios, public.identificadores_imei, public.unidades_fisicas,
      public.movimentos_estoque, public.saldos_estoque, public.produtos,
      public.filiais, public.categorias, public.empresas`;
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
      const filial = await tx.filial.create({
        data: {
          empresaId: empresa.id,
          nome: 'Centro',
          cnpj: empresa.cnpj,
          endereco: 'Rua teste',
          contato: 'Teste',
        },
      });
      return { empresa, filial };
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
    const cookie = response.cookies.find(
      (item) => item.name === 'korus_session',
    );
    if (!cookie) throw new Error('Cookie obrigatório.');
    return {
      user,
      headers: { origin, cookie: `korus_session=${cookie.value}` },
    };
  }

  function url(empresaId: string, filialId: string) {
    return `/empresas/${empresaId}/filiais/${filialId}/caixas`;
  }

  function abrir(fundoInicial: string, motivoFundoInicial?: string) {
    return {
      chaveIdempotencia: randomUUID(),
      fundoInicial,
      ...(motivoFundoInicial ? { motivoFundoInicial } : {}),
    };
  }

  function contagens(dinheiro: string) {
    return {
      DINHEIRO: dinheiro,
      PIX: '0.00',
      CARTAO_DEBITO: '0.00',
      CARTAO_CREDITO: '0.00',
    };
  }

  async function post(
    headers: Record<string, string>,
    target: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({ method: 'POST', url: target, headers, payload });
  }

  async function withRuntimeContext<T>(
    empresaId: string,
    filialId: string,
    usuarioId: string,
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_usuario_id', $1, true),
                set_config('app.current_perfil', 'ADMINISTRADOR', true),
                set_config('app.current_empresa_id', $2, true),
                set_config('app.current_filial_id', $3, true),
                set_config('app.current_access', 'READ_WRITE', true)`,
        [usuarioId, empresaId, filialId],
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

  it('permite múltiplos caixas, protege perfis, idempotência e histórico fechado', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session(
      'OPERACIONAL',
      dados.empresa.id,
      dados.filial.id,
    );
    const base = url(dados.empresa.id, dados.filial.id);

    const abertura = abrir('100.00', 'Troco inicial');
    const aberta = await post(admin.headers, base, abertura);
    expect(aberta.statusCode).toBe(201);
    expect(aberta.headers['cache-control']).toBe('no-store');
    const caixa = aberta.json().caixa;
    const caixaId = caixa.id as string;
    expect(caixa.movimentos).toHaveLength(1);
    expect(caixa.movimentos[0]).toMatchObject({
      tipo: 'FUNDO',
      meio: 'DINHEIRO',
      valor: '100.00',
      motivo: 'Troco inicial',
    });

    const segundaAbertura = await post(admin.headers, base, abrir('0.00'));
    expect(segundaAbertura.statusCode).toBe(201);
    expect(segundaAbertura.json().caixa.id).not.toBe(caixaId);
    const caixasAbertos = await app.inject({
      method: 'GET',
      url: `${base}?estado=ABERTO`,
      headers: operacional.headers,
    });
    expect(caixasAbertos.statusCode).toBe(200);
    expect(caixasAbertos.json()).toHaveLength(2);

    expect(
      (await post(operacional.headers, base, abrir('0.00'))).statusCode,
    ).toBe(403);
    expect(
      (
        await post(operacional.headers, `${base}/${caixaId}/fundos`, {
          chaveIdempotencia: randomUUID(),
          valor: '1.00',
          motivo: 'Perfil sem permissão',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await post(operacional.headers, `${base}/${caixaId}/fechamento`, {
          chaveIdempotencia: randomUUID(),
          contagens: contagens('100.00'),
        })
      ).statusCode,
    ).toBe(403);

    const sangria = {
      chaveIdempotencia: randomUUID(),
      valor: '40.00',
      motivo: 'Retirada para cofre',
    };
    const primeiraSangria = await post(
      admin.headers,
      `${base}/${caixaId}/sangrias`,
      sangria,
    );
    expect(primeiraSangria.statusCode).toBe(201);
    expect(primeiraSangria.json()).toMatchObject({
      saldoDinheiro: '60.00',
      repetido: false,
    });
    const replay = await post(
      admin.headers,
      `${base}/${caixaId}/sangrias`,
      sangria,
    );
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toMatchObject({
      ...primeiraSangria.json(),
      repetido: true,
    });
    expect(
      (
        await post(admin.headers, `${base}/${caixaId}/sangrias`, {
          ...sangria,
          valor: '39.00',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(admin.headers, `${base}/${caixaId}/sangrias`, {
          chaveIdempotencia: randomUUID(),
          valor: '60.01',
          motivo: 'Valor acima do disponível',
        })
      ).statusCode,
    ).toBe(409);

    const fechamento = {
      chaveIdempotencia: randomUUID(),
      contagens: contagens('60.00'),
    };
    const fechada = await post(
      admin.headers,
      `${base}/${caixaId}/fechamento`,
      fechamento,
    );
    expect(fechada.statusCode).toBe(201);
    expect(fechada.json().fechamento.contagens.DINHEIRO).toEqual({
      esperado: '60.00',
      contado: '60.00',
      diferenca: '0.00',
    });
    expect(fechada.json().fechamento.contagens).toHaveProperty('PIX');
    expect(fechada.json().fechamento.contagens).toHaveProperty('CARTAO_DEBITO');
    expect(fechada.json().fechamento.contagens).toHaveProperty(
      'CARTAO_CREDITO',
    );

    const detalhe = await app.inject({
      method: 'GET',
      url: `${base}/${caixaId}`,
      headers: admin.headers,
    });
    expect(detalhe.statusCode).toBe(200);
    expect(detalhe.json().estado).toBe('FECHADO');
    expect(detalhe.json().movimentos).toHaveLength(2);
    expect(
      (
        await post(admin.headers, `${base}/${caixaId}/fundos`, {
          chaveIdempotencia: randomUUID(),
          valor: '1.00',
          motivo: 'Após fechamento',
        })
      ).statusCode,
    ).toBe(409);

    const fechamentoReplay = await post(
      admin.headers,
      `${base}/${caixaId}/fechamento`,
      fechamento,
    );
    expect(fechamentoReplay.statusCode).toBe(201);
    expect(fechamentoReplay.json()).toMatchObject({
      ...fechada.json(),
      repetido: true,
    });
    expect(await database.caixaMovimento.count({ where: { caixaId } })).toBe(2);
    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filial.id,
        admin.user.id,
        async (client) =>
          client.query(
            'UPDATE public.caixa_movimentos SET motivo = $1 WHERE caixa_id = $2',
            ['Tentativa de alteração', caixaId],
          ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('serializa movimento e fechamento concorrentes sem gravação parcial', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const abertura = await post(admin.headers, base, abrir('100.00', 'Troco'));
    const caixaId = abertura.json().caixa.id as string;
    const [movimento, fechamento] = await Promise.all([
      post(admin.headers, `${base}/${caixaId}/fundos`, {
        chaveIdempotencia: randomUUID(),
        valor: '25.00',
        motivo: 'Concorrência',
      }),
      post(admin.headers, `${base}/${caixaId}/fechamento`, {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('100.00'),
      }),
    ]);

    expect(fechamento.statusCode).toBe(201);
    const esperado = fechamento.json().fechamento.contagens.DINHEIRO.esperado;
    if (movimento.statusCode === 201) {
      expect(esperado).toBe('125.00');
    } else {
      expect(movimento.statusCode).toBe(409);
      expect(esperado).toBe('100.00');
    }
    expect(await database.caixaMovimento.count({ where: { caixaId } })).toBe(
      movimento.statusCode === 201 ? 2 : 1,
    );
  });

  it('oculta caixas de outra empresa e rejeita movimento direto após fechamento', async () => {
    const tenantA = await tenant();
    const tenantB = await tenant();
    const filialAlternativa = await database.filial.create({
      data: {
        empresaId: tenantA.empresa.id,
        nome: 'Norte',
        cnpj: `${tenantA.empresa.cnpj.slice(0, 8)}${String(1).padStart(6, '0')}`,
        endereco: 'Rua teste',
        contato: 'Teste',
      },
    });
    const adminA = await session('ADMINISTRADOR', tenantA.empresa.id);
    const adminB = await session('ADMINISTRADOR', tenantB.empresa.id);
    const superAdmin = await session('SUPER_ADMIN', null);
    const baseA = url(tenantA.empresa.id, tenantA.filial.id);
    const baseB = url(tenantB.empresa.id, tenantB.filial.id);
    const abertura = await post(adminA.headers, baseA, abrir('10.00', 'Troco'));
    const caixaId = abertura.json().caixa.id as string;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${baseB}/${caixaId}`,
          headers: adminB.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${url(tenantA.empresa.id, filialAlternativa.id)}/${caixaId}`,
          headers: adminA.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${baseA}/${caixaId}`,
          headers: superAdmin.headers,
        })
      ).statusCode,
    ).toBe(403);
    const invisivelPorRls = await withRuntimeContext(
      tenantB.empresa.id,
      tenantB.filial.id,
      adminB.user.id,
      async (client) =>
        client.query('SELECT id FROM public.caixas WHERE id = $1', [caixaId]),
    );
    expect(invisivelPorRls.rowCount).toBe(0);
    const invisivelEmOutraFilial = await withRuntimeContext(
      tenantA.empresa.id,
      filialAlternativa.id,
      adminA.user.id,
      async (client) =>
        client.query('SELECT id FROM public.caixas WHERE id = $1', [caixaId]),
    );
    expect(invisivelEmOutraFilial.rowCount).toBe(0);
    const fechamento = await post(
      adminA.headers,
      `${baseA}/${caixaId}/fechamento`,
      {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('10.00'),
      },
    );
    expect(fechamento.statusCode).toBe(201);

    await expect(
      withRuntimeContext(
        tenantA.empresa.id,
        tenantA.filial.id,
        adminA.user.id,
        async (client) => {
          const chave = randomUUID();
          const movimentoId = randomUUID();
          await client.query(
            `INSERT INTO public.chaves_caixa
              (empresa_id, chave_idempotencia, filial_id, caixa_id, tipo,
               hash_conteudo, ator_usuario_id)
             VALUES ($1, $2, $3, $4, 'SANGRIA', repeat('a', 64), $5)`,
            [
              tenantA.empresa.id,
              chave,
              tenantA.filial.id,
              caixaId,
              adminA.user.id,
            ],
          );
          await client.query(
            `INSERT INTO public.caixa_movimentos
              (id, empresa_id, filial_id, caixa_id, tipo, meio, valor, motivo,
               chave_idempotencia, ator_usuario_id)
             VALUES ($1, $2, $3, $4, 'SANGRIA', 'DINHEIRO', 1.00,
                     'Tentativa direta', $5, $6)`,
            [
              movimentoId,
              tenantA.empresa.id,
              tenantA.filial.id,
              caixaId,
              chave,
              adminA.user.id,
            ],
          );
        },
      ),
    ).rejects.toMatchObject({ code: 'PCA01' });
    expect(await database.caixaMovimento.count({ where: { caixaId } })).toBe(1);
  });

  it('reverte abertura e auditoria juntas quando a auditoria falha', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    await pool.query(`
      CREATE FUNCTION public.caixa_test_rejeitar_auditoria()
      RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.acao = 'ABRIR_CAIXA' THEN
          RAISE EXCEPTION 'Falha de auditoria de teste';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER caixa_test_rejeitar_auditoria
      BEFORE INSERT ON public.eventos_auditoria
      FOR EACH ROW EXECUTE FUNCTION public.caixa_test_rejeitar_auditoria();
    `);
    try {
      const response = await post(
        admin.headers,
        url(dados.empresa.id, dados.filial.id),
        abrir('5.00', 'Troco'),
      );
      expect(response.statusCode).toBe(500);
      expect(await database.caixa.count()).toBe(0);
      expect(await database.caixaMovimento.count()).toBe(0);
    } finally {
      await pool.query(`
        DROP TRIGGER IF EXISTS caixa_test_rejeitar_auditoria
          ON public.eventos_auditoria;
        DROP FUNCTION IF EXISTS public.caixa_test_rejeitar_auditoria();
      `);
    }
  });
});
