import { ContaRepository } from '../src/minha-conta/conta.repository.js';
import { EntregarConfirmacoesService } from '../src/minha-conta/entregar-confirmacoes.service.js';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { Writable } from 'node:stream';
import { EntregarConvitesService } from '../src/administradores/entregar-convites.service.js';
import {
  SmtpConfig,
  SmtpConviteEmailGateway,
} from '../src/administradores/smtp.gateway.js';
import { SmtpTransport } from '../src/email/smtp-transport.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import {
  criarHashDeSenha,
  verificarSenha,
} from '../src/identidades/domain/senha.js';
import { AdministradoresRepository } from '../src/administradores/administradores.repository.js';
import { ProcessarConvitesService } from '../src/administradores/processar-convites.service.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { RecuperacaoRepository } from '../src/recuperacao-senha/recuperacao.repository.js';
import { ProcessarRecuperacoesService } from '../src/recuperacao-senha/processar-recuperacoes.service.js';
import { SmtpConfigurationService } from '../src/email/smtp-configuration.service.js';

const origin = 'http://localhost:3000';
const senha = 'senha-operacional-teste123';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

describe('API de operacionais, RLS, histórico e convites em PostgreSQL real', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let runtime: Pool;
  let database: PrismaClient;
  let senhaHash: string;
  let empresaId: string;
  let filialId: string;
  let destinoId: string;
  let adminId: string;
  let headers: Record<string, string>;
  let convites: AdministradoresRepository;
  const httpLogs: string[] = [];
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
    senhaHash = await criarHashDeSenha(senha);
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EntregarConfirmacoesService).useValue({})
      .overrideProvider(ProcessarRecuperacoesService)
      .useValue({})
      .overrideProvider(ProcessarConvitesService)
      .useValue({ despertar() {} })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({
        logger: {
          stream: new Writable({
            write(chunk: Buffer, _encoding, callback) {
              httpLogs.push(chunk.toString());
              callback();
            },
          }),
        },
      }),
      { logger: false },
    );
    await configureAuthHttp(app, config);
    await app.init();
    convites = app.get(AdministradoresRepository);
  });
  beforeEach(async () => {
    httpLogs.length = 0;
    await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_terceiros, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas_modulos, public.empresas_configuracoes_modulares, public.empresas`;
    const empresa = await criarEmpresa();
    empresaId = empresa.id;
    filialId = empresa.filiais[0].id;
    destinoId = (await filial(empresaId)).id;
    const admin = await database.usuario.create({
      data: {
        nome: 'Admin',
        email: 'admin@empresa.test',
        perfil: 'ADMINISTRADOR',
        empresaId,
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash } },
      },
    });
    adminId = admin.id;
    headers = await login(admin.email);
  });
  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function criarEmpresa() {
    const data = cadastroPersistidoParaTeste();
    return database.empresa.create({
      data: {
        ...data,
        filiais: {
          create: {
            nome: 'Matriz',
            cnpj: data.cnpj,
            endereco: 'Rua teste',
            contato: 'teste@empresa.test',
          },
        },
      },
      include: { filiais: true },
    });
  }
  async function filial(empresa: string, ativa = true) {
    const e = await database.empresa.findUniqueOrThrow({
      where: { id: empresa },
    });
    return database.filial.create({
      data: {
        empresaId: empresa,
        nome: 'Filial teste',
        cnpj:
          e.cnpj.slice(0, 8) +
          randomBytes(2).toString('hex').toUpperCase() +
          '00',
        endereco: 'Rua teste',
        contato: 'teste@empresa.test',
        ativa,
      },
    });
  }
  async function login(email: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email, senha },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find((c) => c.name === 'korus_session');
    if (!cookie) throw new Error('Sessão obrigatória.');
    return { origin, cookie: `korus_session=${cookie.value}` };
  }
  const base = () => `/empresas/${empresaId}/filiais/${filialId}/usuarios`;
  it('MVP-10: minimiza auditoria SQL sem alterar os contratos de gestão de operacionais', async () => {
    const created = await criar('privado@empresa.test');
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    expect(created.json()).toMatchObject({ id, nome: 'Operacional', email: 'privado@empresa.test' });
    const edit = await app.inject({ method: 'PATCH', url: `${base()}/${id}`, headers,
      payload: { nome: 'Novo nome privado', email: 'novo.privado@empresa.test' } });
    expect(edit.statusCode).toBe(200);
    expect(edit.json()).toMatchObject({ nome: 'Novo nome privado', email: 'novo.privado@empresa.test' });
    const detail = await app.inject({ method: 'GET', url: `${base()}/${id}`, headers });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({ nome: 'Novo nome privado', email: 'novo.privado@empresa.test' });
    const events = await database.eventoAuditoria.findMany({ where: { entidadeId: id,
      acao: { in: ['CRIAR_OPERACIONAL', 'EDITAR_OPERACIONAL'] } } });
    expect(events).toHaveLength(2);
    expect(events.find((e) => e.acao === 'CRIAR_OPERACIONAL')?.depois).toEqual({ estado: 'PENDENTE_ATIVACAO', habilitada: false });
    expect(events.find((e) => e.acao === 'EDITAR_OPERACIONAL')?.depois).toEqual({ estado: 'PENDENTE_ATIVACAO', habilitada: false, nomeAlterado: true, emailAlterado: true });
    for (const value of ['privado@empresa.test', 'novo.privado@empresa.test', 'Novo nome privado', 'Operacional']) expect(JSON.stringify(events)).not.toContain(value);
    expect(events.every((e) => e.atorUsuarioId === adminId && e.empresaId === empresaId && e.filialId === filialId)).toBe(true);
  });

  it.each(['CRIAR_OPERACIONAL', 'EDITAR_OPERACIONAL'])('MVP-10: falha de auditoria reverte %s', async (acao) => {
    const id = acao === 'EDITAR_OPERACIONAL' ? (await criar()).json().id as string : null;
    await pool.query(`CREATE FUNCTION public.mvp10_rejeitar_auditoria() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.acao = '${acao}' THEN RAISE EXCEPTION 'falha sintética'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER mvp10_rejeitar_auditoria BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.mvp10_rejeitar_auditoria()`);
    try {
      const response = id ? await app.inject({ method: 'PATCH', url: `${base()}/${id}`, headers,
        payload: { nome: 'Alterado', email: 'alterado@empresa.test' } }) : await criar();
      expect(response.statusCode).toBe(500);
      if (id) expect(await database.usuario.findUnique({ where: { id } })).toMatchObject({ nome: 'Operacional', email: 'op@empresa.test' });
      else expect(await database.usuario.count({ where: { perfil: 'OPERACIONAL' } })).toBe(0);
      expect(await database.eventoAuditoria.count({ where: { acao } })).toBe(0);
    } finally {
      await pool.query('DROP TRIGGER mvp10_rejeitar_auditoria ON public.eventos_auditoria; DROP FUNCTION public.mvp10_rejeitar_auditoria()');
    }
  });

  it('MVP-10: protege gravação e projeção de motivos legados, segregando antes da contagem', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    const sensitive = 'Solicitação pessoa@empresa.test CPF 529.982.247-25 telefone (11) 99999-9999 IMEI 490154203237518 token=privado';
    const response = await app.inject({ method: 'POST', url: `${base()}/${id}/bloquear`, headers,
      payload: { justificativa: sensitive } });
    expect(response.statusCode).toBe(200);
    const stored = await database.eventoAuditoria.findFirstOrThrow({ where: { entidadeId: id, acao: 'BLOQUEAR_CONTA' } });
    expect(JSON.stringify(stored.depois)).not.toContain('pessoa@empresa.test');
    // Synthetic legacy event is inserted directly by the fixture's migrator;
    // existing events are never changed, even in this privacy test.
    await database.eventoAuditoria.createMany({ data: ['OPERACIONAL', 'COMERCIAL', 'ADMINISTRATIVO'].map((escopo) => ({
      atorTipo: 'USUARIO', atorUsuarioId: adminId, acao: 'DESBLOQUEAR_CONTA', entidade: 'USUARIO',
      entidadeId: id, resultado: 'SUCESSO', escopo, empresaId, filialId, depois: { justificativa: sensitive },
    })) });
    const history = await app.inject({ method: 'GET', url: `${base()}/${id}/historico-bloqueios?limite=1`, headers });
    expect(history.statusCode).toBe(200);
    expect(history.json()).toMatchObject({ total: 2, itens: [{ responsavel: 'Admin' }] });
    const serialized = JSON.stringify(history.json());
    for (const value of ['pessoa@empresa.test', '529.982.247-25', '490154203237518', '99999-9999', 'privado', 'depois', 'antes']) expect(serialized).not.toContain(value);
    // The historical payload remains intact in storage.
    expect(await database.eventoAuditoria.count({ where: { entidadeId: id, acao: 'DESBLOQUEAR_CONTA' } })).toBe(3);
  });

  function criar(email = 'op@empresa.test') {
    return app.inject({
      method: 'POST',
      url: base(),
      headers,
      payload: { nome: 'Operacional', email },
    });
  }
  function transferir(id: string, destino = destinoId, h = headers) {
    return app.inject({
      method: 'POST',
      url: `${base()}/${id}/transferencia`,
      headers: h,
      payload: { filialDestinoId: destino },
    });
  }
  async function solicitar(id: string) {
    const r = await app.inject({
      method: 'POST',
      url: `${base()}/${id}/convite`,
      headers,
    });
    expect(r.statusCode).toBe(202);
  }
  async function reservar(id: string) {
    await solicitar(id);
    const token = randomBytes(32).toString('base64url');
    const entrega = await convites.obterEntrega(hash(token));
    expect(entrega?.usuarioId).toBe(id);
    if (!entrega) throw new Error('Entrega obrigatória.');
    return { token, entrega };
  }
  async function ativar(id: string) {
    const { token, entrega } = await reservar(id);
    expect(await convites.concluirEntrega(entrega, true)).toBe(true);
    const response = await app.inject({
      method: 'POST',
      url: '/auth/ativacao',
      headers: { origin },
      payload: { token, senha },
    });
    expect(response.statusCode).toBe(200);
    return token;
  }

  async function linkRecuperacao() {
    const id: string = (await criar()).json().id;
    await ativar(id);
    await app.inject({
      method: 'POST',
      url: '/auth/recuperacao',
      headers: { origin },
      payload: { email: 'op@empresa.test' },
    });
    const token = randomBytes(32).toString('base64url');
    const repository = app.get(RecuperacaoRepository);
    const entrega = await repository.reservar(hash(token));
    if (!entrega) throw new Error('Entrega obrigatória.');
    await repository.concluir(entrega, true);
    return { id, token, entrega };
  }
  function redefinicao(
    token: string,
    requestHeaders: Record<string, string> = { origin },
  ) {
    return app.inject({
      method: 'POST',
      url: '/auth/redefinicao',
      headers: requestHeaders,
      payload: { token, senha: 'NovaSenha123' },
    });
  }

  it('rejeita link expirado, token de convite, origem ausente e origem não autorizada', async () => {
    const { id, token } = await linkRecuperacao();
    const invitation = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: id },
    });
    expect(
      await app
        .get(RecuperacaoRepository)
        .redefinir(invitation.tokenHash!, senhaHash),
    ).toBe(false);
    expect((await redefinicao(token, {})).statusCode).toBe(403);
    expect(
      (await redefinicao(token, { origin: 'https://intruso.test' })).statusCode,
    ).toBe(403);
    const options = await app.inject({
      method: 'OPTIONS',
      url: '/auth/redefinicao',
      headers: { origin, 'access-control-request-method': 'POST' },
    });
    expect(options.headers['access-control-allow-origin']).toBe(origin);
    const evil = await app.inject({
      method: 'OPTIONS',
      url: '/auth/redefinicao',
      headers: {
        origin: 'https://intruso.test',
        'access-control-request-method': 'POST',
      },
    });
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    await pool.query(
      'UPDATE public.recuperacoes_senha SET expira_em = clock_timestamp() WHERE usuario_id = $1',
      [id],
    );
    expect((await redefinicao(token)).statusCode).toBe(400);
    expect(
      await verificarSenha(
        senha,
        (
          await database.usuarioCredencial.findUniqueOrThrow({
            where: { usuarioId: id },
          })
        ).senhaHash,
      ),
    ).toBe(true);
  });

  it.each([
    'conta',
    'empresa',
    'filial',
    'transferencia',
    'email',
    'credencial',
  ] as const)(
    'invalida recuperação após alteração de %s, sem ressuscitar o link',
    async (mudanca) => {
      const { id, token } = await linkRecuperacao();
      if (mudanca === 'conta') {
        await database.usuario.update({
          where: { id },
          data: { estado: 'BLOQUEADA' },
        });
        await database.usuario.update({
          where: { id },
          data: { estado: 'ATIVA' },
        });
      } else if (mudanca === 'empresa') {
        await database.empresa.update({
          where: { id: empresaId },
          data: { status: 'BLOQUEADA' },
        });
        await database.empresa.update({
          where: { id: empresaId },
          data: { status: 'ATIVA' },
        });
      } else if (mudanca === 'filial') {
        await database.filial.update({
          where: { id: filialId },
          data: { ativa: false },
        });
        await database.filial.update({
          where: { id: filialId },
          data: { ativa: true },
        });
      } else if (mudanca === 'transferencia') {
        expect((await transferir(id)).statusCode).toBe(200);
      } else if (mudanca === 'credencial') {
        await database.usuarioCredencial.delete({ where: { usuarioId: id } });
        await database.usuarioCredencial.create({
          data: { usuarioId: id, senhaHash },
        });
      } else
        await database.usuario.update({
          where: { id },
          data: { email: 'novo@empresa.test' },
        });
      expect((await redefinicao(token)).statusCode).toBe(400);
      expect(
        await verificarSenha(
          senha,
          (
            await database.usuarioCredencial.findUniqueOrThrow({
              where: { usuarioId: id },
            })
          ).senhaHash,
        ),
      ).toBe(true);
    },
  );

  it('consome uma única vez em redefinições concorrentes', async () => {
    const { token } = await linkRecuperacao();
    const respostas = await Promise.all([
      redefinicao(token),
      redefinicao(token),
    ]);
    expect(respostas.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      200, 400,
    ]);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'REDEFINIR_SENHA' },
      }),
    ).toBe(1);
  });

  it('limita recuperação e redefinição em janelas distintas, inclusive entradas malformadas', async () => {
    for (let i = 0; i < 5; i++) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/recuperacao',
            headers: { origin },
            payload: { email: 'ausente@empresa.test' },
          })
        ).statusCode,
      ).toBe(202);
      expect((await redefinicao('invalido')).statusCode).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/recuperacao',
          headers: { origin },
          payload: { email: 'ausente@empresa.test' },
        })
      ).statusCode,
    ).toBe(429);
    expect((await redefinicao('invalido')).statusCode).toBe(429);
  });

  it('impede leitura e escrita direta de recuperações pelo runtime', async () => {
    await expect(
      runtime.query('SELECT * FROM public.recuperacoes_senha'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('DELETE FROM public.recuperacoes_senha'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      runtime.query('SELECT public.korus_recuperacao_elegivel($1)', [adminId]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('mantém resposta neutra mesmo quando a auditoria da solicitação falha', async () => {
    await pool.query(`CREATE FUNCTION public.falhar_solicitacao_reset_teste() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'SOLICITAR_RECUPERACAO' THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER falhar_solicitacao_reset_teste BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.falhar_solicitacao_reset_teste()`);
    try {
      for (const email of ['admin@empresa.test', 'ausente@empresa.test']) {
        const response = await app.inject({
          method: 'POST',
          url: '/auth/recuperacao',
          headers: { origin },
          payload: { email },
        });
        expect(response.statusCode).toBe(202);
        expect(response.json()).toEqual({ estado: 'RECEBIDO' });
      }
      expect(
        (
          await pool.query(
            'SELECT count(*)::int AS total FROM public.recuperacoes_senha',
          )
        ).rows[0].total,
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER falhar_solicitacao_reset_teste ON public.eventos_auditoria; DROP FUNCTION public.falhar_solicitacao_reset_teste()',
      );
    }
  });

  it('expira o link em 30 minutos e limita reemissão a um envio por minuto por conta', async () => {
    const { id, token } = await linkRecuperacao();
    const row = (
      await pool.query(
        'SELECT expira_em, solicitado_em, enviado_em FROM public.recuperacoes_senha WHERE usuario_id = $1',
        [id],
      )
    ).rows[0];
    expect(
      row.expira_em.getTime() - row.solicitado_em.getTime(),
    ).toBeGreaterThanOrEqual(30 * 60_000);
    expect(row.expira_em.getTime() - row.solicitado_em.getTime()).toBeLessThan(
      30 * 60_000 + 5_000,
    );
    const request = () =>
      app.inject({
        method: 'POST',
        url: '/auth/recuperacao',
        headers: { origin },
        payload: { email: 'op@empresa.test' },
      });
    expect((await request()).statusCode).toBe(202);
    expect(
      await app.get(RecuperacaoRepository).reservar(hash('outro-token')),
    ).toBeNull();
    await pool.query(
      "UPDATE public.recuperacoes_senha SET solicitado_em = clock_timestamp() - interval '2 minutes', enviado_em = clock_timestamp() - interval '2 minutes' WHERE usuario_id = $1",
      [id],
    );
    expect((await request()).statusCode).toBe(202);
    expect((await redefinicao(token)).statusCode).toBe(400);
    const novo = await app
      .get(RecuperacaoRepository)
      .reservar(hash(randomBytes(32).toString('base64url')));
    expect(novo?.usuarioId).toBe(id);
  });

  it.each(['conta', 'empresa', 'filial', 'pendente'] as const)(
    'não inicia recuperação de conta indisponível por %s',
    async (tipo) => {
      const id: string = (await criar()).json().id;
      if (tipo !== 'pendente') await ativar(id);
      if (tipo === 'conta')
        await database.usuario.update({
          where: { id },
          data: { estado: 'BLOQUEADA' },
        });
      if (tipo === 'empresa')
        await database.empresa.update({
          where: { id: empresaId },
          data: { status: 'BLOQUEADA' },
        });
      if (tipo === 'filial')
        await database.filial.update({
          where: { id: filialId },
          data: { ativa: false },
        });
      const response = await app.inject({
        method: 'POST',
        url: '/auth/recuperacao',
        headers: { origin },
        payload: { email: 'op@empresa.test' },
      });
      expect(response.statusCode).toBe(202);
      expect(response.json()).toEqual({ estado: 'RECEBIDO' });
      expect(
        (
          await pool.query(
            'SELECT count(*)::int AS total FROM public.recuperacoes_senha WHERE usuario_id = $1',
            [id],
          )
        ).rows[0].total,
      ).toBe(0);
    },
  );

  it('reverte senha, consumo e revogação quando a auditoria falha', async () => {
    const { id, token } = await linkRecuperacao();
    const sessao = await login('op@empresa.test');
    await pool.query(`CREATE FUNCTION public.falhar_auditoria_reset_teste() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'REDEFINIR_SENHA' THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER falhar_auditoria_reset_teste BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.falhar_auditoria_reset_teste()`);
    try {
      expect((await redefinicao(token)).statusCode).toBe(503);
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/auth/session',
            headers: sessao,
          })
        ).statusCode,
      ).toBe(200);
      expect(
        await verificarSenha(
          senha,
          (
            await database.usuarioCredencial.findUniqueOrThrow({
              where: { usuarioId: id },
            })
          ).senhaHash,
        ),
      ).toBe(true);
      expect(
        (
          await pool.query(
            'SELECT consumido_em FROM public.recuperacoes_senha WHERE usuario_id = $1',
            [id],
          )
        ).rows[0].consumido_em,
      ).toBeNull();
    } finally {
      await pool.query(
        'DROP TRIGGER falhar_auditoria_reset_teste ON public.eventos_auditoria; DROP FUNCTION public.falhar_auditoria_reset_teste()',
      );
    }
    expect((await redefinicao(token)).statusCode).toBe(200);
    for (const segredo of [token, 'NovaSenha123', 'op@empresa.test'])
      expect(httpLogs.join('')).not.toContain(segredo);
  });

  it('recebe recuperação sem revelar se a conta existe ou está pendente', async () => {
    await criar();
    for (const email of [
      'op@empresa.test',
      'ausente@empresa.test',
      'admin@empresa.test',
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/recuperacao',
        headers: { origin },
        payload: { email },
      });
      expect(response.statusCode).toBe(202);
      expect(response.json()).toEqual({ estado: 'RECEBIDO' });
      expect(response.cookies).toEqual([]);
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });

  it('redefine com link único, revoga sessão e exige a nova senha no próximo login', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    const sessao = await login('op@empresa.test');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/recuperacao',
          headers: { origin },
          payload: { email: 'op@empresa.test' },
        })
      ).statusCode,
    ).toBe(202);
    const token = randomBytes(32).toString('base64url');
    const repository = app.get(RecuperacaoRepository);
    const entrega = await repository.reservar(hash(token));
    expect(entrega?.usuarioId).toBe(id);
    if (!entrega) throw new Error('Entrega obrigatória.');
    expect(await repository.concluir(entrega, true)).toBe(true);
    const senhaNova = 'SenhaNova123';
    const redefinir = () =>
      app.inject({
        method: 'POST',
        url: '/auth/redefinicao',
        headers: { origin },
        payload: { token, senha: senhaNova },
      });
    const response = await redefinir();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ estado: 'REDEFINIDA' });
    expect(response.cookies).toEqual([]);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/auth/session',
          headers: sessao,
        })
      ).statusCode,
    ).toBe(401);
    expect((await redefinir()).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/login',
          headers: { origin },
          payload: { email: 'op@empresa.test', senha },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/login',
          headers: { origin },
          payload: { email: 'op@empresa.test', senha: senhaNova },
        })
      ).json(),
    ).toMatchObject({ usuarioId: id, empresaId, filialId });
    const eventos = await database.eventoAuditoria.findMany({
      where: { entidadeId: id },
    });
    expect(
      eventos.some(
        (e) => e.acao === 'REDEFINIR_SENHA' && e.escopo === 'OPERACIONAL',
      ),
    ).toBe(true);
    for (const segredo of [token, hash(token), senhaNova])
      expect(JSON.stringify(eventos)).not.toContain(segredo);
  });

  it('cadastra uma identidade pendente com histórico e auditoria, sem solicitar convite implicitamente', async () => {
    const response = await criar();
    expect(response.statusCode).toBe(201);
    const id: string = response.json().id;
    expect(response.json()).toMatchObject({
      nome: 'Operacional',
      empresaId,
      filialId,
      estado: 'PENDENTE_ATIVACAO',
      habilitada: false,
    });
    expect(
      await database.usuarioFilialHistorico.findMany({
        where: { usuarioId: id },
      }),
    ).toEqual([expect.objectContaining({ filialId, encerradoEm: null })]);
    expect(await database.conviteAdministrador.count()).toBe(0);
    expect(
      await database.eventoAuditoria.findFirst({ where: { entidadeId: id } }),
    ).toMatchObject({
      acao: 'CRIAR_OPERACIONAL',
      atorUsuarioId: adminId,
      empresaId,
      filialId,
      escopo: 'OPERACIONAL',
    });
    expect(
      (await app.inject({ method: 'GET', url: `${base()}/${id}`, headers }))
        .statusCode,
    ).toBe(200);
    const lista = await app.inject({
      method: 'GET',
      url: `${base()}?limite=1`,
      headers,
    });
    expect(lista.json()).toMatchObject({ total: 1, pagina: 1, limite: 1 });
    expect(JSON.stringify(lista.json())).not.toMatch(/senha|token|credencial/);
  });
  it('filtra nome/e-mail e situação antes de paginar sem ampliar escopo tenant/filial', async () => {
    const outra = await criarEmpresa();
    const inativa = await filial(empresaId, false);
    const dados = [
      {
        nome: 'Ana Centro',
        email: 'ana.centro@empresa.test',
        empresaId,
        filialId,
      },
      {
        nome: 'Ana Shopping',
        email: 'ana.shopping@empresa.test',
        empresaId,
        filialId: destinoId,
      },
      {
        nome: 'Ana Inativa',
        email: 'ana.inativa@empresa.test',
        empresaId,
        filialId: inativa.id,
      },
      {
        nome: 'Ana Outro Tenant',
        email: 'ana.outro@empresa.test',
        empresaId: outra.id,
        filialId: outra.filiais[0].id,
      },
    ];
    for (const data of dados)
      await database.usuario.create({
        data: {
          ...data,
          perfil: 'OPERACIONAL',
          estado: 'BLOQUEADA',
          habilitada: false,
        },
      });
    await criar('nao-corresponde@empresa.test');
    const local = await app.inject({
      method: 'GET',
      url: `${base()}?busca=ANA&estado=BLOQUEADA`,
      headers,
    });
    expect(local.statusCode).toBe(200);
    expect(local.json()).toMatchObject({
      total: 1,
      itens: [expect.objectContaining({ nome: 'Ana Centro' })],
    });
    const consolidado = await app.inject({
      method: 'GET',
      url: `/empresas/${empresaId}/usuarios?busca=ana&estado=BLOQUEADA&pagina=2&limite=1`,
      headers,
    });
    expect(consolidado.statusCode).toBe(200);
    expect(consolidado.json()).toMatchObject({
      total: 2,
      pagina: 2,
      limite: 1,
      itens: [
        expect.objectContaining({ nome: 'Ana Shopping', filialId: destinoId }),
      ],
    });
    const email = await app.inject({
      method: 'GET',
      url: `${base()}?busca=ANA.CENTRO%40EMPRESA.TEST`,
      headers,
    });
    expect(email.json().total).toBe(1);
    const literal = await app.inject({
      method: 'GET',
      url: `${base()}?busca=%25`,
      headers,
    });
    expect(literal.json().total).toBe(0);
    for (const query of [
      'estado=INVALIDO',
      'estado=ATIVA&estado=BLOQUEADA',
      'busca=a&busca=b',
      'perfil=ADMINISTRADOR',
    ]) {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `${base()}?${query}`,
            headers,
          })
        ).statusCode,
      ).toBe(400);
    }
  });
  it('rejeita e-mail global duplicado inclusive entre perfis e tenants, sob concorrência', async () => {
    expect((await criar('admin@empresa.test')).statusCode).toBe(409);
    const responses = await Promise.all([criar(), criar()]);
    expect(responses.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(
      await database.usuario.count({ where: { perfil: 'OPERACIONAL' } }),
    ).toBe(1);
    const outra = await criarEmpresa();
    await database.usuario.create({
      data: {
        nome: 'Outro admin',
        email: 'outro@empresa.test',
        perfil: 'ADMINISTRADOR',
        empresaId: outra.id,
      },
    });
    expect((await criar('outro@empresa.test')).statusCode).toBe(409);
  });
  it('rejeita campos não autorizados, IDs, paginação e bloqueio sem justificativa; não cria administrador', async () => {
    for (const extra of [
      { perfil: 'ADMINISTRADOR' },
      { habilitada: true },
      { estado: 'ATIVA' },
      { empresaId },
      { filialId },
      { senha },
    ]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: base(),
            headers,
            payload: { nome: 'Teste', email: 'teste@empresa.test', ...extra },
          })
        ).statusCode,
      ).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${base()}?limite=101`,
          headers,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ method: 'GET', url: `${base()}/invalido`, headers }))
        .statusCode,
    ).toBe(400);
    const id: string = (await criar()).json().id;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${base()}/${id}/bloquear`,
          headers,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${base()}/${adminId}`,
          headers,
          payload: { nome: 'Intruso', email: 'intruso@test.test' },
        })
      ).statusCode,
    ).toBe(404);
  });
  it('edita nome e e-mail sem trocar vínculo, e invalida convite enviado ao endereço anterior', async () => {
    const id: string = (await criar()).json().id;
    const { token, entrega } = await reservar(id);
    const response = await app.inject({
      method: 'PATCH',
      url: `${base()}/${id}`,
      headers,
      payload: { nome: 'Novo nome', email: 'novo@empresa.test' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      nome: 'Novo nome',
      email: 'novo@empresa.test',
      filialId,
    });
    expect(await convites.validarConvite(hash(token))).toBe(false);
    expect(await convites.concluirEntrega(entrega, true)).toBe(false);
    expect(
      await database.eventoAuditoria.findFirst({
        where: { entidadeId: id, acao: 'EDITAR_OPERACIONAL' },
      }),
    ).toMatchObject({
      antes: { estado: 'PENDENTE_ATIVACAO', habilitada: false },
      depois: { estado: 'PENDENTE_ATIVACAO', habilitada: false, nomeAlterado: true, emailAlterado: true },
    });
  });
  it('ativa com senha pelo contrato público existente e impede reutilização do token', async () => {
    const id: string = (await criar()).json().id;
    const token = await ativar(id);
    expect(await database.usuario.findUnique({ where: { id } })).toMatchObject({
      estado: 'ATIVA',
      habilitada: true,
    });
    expect(await convites.validarConvite(hash(token))).toBe(false);
    expect(await convites.ativar(hash(token), senhaHash)).toBe(false);
    const opHeaders = await login('op@empresa.test');
    expect(
      (await app.inject({ method: 'GET', url: base(), headers: opHeaders }))
        .statusCode,
    ).toBe(403);
    const otherBranch = base().replace(filialId, destinoId);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: otherBranch,
          headers: opHeaders,
        })
      ).statusCode,
    ).toBe(403);
    expect((await transferir(id, destinoId, opHeaders)).statusCode).toBe(403);
    const events = await database.eventoAuditoria.findMany({
      where: { entidadeId: id },
    });
    expect(
      events.some(
        (e) =>
          e.acao === 'ATIVAR_OPERACIONAL' &&
          e.escopo === 'OPERACIONAL' &&
          e.filialId === filialId,
      ),
    ).toBe(true);
    expect(JSON.stringify(events)).not.toContain(token);
    expect(JSON.stringify(events)).not.toContain(hash(token));
    expect(JSON.stringify(events)).not.toContain(senhaHash);
  });
  it('envia convite operacional por SMTP TCP local, retoma falha e ativa pelo link recebido', async () => {
    const id: string = (await criar()).json().id;
    await solicitar(id);
    let recebido = '';
    let aceitar = false;
    let recusarDestino = "";
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.write('220 local.test ESMTP\r\n');
      let buffer = '',
        data = false;
      socket.on('data', (chunk) => {
        buffer += chunk.toString();
        while (buffer.includes('\r\n')) {
          const end = buffer.indexOf('\r\n');
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (data) {
            if (line === '.') {
              data = false;
              socket.write(
                aceitar ? '250 queued\r\n' : '451 temporary failure\r\n',
              );
            } else recebido += line + '\r\n';
          } else if (line.startsWith('EHLO'))
            socket.write('250-local.test\r\n250 8BITMIME\r\n');
          else if (recusarDestino && line.startsWith('RCPT TO:') && line.includes(recusarDestino)) socket.write('451 temporary failure\r\n');
          else if (line === 'DATA') {
            data = true;
            socket.write('354 send data\r\n');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    try {
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Porta obrigatória.');
      const delivery = new EntregarConvitesService(
        convites,
        new SmtpConviteEmailGateway(
          new SmtpConfig({
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: String(address.port),
            SMTP_FROM: 'convites@korus.local',
            CONVITE_ACTIVATION_URL: 'http://localhost:3000/ativar',
          }),
          new SmtpTransport(),
        ),
        'http://localhost:3000/ativar',
      );
      expect(await delivery.executar()).toBe('PENDENTE');
      expect(
        await database.conviteAdministrador.findUnique({
          where: { usuarioId: id },
        }),
      ).toMatchObject({ estado: 'SOLICITADO', enviadoEm: null });
      await database.conviteAdministrador.update({
        where: { usuarioId: id },
        data: { proximaTentativaEm: new Date(0) },
      });
      aceitar = true;
      recebido = '';
      expect(await delivery.executar()).toBe('ENVIADO');
      const mensagem = recebido.replace(/=\r\n/g, '').replace(/=3D/g, '=');
      expect(mensagem).toContain('To: op@empresa.test');
      const token = mensagem.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
      expect(token).toBeTruthy();
      const response = await app.inject({
        method: 'POST',
        url: '/auth/ativacao',
        headers: { origin },
        payload: { token, senha },
      });
      expect(response.statusCode).toBe(200);
      expect(
        await database.conviteAdministrador.findUnique({
          where: { usuarioId: id },
        }),
      ).toMatchObject({ estado: 'CONSUMIDO' });
      // Recovery uses the persisted/fallback SMTP configuration service and the
      // same real TCP transport. A negative SMTP result must keep a retryable intent.
      vi.stubEnv('SMTP_HOST', '127.0.0.1');
      vi.stubEnv('SMTP_PORT', String(address.port));
      vi.stubEnv('SMTP_FROM', 'convites@korus.local');
      vi.stubEnv('SMTP_SECURE', 'false');
      vi.stubEnv('SMTP_USER', '');
      vi.stubEnv('SMTP_PASSWORD', '');
      vi.stubEnv('CONVITE_ACTIVATION_URL', 'http://localhost:3000/ativar');
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/recuperacao',
            headers: { origin },
            payload: { email: 'op@empresa.test' },
          })
        ).statusCode,
      ).toBe(202);
      const recuperacoes = new ProcessarRecuperacoesService(
        app.get(RecuperacaoRepository),
        app.get(SmtpConfigurationService),
        new SmtpTransport(),
      );
      aceitar = false;
      expect(await recuperacoes.executar()).toBe('PENDENTE');
      expect(
        (
          await pool.query(
            'SELECT estado, enviado_em FROM public.recuperacoes_senha WHERE usuario_id = $1',
            [id],
          )
        ).rows[0],
      ).toEqual({ estado: 'SOLICITADO', enviado_em: null });
      await pool.query(
        'UPDATE public.recuperacoes_senha SET proxima_tentativa_em = $1 WHERE usuario_id = $2',
        [new Date(0), id],
      );
      aceitar = true;
      recebido = '';
      expect(await recuperacoes.executar()).toBe('ENVIADO');
      const resetMessage = recebido.replace(/=\r\n/g, '').replace(/=3D/g, '=');
      expect(resetMessage).toContain('/nova-senha#token=');
      const resetToken = resetMessage.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
      expect(resetToken).toBeTruthy();
      expect((await redefinicao(resetToken!)).statusCode).toBe(200);

      const novoEmail = 'admin.novo@empresa.test';
      const solicitarTroca = await app.inject({method:'POST',url:'/auth/minha-conta/trocas-email',headers,payload:{senhaAtual:senha,novoEmail}});
      expect(solicitarTroca.statusCode).toBe(202);
      const entregador = new EntregarConfirmacoesService(app.get(ContaRepository),app.get(SmtpConfigurationService),new SmtpTransport());
      aceitar=true;recusarDestino=novoEmail;
      await expect(entregador.executar()).rejects.toThrow();
      expect(await database.trocaEmail.findUnique({where:{usuarioId:adminId}})).toMatchObject({enviada:false});
      expect((await database.usuario.findUniqueOrThrow({where:{id:adminId}})).email).toBe('admin@empresa.test');
      await database.trocaEmail.update({where:{usuarioId:adminId},data:{proximaEntrega:new Date(0)}});
      recusarDestino='';recebido='';
      await entregador.executar();
      const recibos = recebido.replace(/=\r\n/g,'').replace(/=3D/g,'=');
      expect(recibos).toContain('To: admin@empresa.test');
      expect(recibos).toContain('To: '+novoEmail);
      const codigos = [...recibos.matchAll(/e-mail (?:atual|novo): ([A-Za-z0-9_-]{32})/g)].map(m=>m[1]);
      expect(codigos).toHaveLength(2);
      const confirmou=await app.inject({method:'POST',url:'/auth/minha-conta/trocas-email/confirmar',headers,payload:{confirmacaoAtual:codigos[0],confirmacaoNova:codigos[1]}});
      expect(confirmou.statusCode).toBe(204);
      expect((await database.usuario.findUniqueOrThrow({where:{id:adminId}})).email).toBe(novoEmail);
      expect(httpLogs.join('')).not.toContain(codigos[0]);
    } finally {
      vi.unstubAllEnvs();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it('transfere preservando histórico e revoga sessão; login posterior usa somente o novo vínculo', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    const opHeaders = await login('op@empresa.test');
    const response = await transferir(id);
    expect(response.statusCode).toBe(200);
    expect(response.json().filialId).toBe(destinoId);
    const historico = await database.usuarioFilialHistorico.findMany({
      where: { usuarioId: id },
      orderBy: { iniciadoEm: 'asc' },
    });
    expect(historico).toHaveLength(2);
    expect(historico[0]).toMatchObject({
      filialId,
      encerradoEm: expect.any(Date),
    });
    expect(historico[1]).toMatchObject({
      filialId: destinoId,
      encerradoEm: null,
    });
    expect(
      await database.sessao.count({
        where: { usuarioId: id, revokedAt: null },
      }),
    ).toBe(0);
    expect(
      (await app.inject({ method: 'GET', url: base(), headers: opHeaders }))
        .statusCode,
    ).toBe(401);
    await login('op@empresa.test');
    expect(
      (await app.inject({ method: 'GET', url: `${base()}/${id}`, headers }))
        .statusCode,
    ).toBe(404);
  });
  it('serializa transferências concorrentes sem perder o histórico ou criar dois vínculos abertos', async () => {
    const id: string = (await criar()).json().id;
    const terceiro = await filial(empresaId);
    const responses = await Promise.all([
      transferir(id),
      transferir(id, terceiro.id),
    ]);
    expect(responses.some((r) => r.statusCode === 200)).toBe(true);
    expect(responses.every((r) => [200, 409].includes(r.statusCode))).toBe(
      true,
    );
    if (responses[0].statusCode === 409)
      expect((await transferir(id)).statusCode).toBe(200);
    if (responses[1].statusCode === 409)
      expect((await transferir(id, terceiro.id)).statusCode).toBe(200);
    expect(
      await database.usuarioFilialHistorico.count({
        where: { usuarioId: id, encerradoEm: null },
      }),
    ).toBe(1);
    expect(
      await database.usuarioFilialHistorico.count({ where: { usuarioId: id } }),
    ).toBe(3);
  });
  async function esperarLock(pid: number) {
    for (let i = 0; i < 100; i++) {
      const { rows } = await pool.query<{ esperando: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted) AS esperando',
        [pid],
      );
      if (rows[0]?.esperando) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Operação não aguardou o lock esperado.');
  }
  it('retorna conflito recuperável sem esperar usuário ou empresa bloqueados por outro comando', async () => {
    const id: string = (await criar()).json().id;
    const blocker = await pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        'SELECT id FROM public.usuarios WHERE id = $1 FOR UPDATE',
        [id],
      );
      expect((await transferir(id)).statusCode).toBe(409);
      await blocker.query('ROLLBACK');
      await blocker.query('BEGIN');
      await blocker.query(
        'SELECT id FROM public.empresas WHERE id = $1 FOR UPDATE',
        [empresaId],
      );
      expect((await transferir(id)).statusCode).toBe(409);
      await blocker.query('COMMIT');
      expect((await transferir(id)).statusCode).toBe(200);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
  });
  it('não gera deadlock quando inativação bloqueia alvo em filial diferente do contexto selecionado', async () => {
    const id: string = (await criar()).json().id;
    const origemId = filialId;
    filialId = destinoId;
    const terceiro = await filial(empresaId);
    const inativador = await pool.connect();
    try {
      await inativador.query('BEGIN');
      await inativador.query(
        'UPDATE public.filiais SET ativa = false WHERE id = $1',
        [origemId],
      );
      expect((await transferir(id, terceiro.id)).statusCode).toBe(409);
      await inativador.query('COMMIT');
      expect((await transferir(id, terceiro.id)).statusCode).toBe(200);
    } finally {
      await inativador.query('ROLLBACK');
      inativador.release();
    }
  });
  it('inativação iniciada antes da transferência confirma sem deadlock no trigger diferido da empresa', async () => {
    const id: string = (await criar()).json().id;
    const inativador = await pool.connect();
    const writer = await runtime.connect();
    let resultado: Promise<unknown> | undefined;
    try {
      await inativador.query('BEGIN');
      await inativador.query(
        'UPDATE public.filiais SET ativa = false WHERE id = $1',
        [filialId],
      );
      await writer.query('BEGIN');
      await writer.query(
        "SELECT set_config('app.current_empresa_id',$1,true), set_config('app.current_usuario_id',$2,true), set_config('app.current_perfil','ADMINISTRADOR',true), set_config('app.current_filial_id',$3,true), set_config('app.current_access','READ_WRITE',true)",
        [empresaId, adminId, filialId],
      );
      const pid: number = (await writer.query('SELECT pg_backend_pid() AS pid'))
        .rows[0].pid;
      resultado = writer.query(
        'SELECT public.korus_operacional_transferir($1::uuid,$2::uuid)',
        [id, destinoId],
      );
      // Attach assertion before releasing the lock so a rejection is always handled.
      const rejeitada = expect(resultado).rejects.toMatchObject({
        code: 'K0403',
      });
      await esperarLock(pid);
      await inativador.query('COMMIT');
      await rejeitada;
      expect(
        await database.usuario.findUnique({ where: { id } }),
      ).toMatchObject({ filialId });
    } finally {
      await inativador.query('ROLLBACK');
      await Promise.allSettled([resultado]);
      await writer.query('ROLLBACK');
      inativador.release();
      writer.release();
    }
  });
  it('rejeita destino inativo/externo, alvo externo e acessos de outro tenant', async () => {
    const id: string = (await criar()).json().id;
    const inativa = await filial(empresaId, false);
    expect((await transferir(id, inativa.id)).statusCode).toBe(409);
    const outra = await criarEmpresa();
    const outraFilial = await filial(outra.id);
    expect((await transferir(id, outraFilial.id)).statusCode).toBe(409);
    const externo = await database.usuario.create({
      data: {
        nome: 'Externo',
        email: 'externo@empresa.test',
        perfil: 'OPERACIONAL',
        empresaId: outra.id,
        filialId: outraFilial.id,
      },
    });
    expect((await transferir(externo.id)).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/empresas/${outra.id}/filiais/${outraFilial.id}/usuarios`,
          headers,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/empresas/${empresaId}/filiais/${inativa.id}/usuarios`,
          headers,
          payload: { nome: 'Teste', email: 'teste@empresa.test' },
        })
      ).statusCode,
    ).toBe(403);
  });
  it('inativação revoga acesso e permite resgate para filial ativa sem reativar a origem', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    await login('op@empresa.test');
    await database.filial.update({
      where: { id: filialId },
      data: { ativa: false },
    });
    expect(
      await database.sessao.count({
        where: { usuarioId: id, revokedAt: null },
      }),
    ).toBe(0);
    const denied = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: 'op@empresa.test', senha },
    });
    expect(denied.statusCode).toBe(401);
    filialId = destinoId; // Active management context, independent of target's inactive origin.
    const novoDestino = await filial(empresaId);
    expect((await transferir(id, novoDestino.id)).statusCode).toBe(200);
    await login('op@empresa.test');
  });
  it('recusa ativação em filial inativa e retoma somente após reativação', async () => {
    const id: string = (await criar()).json().id;
    const { token } = await reservar(id);
    await database.filial.update({
      where: { id: filialId },
      data: { ativa: false },
    });
    expect(await convites.validarConvite(hash(token))).toBe(false);
    expect(await convites.ativar(hash(token), senhaHash)).toBe(false);
    await database.filial.update({
      where: { id: filialId },
      data: { ativa: true },
    });
    expect(await convites.validarConvite(hash(token))).toBe(true);
  });
  it('RLS sem filtros limita usuários e histórico à filial e tenant e comandos rejeitam operacional', async () => {
    const id: string = (await criar()).json().id;
    const client = await runtime.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.current_empresa_id',$1,true), set_config('app.current_usuario_id',$2,true), set_config('app.current_perfil','ADMINISTRADOR',true), set_config('app.current_filial_id',$3,true), set_config('app.current_access','READ_WRITE',true)",
        [empresaId, adminId, destinoId],
      );
      expect(
        (await client.query('SELECT id FROM public.usuarios')).rows,
      ).toEqual([]);
      expect(
        (await client.query('SELECT id FROM public.usuario_filial_historico'))
          .rows,
      ).toEqual([]);
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      await expect(
        client.query(
          'SELECT public.korus_operacional_transferir($1::uuid,$2::uuid)',
          [id, destinoId],
        ),
      ).rejects.toMatchObject({ code: 'K0403' });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
  it('consulta histórico real paginado apenas da filial consultada e impede leitura de outros alvos e perfis', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    for (const [acao, justificativa] of [
      ['bloquear', 'Motivo do bloqueio'],
      ['desbloquear', 'Motivo do desbloqueio'],
    ]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${base()}/${id}/${acao}`,
            headers,
            payload: { justificativa },
          })
        ).statusCode,
      ).toBe(200);
    }
    const historyUrl = `${base()}/${id}/historico-bloqueios`;
    const response = await app.inject({
      method: 'GET',
      url: `${historyUrl}?limite=1`,
      headers,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      usuarioId: id,
      empresaId,
      filialId,
      pagina: 1,
      limite: 1,
      total: 2,
      itens: [
        {
          acao: 'DESBLOQUEAR_CONTA',
          motivo: 'Motivo do desbloqueio',
          responsavel: 'Admin',
          ocorridoEm: expect.any(String),
        },
      ],
    });
    const page2 = await app.inject({
      method: 'GET',
      url: `${historyUrl}?limite=1&pagina=2`,
      headers,
    });
    expect(page2.json().itens).toEqual([
      expect.objectContaining({
        acao: 'BLOQUEAR_CONTA',
        motivo: 'Motivo do bloqueio',
      }),
    ]);
    expect(JSON.stringify(response.json())).not.toMatch(
      /token|senha|credencial|admin@/,
    );
    const opHeaders = await login('op@empresa.test');
    expect(
      (await app.inject({ method: 'GET', url: historyUrl, headers: opHeaders }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${historyUrl}?limite=101`,
          headers,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${base()}/${adminId}/historico-bloqueios`,
          headers,
        })
      ).statusCode,
    ).toBe(404);
    const outra = await criarEmpresa();
    const externo = await database.usuario.create({
      data: {
        nome: 'Externo',
        email: 'historico.externo@empresa.test',
        perfil: 'OPERACIONAL',
        empresaId: outra.id,
        filialId: outra.filiais[0].id,
      },
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${base()}/${externo.id}/historico-bloqueios`,
          headers,
        })
      ).statusCode,
    ).toBe(404);
    await transferir(id);
    expect(
      (await app.inject({ method: 'GET', url: historyUrl, headers }))
        .statusCode,
    ).toBe(404);
    const newHistory = `/empresas/${empresaId}/filiais/${destinoId}/usuarios/${id}/historico-bloqueios`;
    const empty = await app.inject({ method: 'GET', url: newHistory, headers });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ total: 0, itens: [] });
  });
  it('admin bloqueia e desbloqueia operacional da filial com auditoria e sem restaurar sessões', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    const opHeaders = await login('op@empresa.test');
    const outroAdmin = await database.usuario.findUniqueOrThrow({
      where: { id: adminId },
    });
    const change = (acao: string, auth = headers) =>
      app.inject({
        method: 'POST',
        url: `${base()}/${id}/${acao}`,
        headers: auth,
        payload: { justificativa: 'Alteração de acesso autorizada' },
      });
    expect((await change('bloquear', opHeaders)).statusCode).toBe(403);
    expect((await change('bloquear')).json()).toMatchObject({
      id,
      estado: 'BLOQUEADA',
      habilitada: true,
    });
    expect(
      await database.sessao.count({
        where: { usuarioId: id, revokedAt: null },
      }),
    ).toBe(0);
    expect(
      await database.usuario.findUnique({ where: { id: adminId } }),
    ).toMatchObject({ estado: outroAdmin.estado });
    expect((await change('bloquear')).statusCode).toBe(409);
    expect((await change('desbloquear')).json()).toMatchObject({
      id,
      estado: 'ATIVA',
      habilitada: true,
    });
    expect(
      await database.sessao.count({
        where: { usuarioId: id, revokedAt: null },
      }),
    ).toBe(0);
    const audit = await database.eventoAuditoria.findMany({
      where: { entidadeId: id, acao: 'BLOQUEAR_CONTA' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      atorUsuarioId: adminId,
      empresaId,
      filialId,
      escopo: 'OPERACIONAL',
      antes: { estado: 'ATIVA', habilitada: true },
      depois: {
        estado: 'BLOQUEADA',
        habilitada: true,
        justificativa: 'Alteração de acesso autorizada',
      },
    });
    const superAdmin = await database.usuario.create({
      data: {
        nome: 'Super',
        email: 'super@empresa.test',
        perfil: 'SUPER_ADMIN',
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash } },
      },
    });
    const globalHeaders = await login(superAdmin.email);
    for (const acao of ['bloquear', 'desbloquear']) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/super-admin/usuarios/${id}/${acao}`,
            headers: globalHeaders,
            payload: { justificativa: 'Tentativa não autorizada' },
          })
        ).statusCode,
      ).toBe(403);
    }
  });
  it('bloqueio não alcança outra filial, empresa, administrador ou conta pendente', async () => {
    const id: string = (await criar()).json().id;
    const payload = { justificativa: 'Alteração de acesso autorizada' };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${base()}/${id}/bloquear`,
          headers,
          payload,
        })
      ).statusCode,
    ).toBe(409);
    await ativar(id);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/empresas/${empresaId}/filiais/${destinoId}/usuarios/${id}/bloquear`,
          headers,
          payload,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${base()}/${adminId}/bloquear`,
          headers,
          payload,
        })
      ).statusCode,
    ).toBe(404);
    const outra = await criarEmpresa();
    const externo = await database.usuario.create({
      data: {
        nome: 'Externo',
        email: 'externo@empresa.test',
        perfil: 'OPERACIONAL',
        empresaId: outra.id,
        filialId: outra.filiais[0].id,
        estado: 'ATIVA',
        habilitada: true,
      },
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${base()}/${externo.id}/bloquear`,
          headers,
          payload,
        })
      ).statusCode,
    ).toBe(404);
    expect(await database.usuario.findUnique({ where: { id } })).toMatchObject({
      estado: 'ATIVA',
    });
  });
  it('falha de auditoria reverte bloqueio e revogação na mesma transação', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    await login('op@empresa.test');
    await pool.query(
      "CREATE FUNCTION public.rejeitar_bloqueio_op_teste() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'BLOQUEAR_CONTA' THEN RAISE EXCEPTION 'Falha de teste'; END IF; RETURN NEW; END $$; CREATE TRIGGER rejeitar_bloqueio_op_teste BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.rejeitar_bloqueio_op_teste()",
    );
    try {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${base()}/${id}/bloquear`,
            headers,
            payload: { justificativa: 'Teste de atomicidade' },
          })
        ).statusCode,
      ).toBe(500);
      expect(
        await database.usuario.findUnique({ where: { id } }),
      ).toMatchObject({ estado: 'ATIVA' });
      expect(
        await database.sessao.count({
          where: { usuarioId: id, revokedAt: null },
        }),
      ).toBe(1);
    } finally {
      await pool.query(
        'DROP TRIGGER rejeitar_bloqueio_op_teste ON public.eventos_auditoria; DROP FUNCTION public.rejeitar_bloqueio_op_teste()',
      );
    }
  });
  it('falha de auditoria reverte transferência, revogação e histórico na mesma transação', async () => {
    const id: string = (await criar()).json().id;
    await ativar(id);
    await login('op@empresa.test');
    await pool.query(
      "CREATE FUNCTION public.rejeitar_auditoria_op_teste() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.acao = 'TRANSFERIR_OPERACIONAL' THEN RAISE EXCEPTION 'Falha de teste'; END IF; RETURN NEW; END $$; CREATE TRIGGER rejeitar_auditoria_op_teste BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.rejeitar_auditoria_op_teste()",
    );
    try {
      expect((await transferir(id)).statusCode).toBe(500);
      expect(
        await database.usuario.findUnique({ where: { id } }),
      ).toMatchObject({ filialId });
      expect(
        await database.usuarioFilialHistorico.count({
          where: { usuarioId: id },
        }),
      ).toBe(1);
      expect(
        await database.sessao.count({
          where: { usuarioId: id, revokedAt: null },
        }),
      ).toBe(1);
    } finally {
      await pool.query(
        'DROP TRIGGER rejeitar_auditoria_op_teste ON public.eventos_auditoria; DROP FUNCTION public.rejeitar_auditoria_op_teste()',
      );
    }
  });
});
