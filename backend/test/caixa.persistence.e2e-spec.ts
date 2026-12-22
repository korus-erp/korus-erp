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
    await prepararSemEntregaConcorrente(app, async () => {
      await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.caixa_fechamento_contagens, public.caixa_fechamentos,
        public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas,
        public.ordens_servico_decisoes, public.ordens_servico_links_decisao,
        public.importacoes_produtos, public.ordens_servico_identificadores,
        public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos,
        public.ordens_servico_proposta_itens, public.ordens_servico_propostas,
        public.ordens_servico_recibo_eventos, public.chaves_os,
        public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque,
        public.movimentos_locais, public.saldos_locais, public.locais_estoque,
        public.recuperacoes_senha, public.convites_administrador,
        public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao,
        public.sessoes, public.usuario_filial_historico, public.usuario_credenciais,
        public.usuarios, public.identificadores_imei, public.unidades_fisicas,
        public.movimentos_estoque, public.saldos_estoque, public.produtos,
        public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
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

  it('MVP-10: histórico administrativo de caixa minimiza motivo e continua vedado ao operacional', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const operacional = await session('OPERACIONAL', dados.empresa.id, dados.filial.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const motivo = 'Troco pessoa@empresa.test CPF 529.982.247-25';
    const aberta = await post(admin.headers, base, abrir('10.00', motivo));
    expect(aberta.statusCode).toBe(201);
    const id: string = aberta.json().caixa.id;
    const history = await app.inject({ method: 'GET', url: `${base}/${id}`, headers: admin.headers });
    expect(history.statusCode).toBe(200);
    expect(history.json().movimentos[0].motivo).toContain('Troco');
    expect(JSON.stringify(history.json().movimentos)).not.toContain('pessoa@empresa.test');
    expect(JSON.stringify(history.json().movimentos)).not.toContain('529.982.247-25');
    expect((await database.caixaMovimento.findFirstOrThrow({ where: { caixaId: id } })).motivo).toBe(motivo);
    expect((await app.inject({ method: 'GET', url: `${base}/${id}`, headers: operacional.headers })).statusCode).toBe(403);
  });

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
    perfil: 'ADMINISTRADOR' | 'OPERACIONAL' = 'ADMINISTRADOR',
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
    const paginaAbertos = await app.inject({
      method: 'GET',
      url: `${base}?estado=ABERTO&pagina=2&limite=1`,
      headers: admin.headers,
    });
    expect(paginaAbertos.statusCode).toBe(200);
    expect(paginaAbertos.json()).toMatchObject({
      total: 2, pagina: 2, limite: 1, itens: [{ estado: 'ABERTO' }],
    });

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
    const sangriaRejeitada = await post(admin.headers, `${base}/${caixaId}/sangrias`, {
      chaveIdempotencia: randomUUID(),
      valor: '60.01',
      motivo: 'Valor acima do disponível',
    });
    expect(sangriaRejeitada.statusCode).toBe(409);
    expect(sangriaRejeitada.json()).toMatchObject({ code: 'SALDO_INSUFICIENTE' });
    const detalheAberto = await app.inject({
      method: 'GET', url: `${base}/${caixaId}`, headers: admin.headers,
    });
    expect(detalheAberto.json()).toMatchObject({ saldoDinheiro: '60.00', estado: 'ABERTO' });
    expect(detalheAberto.json().movimentos).toEqual([
      expect.objectContaining({ atorUsuarioId: admin.user.id, atorNome: admin.user.nome }),
      expect.objectContaining({ atorUsuarioId: admin.user.id, atorNome: admin.user.nome }),
    ]);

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
    expect(detalhe.json()).toMatchObject({
      estado: 'FECHADO',
      abertaPorNome: admin.user.nome,
      fechadoPorNome: admin.user.nome,
      fechamento: fechada.json().fechamento,
    });
    expect(detalhe.json().saldoDinheiro).toBeNull();
    expect(detalhe.json().movimentos).toHaveLength(2);
    const historicoOperacional = await app.inject({
      method: 'GET',
      url: `${base}/${caixaId}`,
      headers: operacional.headers,
    });
    expect(historicoOperacional.statusCode).toBe(403);
    expect(historicoOperacional.json()).not.toHaveProperty('movimentos');
    const listarFechados = (headers: typeof admin.headers) => app.inject({
      method: 'GET', url: `${base}?estado=FECHADO&pagina=1`, headers,
    });
    const fechados = await listarFechados(admin.headers);
    expect(fechados.statusCode).toBe(200);
    expect(fechados.json()).toMatchObject({ total: 1, itens: [{ id: caixaId, estado: 'FECHADO' }] });
    expect((await listarFechados(operacional.headers)).statusCode).toBe(403);
    const outraEmpresa = await tenant();
    const outroAdmin = await session('ADMINISTRADOR', outraEmpresa.empresa.id);
    expect((await listarFechados(outroAdmin.headers)).statusCode).toBe(403);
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

  it('identifica quem abriu o caixa sem fundo mesmo na ausência de movimentos', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const abertura = await post(admin.headers, base, abrir('0.00'));
    expect(abertura.statusCode).toBe(201);
    const caixaId = abertura.json().caixa.id as string;
    const detalhe = await app.inject({
      method: 'GET', url: `${base}/${caixaId}`, headers: admin.headers,
    });
    expect(detalhe.statusCode).toBe(200);
    expect(detalhe.json()).toMatchObject({
      abertaPorNome: admin.user.nome,
      fechadoPorNome: null,
      movimentos: [],
    });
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

  it('serializa duas requisições idênticas e rejeita replay incompatível ou sem acesso', async () => {
    const dados = await tenant();
    const outro = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const outroAdmin = await session('ADMINISTRADOR', dados.empresa.id);
    const adminExterno = await session('ADMINISTRADOR', outro.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const caixaId = (
      await post(admin.headers, base, abrir('20.00', 'Troco'))
    ).json().caixa.id as string;
    const target = `${base}/${caixaId}/sangrias`;
    const comando = {
      chaveIdempotencia: randomUUID(),
      valor: '5.00',
      motivo: 'Cofre',
    };
    const respostas = await Promise.all([
      post(admin.headers, target, comando),
      post(admin.headers, target, comando),
    ]);
    expect(respostas.map((item) => item.statusCode)).toEqual([201, 201]);
    expect(
      respostas
        .map((item) => item.json().repetido)
        .sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    expect(respostas[0].json().movimento.id).toBe(
      respostas[1].json().movimento.id,
    );
    expect(await database.caixaMovimento.count({ where: { caixaId } })).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { entidadeId: respostas[0].json().movimento.id },
      }),
    ).toBe(1);
    expect(
      (await post(admin.headers, target, { ...comando, valor: '4.00' }))
        .statusCode,
    ).toBe(409);
    expect((await post(outroAdmin.headers, target, comando)).statusCode).toBe(
      409,
    );
    expect(
      (
        await post(
          adminExterno.headers,
          `${url(outro.empresa.id, outro.filial.id)}/${caixaId}/sangrias`,
          comando,
        )
      ).statusCode,
    ).toBe(404);

    const fechamento = await post(
      admin.headers,
      `${base}/${caixaId}/fechamento`,
      {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('15.00'),
      },
    );
    expect(fechamento.statusCode).toBe(201);
    const replay = await post(admin.headers, target, comando);
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toMatchObject({
      ...respostas[0].json(),
      repetido: true,
    });
    await database.sessao.updateMany({
      where: { usuarioId: admin.user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    expect((await post(admin.headers, target, comando)).statusCode).toBe(401);
    expect(await database.caixaMovimento.count({ where: { caixaId } })).toBe(2);
  });

  it('mantém uma única transição ao concorrerem dois fechamentos e uma sangria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const caixaId = (
      await post(admin.headers, base, abrir('30.00', 'Troco'))
    ).json().caixa.id as string;
    const target = `${base}/${caixaId}`;
    const [a, b, sangria] = await Promise.all([
      post(admin.headers, `${target}/fechamento`, {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('30.00'),
      }),
      post(admin.headers, `${target}/fechamento`, {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('30.00'),
      }),
      post(admin.headers, `${target}/sangrias`, {
        chaveIdempotencia: randomUUID(),
        valor: '4.00',
        motivo: 'Cofre',
      }),
    ]);
    expect([a.statusCode, b.statusCode].sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect([201, 409]).toContain(sangria.statusCode);
    const fechamento = await database.caixaFechamento.findUniqueOrThrow({
      where: { caixaId },
      include: { contagens: true },
    });
    expect(fechamento.contagens).toHaveLength(4);
    expect(
      fechamento.contagens
        .find((c) => c.meio === 'DINHEIRO')
        ?.esperado.toFixed(2),
    ).toBe(sangria.statusCode === 201 ? '26.00' : '30.00');
    expect(await database.caixaFechamento.count({ where: { caixaId } })).toBe(
      1,
    );
    expect(
      await database.eventoAuditoria.count({
        where: { entidadeId: caixaId, acao: 'FECHAR_CAIXA' },
      }),
    ).toBe(1);
    const auditoria = await database.eventoAuditoria.findFirstOrThrow({
      where: { entidadeId: caixaId, acao: 'FECHAR_CAIXA' },
    });
    expect(auditoria.ocorridoEm).toEqual(fechamento.fechadoEm);
    expect(auditoria.depois).toMatchObject({
      fechadoEm: fechamento.fechadoEm.toISOString(),
    });
    expect(
      (await database.caixa.findUniqueOrThrow({ where: { id: caixaId } }))
        .fechadoEm,
    ).toEqual(fechamento.fechadoEm);
    expect(
      (
        await post(admin.headers, `${target}/fundos`, {
          chaveIdempotencia: randomUUID(),
          valor: '1.00',
          motivo: 'Tardio',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('grava quatro contagens, diferenças com sinal e esperado de dinheiro exato', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const caixaId = (
      await post(admin.headers, base, abrir('10.00', 'Troco'))
    ).json().caixa.id as string;
    expect(
      (
        await post(admin.headers, `${base}/${caixaId}/fundos`, {
          chaveIdempotencia: randomUUID(),
          valor: '3.50',
          motivo: 'Reposição',
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await post(admin.headers, `${base}/${caixaId}/sangrias`, {
          chaveIdempotencia: randomUUID(),
          valor: '2.25',
          motivo: 'Retirada',
        })
      ).statusCode,
    ).toBe(201);
    const response = await post(
      admin.headers,
      `${base}/${caixaId}/fechamento`,
      {
        chaveIdempotencia: randomUUID(),
        contagens: {
          ...contagens('12.25'),
          PIX: '1.00',
          CARTAO_DEBITO: '0.00',
          CARTAO_CREDITO: '0.00',
        },
      },
    );
    expect(response.statusCode).toBe(201);
    const rows = await database.caixaFechamentoContagem.findMany({
      where: { caixaId },
    });
    expect(rows).toHaveLength(4);
    expect(rows.find((row) => row.meio === 'DINHEIRO')).toMatchObject({
      meio: 'DINHEIRO',
    });
    expect(
      rows.find((row) => row.meio === 'DINHEIRO')?.esperado.toFixed(2),
    ).toBe('11.25');
    expect(
      rows.find((row) => row.meio === 'DINHEIRO')?.diferenca.toFixed(2),
    ).toBe('1.00');
    expect(rows.find((row) => row.meio === 'PIX')?.diferenca.toFixed(2)).toBe(
      '1.00',
    );
    expect(
      (await database.caixa.findUniqueOrThrow({ where: { id: caixaId } }))
        .fechadoEm,
    ).toEqual(
      (await database.caixaFechamento.findUniqueOrThrow({ where: { caixaId } }))
        .fechadoEm,
    );
  });

  it('rejeita fechamento parcial no COMMIT e registra diferença negativa sem ajuste de saldo', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const caixaId = (
      await post(admin.headers, base, abrir('10.00', 'Troco'))
    ).json().caixa.id as string;
    await expect(
      withRuntimeContext(
        dados.empresa.id,
        dados.filial.id,
        admin.user.id,
        async (client) => {
          const chave = randomUUID();
          await client.query(
            `INSERT INTO public.chaves_caixa
           (empresa_id, chave_idempotencia, filial_id, caixa_id, tipo,
            hash_conteudo, ator_usuario_id, resultado)
           VALUES ($1, $2, $3, $4, 'FECHAR', repeat('a', 64), $5, '{}'::jsonb)`,
            [dados.empresa.id, chave, dados.filial.id, caixaId, admin.user.id],
          );
          const fechamentoId = randomUUID();
          await client.query(
            `INSERT INTO public.caixa_fechamentos
           (id, empresa_id, filial_id, caixa_id, chave_idempotencia, fechado_por)
           VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              fechamentoId,
              dados.empresa.id,
              dados.filial.id,
              caixaId,
              chave,
              admin.user.id,
            ],
          );
          await client.query(
            `INSERT INTO public.caixa_fechamento_contagens
           (empresa_id, filial_id, caixa_id, fechamento_id, meio, esperado, contado, diferenca)
           VALUES ($1, $2, $3, $4, 'DINHEIRO', 10.00, 10.00, 0.00)`,
            [dados.empresa.id, dados.filial.id, caixaId, fechamentoId],
          );
        },
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await database.caixaFechamento.count({ where: { caixaId } })).toBe(
      0,
    );
    expect(
      (await database.caixa.findUniqueOrThrow({ where: { id: caixaId } }))
        .fechadoEm,
    ).toBeNull();
    const response = await post(
      admin.headers,
      `${base}/${caixaId}/fechamento`,
      {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('8.00'),
      },
    );
    expect(response.statusCode).toBe(201);
    expect(response.json().fechamento.contagens.DINHEIRO).toEqual({
      esperado: '10.00',
      contado: '8.00',
      diferenca: '-2.00',
    });
    expect(await database.caixaMovimento.count({ where: { caixaId } })).toBe(1);
  });

  it('reverte fechamento, marcador, chave e contagens quando a auditoria falha', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const caixaId = (
      await post(admin.headers, base, abrir('10.00', 'Troco'))
    ).json().caixa.id as string;
    const chave = randomUUID();
    await pool.query(`
      CREATE FUNCTION public.caixa_test_rejeitar_fechamento_auditoria()
      RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.acao = 'FECHAR_CAIXA' THEN
          RAISE EXCEPTION 'Falha de auditoria de fechamento';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER caixa_test_rejeitar_fechamento_auditoria
      BEFORE INSERT ON public.eventos_auditoria
      FOR EACH ROW EXECUTE FUNCTION public.caixa_test_rejeitar_fechamento_auditoria();
    `);
    try {
      expect(
        (
          await post(admin.headers, `${base}/${caixaId}/fechamento`, {
            chaveIdempotencia: chave,
            contagens: contagens('10.00'),
          })
        ).statusCode,
      ).toBe(500);
      expect(await database.caixaFechamento.count({ where: { caixaId } })).toBe(
        0,
      );
      expect(
        await database.caixaFechamentoContagem.count({ where: { caixaId } }),
      ).toBe(0);
      expect(
        await database.chaveCaixa.count({
          where: { chaveIdempotencia: chave },
        }),
      ).toBe(0);
      expect(
        (await database.caixa.findUniqueOrThrow({ where: { id: caixaId } }))
          .fechadoEm,
      ).toBeNull();
    } finally {
      await pool.query(`
        DROP TRIGGER IF EXISTS caixa_test_rejeitar_fechamento_auditoria
          ON public.eventos_auditoria;
        DROP FUNCTION IF EXISTS public.caixa_test_rejeitar_fechamento_auditoria();
      `);
    }
  });

  it('obtém o instante de fechamento depois de aguardar o bloqueio do caixa', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const caixaId = (await post(admin.headers, base, abrir('0.00'))).json()
      .caixa.id as string;
    const blocker = await pool.connect();
    let closing: ReturnType<typeof post> | undefined;
    await blocker.query('BEGIN');
    try {
      await blocker.query(
        'SELECT id FROM public.caixas WHERE id = $1 FOR UPDATE',
        [caixaId],
      );
      closing = post(admin.headers, `${base}/${caixaId}/fechamento`, {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('0.00'),
      });
      let waiting = false;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await pool.query(`
          SELECT 1 FROM pg_locks
          WHERE NOT granted AND pid <> pg_backend_pid()
          LIMIT 1`);
        if (result.rowCount) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
      const release = (
        await pool.query<{ instante: Date }>(
          'SELECT clock_timestamp() AS instante',
        )
      ).rows[0].instante;
      await blocker.query('COMMIT');
      const response = await closing;
      expect(response.statusCode).toBe(201);
      const fechamento = await database.caixaFechamento.findUniqueOrThrow({
        where: { caixaId },
      });
      expect(fechamento.fechadoEm.getTime()).toBeGreaterThanOrEqual(
        release.getTime() - 1,
      );
      expect(
        (await database.caixa.findUniqueOrThrow({ where: { id: caixaId } }))
          .fechadoEm,
      ).toEqual(fechamento.fechadoEm);
    } finally {
      await blocker.query('ROLLBACK');
      await closing?.catch(() => undefined);
      blocker.release();
    }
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
    const nomes = (client: PoolClient) =>
      client.query('SELECT * FROM public.korus_caixa_nomes_responsaveis($1)', [caixaId]);
    expect((await withRuntimeContext(tenantA.empresa.id, tenantA.filial.id, adminA.user.id, nomes)).rows)
      .toEqual([{ atorUsuarioId: adminA.user.id, nome: adminA.user.nome }]);
    expect((await withRuntimeContext(tenantA.empresa.id, filialAlternativa.id, adminA.user.id, nomes)).rows)
      .toEqual([]);
    expect((await withRuntimeContext(tenantB.empresa.id, tenantB.filial.id, adminB.user.id, nomes)).rows)
      .toEqual([]);
    const operacional = await session('OPERACIONAL', tenantA.empresa.id, tenantA.filial.id);
    await expect(withRuntimeContext(tenantA.empresa.id, tenantA.filial.id, operacional.user.id, nomes, 'OPERACIONAL'))
      .rejects.toMatchObject({ code: '42501' });
    expect(
      (
        await post(adminB.headers, `${baseB}/${caixaId}/fundos`, {
          chaveIdempotencia: randomUUID(),
          valor: '1.00',
          motivo: 'Outro tenant',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await post(
          adminA.headers,
          `${url(tenantA.empresa.id, filialAlternativa.id)}/${caixaId}/fundos`,
          {
            chaveIdempotencia: randomUUID(),
            valor: '1.00',
            motivo: 'Outra filial',
          },
        )
      ).statusCode,
    ).toBe(404);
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

  it('protege FK composta, RLS sem contexto e privilégios da credencial runtime', async () => {
    const a = await tenant();
    const b = await tenant();
    const adminA = await session('ADMINISTRADOR', a.empresa.id);
    const caixaB = (
      await post(
        (await session('ADMINISTRADOR', b.empresa.id)).headers,
        url(b.empresa.id, b.filial.id),
        abrir('0.00'),
      )
    ).json().caixa.id as string;
    const identity = await runtime.query<{
      rolbypassrls: boolean;
      rolname: string;
    }>(
      `SELECT rolname, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    expect(identity.rows[0]).toEqual({
      rolname: 'korus_runtime',
      rolbypassrls: false,
    });
    const noContext = await runtime.query('SELECT id FROM public.caixas');
    expect(noContext.rowCount).toBe(0);
    await expect(
      runtime.query(
        'INSERT INTO public.caixas (id, empresa_id, filial_id, aberta_por) VALUES ($1,$2,$3,$4)',
        [randomUUID(), a.empresa.id, a.filial.id, adminA.user.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      withRuntimeContext(
        a.empresa.id,
        a.filial.id,
        adminA.user.id,
        async (client) => {
          await client.query(
            `INSERT INTO public.chaves_caixa
           (empresa_id, chave_idempotencia, filial_id, caixa_id, tipo,
            hash_conteudo, ator_usuario_id, resultado)
           VALUES ($1,$2,$3,$4,'FECHAR',repeat('a',64),$5,'{}'::jsonb)`,
            [a.empresa.id, randomUUID(), a.filial.id, caixaB, adminA.user.id],
          );
          await client.query('SET CONSTRAINTS ALL IMMEDIATE');
        },
      ),
    ).rejects.toMatchObject({ code: '23503' });
    expect(
      await database.chaveCaixa.count({ where: { caixaId: caixaB } }),
    ).toBe(1);
  });

  it('rejeita abertura e replay depois da inativação da filial', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const base = url(dados.empresa.id, dados.filial.id);
    const comando = abrir('0.00');
    expect((await post(admin.headers, base, comando)).statusCode).toBe(201);
    await database.filial.create({
      data: {
        empresaId: dados.empresa.id,
        nome: 'Filial ativa remanescente',
        cnpj: `${dados.empresa.cnpj.slice(0, 8)}000001`,
        endereco: 'Rua teste',
        contato: 'Teste',
      },
    });
    await database.filial.update({
      where: { id: dados.filial.id },
      data: { ativa: false },
    });
    expect((await post(admin.headers, base, comando)).statusCode).toBe(403);
    expect((await post(admin.headers, base, abrir('0.00'))).statusCode).toBe(
      403,
    );
    expect(
      await database.caixa.count({ where: { empresaId: dados.empresa.id } }),
    ).toBe(1);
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
