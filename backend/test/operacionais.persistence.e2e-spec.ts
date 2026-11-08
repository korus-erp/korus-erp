import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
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
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { AdministradoresRepository } from '../src/administradores/administradores.repository.js';
import { ProcessarConvitesService } from '../src/administradores/processar-convites.service.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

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
      .overrideProvider(ProcessarConvitesService)
      .useValue({ despertar() {} })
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
    convites = app.get(AdministradoresRepository);
  });
  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.importacoes_produtos, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas`;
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
      antes: expect.objectContaining({ email: 'op@empresa.test' }),
      depois: expect.objectContaining({ email: 'novo@empresa.test' }),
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
    } finally {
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
