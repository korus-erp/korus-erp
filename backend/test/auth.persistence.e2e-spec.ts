import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { Writable } from 'node:stream';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  PrismaClient,
  type Prisma,
  type UsuarioEstado,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  PrismaInternalTenantTransactionExecutor,
  PrismaGlobalTransactionExecutor,
  prismaTransactionOperation,
} from '../src/database/prisma-transaction-executors.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { AuthService, hashToken } from '../src/auth/auth.service.js';
import { EntregarConfirmacoesService } from '../src/minha-conta/entregar-confirmacoes.service.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';

const origin = 'http://localhost:3001';
const senha = 'senha-de-teste-apenas';

describe('autenticação HTTP e sessões em PostgreSQL real', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let runtime: Pool;
  let database: PrismaClient;
  let senhaHash: string;
  const logs: string[] = [];
  const prismaQueries: Array<{ query: string; params: string }> = [];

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
    // Real runtime Prisma client with query events enabled: inspect the actual
    // SQL parameters, without adding logging knobs to production code.
    const loggedRuntime = new PrismaClient({
      adapter: new PrismaPg(runtime),
      log: [{ emit: 'event', level: 'query' }],
    });
    loggedRuntime.$on('query', ({ query, params }) =>
      prismaQueries.push({ query, params }),
    );
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EntregarConfirmacoesService).useValue({})
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(PrismaService)
      .useValue({
        onModuleInit: () => loggedRuntime.$connect(),
        onModuleDestroy: () => loggedRuntime.$disconnect(),
        executeTransaction: <T>(
          operation: (tx: Prisma.TransactionClient) => Promise<T>,
        ) => loggedRuntime.$transaction(operation),
      })
      .overrideProvider(AuthConfig)
      .useValue(new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin }))
      .compile();
    // Enable the Fastify request logger and capture actual HTTP log output.
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        logs.push(chunk.toString());
        callback();
      },
    });
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ logger: { stream } }),
      { logger: false },
    );
    await configureAuthHttp(app, app.get(AuthConfig));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(async () => {
    await limparBancoDePersistencia(database);
    logs.length = 0;
    prismaQueries.length = 0;
  });

  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function criarUsuario(
    perfil: UsuarioPerfil = 'ADMINISTRADOR',
    estado: UsuarioEstado = 'ATIVA',
    habilitada = estado === 'ATIVA',
  ) {
    return database.$transaction(async (tx) => {
      let empresaId: string | null = null;
      let filialId: string | null = null;
      let outraFilialId: string | null = null;
      if (perfil !== 'SUPER_ADMIN') {
        const empresa = await tx.empresa.create({
          data: { ...cadastroPersistidoParaTeste() },
        });
        empresaId = empresa.id;
        const filial = await tx.filial.create({
          data: {
            empresaId,
            nome: 'Centro',
            cnpj: randomBytes(6).toString('hex').toUpperCase() + '00',
            endereco: 'Rua teste',
            contato: 'teste',
          },
        });
        const outra = await tx.filial.create({
          data: {
            empresaId,
            nome: 'Outra',
            cnpj: randomBytes(6).toString('hex').toUpperCase() + '00',
            endereco: 'Rua teste',
            contato: 'teste',
          },
        });
        filialId = filial.id;
        outraFilialId = outra.id;
      }
      const usuario = await tx.usuario.create({
        data: {
          email: `${randomBytes(8).toString('hex')}@korus.test`,
          nome: 'Teste',
          perfil,
          estado,
          habilitada,
          empresaId,
          filialId: perfil === 'OPERACIONAL' ? filialId : null,
          credencial: { create: { senhaHash } },
        },
      });
      return { ...usuario, filialTesteId: filialId, outraFilialId };
    });
  }

  function login(email: string, password = senha) {
    return app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email, senha: password },
    });
  }
  function token(response: { headers: Record<string, unknown> }) {
    const raw = response.headers['set-cookie'];
    const header = Array.isArray(raw) ? String(raw[0]) : String(raw);
    return header.match(/^korus_session=([^;]+)/)?.[1] ?? '';
  }
  function validar(value: string) {
    return app.inject({
      method: 'GET',
      url: '/auth/session',
      cookies: { korus_session: value },
    });
  }
  function sair(value: string) {
    return app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { origin },
      cookies: { korus_session: value },
    });
  }

  function conta(cookie: string, acao = '', body?: Record<string,string>) {
    return app.inject({method: body ? acao === '/nome' ? 'PATCH' : 'POST' : 'GET',
      url:'/auth/minha-conta'+acao,headers:{origin},cookies:{korus_session:cookie},payload:body});
  }
  it('preserva limites independentes de Minha Conta com dois clientes do BFF no mesmo ingresso', async () => {
    const primeiro = await criarUsuario();
    const segundo = await criarUsuario();
    const sessaoA = token(await login(primeiro.email));
    const sessaoB = token(await login(segundo.email));
    const trocar = (sessao: string, ip: string, senhaAtual: string) => app.inject({
      method: 'POST',
      url: '/auth/minha-conta/senha',
      headers: { origin, 'x-korus-bff': '1', 'x-korus-bff-secret': process.env.BFF_PROXY_SECRET!, 'x-korus-client-ip': ip },
      cookies: { korus_session: sessao },
      payload: { senhaAtual, novaSenha: 'NovaSenha123' },
    });
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      expect((await trocar(sessaoA, '192.0.2.11', 'senha-sintetica-incorreta')).statusCode).toBe(403);
    }
    expect((await trocar(sessaoA, '192.0.2.11', senha)).statusCode).toBe(429);
    expect((await trocar(sessaoB, '192.0.2.12', senha)).statusCode).toBe(204);
  }, 15000);

  it('entrega proteções HTTP em sessão e fluxos públicos, inclusive em erros', async () => {
    for (const url of ['/auth/session', '/auth/ativacao/validar', '/auth/recuperacao', '/publico/ordens-servico/proposta']) {
      const method = url === '/auth/ativacao/validar' || url === '/auth/recuperacao' ? 'POST' : 'GET';
      const resposta = await app.inject({ method, url });
      expect(resposta.headers).toMatchObject({
        'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff',
      });
    }
  });
  it.each(['SUPER_ADMIN','ADMINISTRADOR','OPERACIONAL'] as const)('Minha conta de %s mantém nome e revoga senha atomicamente',async perfil=>{
    const u=await criarUsuario(perfil);
    const raw=token(await login(u.email));
    expect((await conta(raw)).json()).toEqual({nome:u.nome,email:u.email,pendente:false});
    expect((await conta(raw,'/nome',{nome:'Ana',usuarioId:randomUUID()})).statusCode).toBe(400);
    for(let i=0;i<2;i++)expect((await conta(raw,'/nome',{nome:' Ana '})).statusCode).toBe(200);
    expect((await validar(raw)).json().nome).toBe('Ana');
    expect(await database.eventoAuditoria.count({where:{acao:'ALTERAR_PROPRIO_NOME',atorUsuarioId:u.id}})).toBe(1);
    expect(await database.eventoAuditoria.findFirstOrThrow({ where: { acao: 'ALTERAR_PROPRIO_NOME', atorUsuarioId: u.id } }))
      .toMatchObject({ antes: null, depois: { nomeAlterado: true } });
    expect((await conta(raw,'/senha',{senhaAtual:'incorreta',novaSenha:'NovaSenha123'})).statusCode).toBe(403);
    expect((await conta(raw,'/senha',{senhaAtual:senha,novaSenha:'NovaSenha123'})).statusCode).toBe(204);
    expect((await conta(raw)).statusCode).toBe(401);
    expect((await login(u.email,senha)).statusCode).toBe(401);
    expect((await login(u.email,'NovaSenha123')).statusCode).toBe(200);
  });
  async function pedido(raw:string,email:string) {
    expect((await conta(raw,'/trocas-email',{senhaAtual:senha,novoEmail:email})).statusCode).toBe(202);
    const a=randomUUID(), b=randomUUID();
    const {rows}=await runtime.query('SELECT public.korus_conta_reservar($1,$2) AS dados',[hashToken(a),hashToken(b)]);
    await runtime.query('SELECT public.korus_conta_entregue($1)',[rows[0].dados.id]);
    return {confirmacaoAtual:a,confirmacaoNova:b};
  }
  it('exige dupla confirmação, permite novo login e serializa consumo concorrente',async()=>{
    const u=await criarUsuario(), novo='novo@korus.test';
    const raw=token(await login(u.email)), provas=await pedido(raw,novo);
    expect((await conta(raw,'/trocas-email/confirmar',{...provas,confirmacaoNova:provas.confirmacaoAtual})).statusCode).toBe(400);
    const cookie=token(await login(u.email));
    const anterior=await database.usuarioCredencial.findUniqueOrThrow({where:{usuarioId:u.id}});
    const finais=await Promise.all([conta(cookie,'/trocas-email/confirmar',provas),conta(cookie,'/trocas-email/confirmar',provas)]);
    expect(finais.map(r=>r.statusCode).sort((a,b)=>a-b)).toEqual([204,401]);
    expect((await login(u.email)).statusCode).toBe(401);
    const novoCookie=token(await login(novo));
    expect((await conta(novoCookie,'/trocas-email/confirmar',provas)).statusCode).toBe(400);
    expect((await runtime.query('SELECT * FROM public.korus_auth_login($1,$2,$3)',[u.id,anterior.versao,hashToken(randomUUID())])).rowCount).toBe(0);
    expect(JSON.stringify(logs)).not.toContain(provas.confirmacaoAtual);
  });
  it.each(['expirado','duplicado','administrativo','limite','auditoria'])('protege e-mail no cenário %s',async caso=>{
    const u=await criarUsuario(), outro=await criarUsuario();
    let raw=token(await login(u.email));
    const novo=caso==='duplicado'?outro.email:'novo@korus.test';
    const provas=await pedido(raw,novo);
    if(caso==='expirado')await database.trocaEmail.update({where:{usuarioId:u.id},data:{expiraEm:new Date(0)}});
    if(caso==='administrativo') {
      await database.usuario.update({where:{id:u.id},data:{email:'temporario@korus.test'}});
      await database.usuario.update({where:{id:u.id},data:{email:u.email}});
      expect((await conta(raw,'/trocas-email/confirmar',provas)).statusCode).toBe(401);
      const novoLogin = await login(u.email);
      expect(novoLogin.statusCode).toBe(200);
      raw = token(novoLogin);
    }
    if(caso==='limite')for(let i=0;i<5;i++)expect((await conta(raw,'/trocas-email/confirmar',{...provas,confirmacaoAtual:'invalido'})).statusCode).toBe(400);
    if(caso==='auditoria')await pool.query("ALTER TABLE public.eventos_auditoria ADD CONSTRAINT recusar_troca_teste CHECK (acao <> 'ALTERAR_PROPRIO_EMAIL') NOT VALID");
    try {
      const res=await conta(raw,'/trocas-email/confirmar',provas);
      expect(res.statusCode).toBe(caso==='duplicado'?409:caso==='auditoria'?500:400);
      expect((await conta(raw)).json().email).toBe(u.email);
    } finally {if(caso==='auditoria')await pool.query('ALTER TABLE public.eventos_auditoria DROP CONSTRAINT recusar_troca_teste');}
  });
  it('limita reemissão e reautenticação compartilhada e fecha leitura direta do runtime',async()=>{
    const u=await criarUsuario(), raw=token(await login(u.email));
    const payload={senhaAtual:senha,novoEmail:'destino@korus.test'};
    expect((await conta(raw,'/trocas-email',payload)).statusCode).toBe(202);
    expect((await conta(raw,'/trocas-email',payload)).statusCode).toBe(429);
    for(let i=0;i<3;i++)expect((await conta(raw,'/trocas-email',{...payload,senhaAtual:'errada'})).statusCode).toBe(403);
    expect((await conta(raw,'/trocas-email',payload)).statusCode).toBe(429);
    await expect(runtime.query('SELECT * FROM public.trocas_email')).rejects.toMatchObject({code:'42501'});
    await database.trocaEmail.update({where:{usuarioId:u.id},data:{criadaEm:new Date(0)}});
    await pool.query('DELETE FROM public.convite_limites');
    const repo=app.get(AuthService);
    expect((await repo.validar(raw)).usuarioId).toBe(u.id);
    const old=await pedido(raw,payload.novoEmail);
    await database.trocaEmail.update({where:{usuarioId:u.id},data:{criadaEm:new Date(0)}});
    const atual=await pedido(raw,'outro@korus.test');
    expect((await conta(raw,'/trocas-email/confirmar',old)).statusCode).toBe(400);
    expect((await conta(raw,'/trocas-email/confirmar',atual)).statusCode).toBe(204);
  });

  it.each(['ADMINISTRADOR', 'SUPER_ADMIN', 'OPERACIONAL'] as const)(
    'login válido de %s persiste somente SHA-256 e retorna contexto mínimo',
    async (perfil) => {
      const user = await criarUsuario(perfil);
      const response = await login(user.email);
      expect(response.statusCode).toBe(200);
      const raw = token(response);
      expect(Buffer.from(raw, 'base64url')).toHaveLength(32);
      const sessao = await database.sessao.findUniqueOrThrow({
        where: { tokenHash: hashToken(raw) },
      });
      expect(sessao.usuarioId).toBe(user.id);
      expect(sessao.revokedAt).toBeNull();
      expect(JSON.stringify({ ...sessao, versaoModular: sessao.versaoModular?.toString() })).not.toContain(raw);
      expect(response.json()).toEqual({
        usuarioId: user.id,
        perfil,
        empresaId: user.empresaId,
        filialId: user.filialId,
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(
        await database.eventoAutenticacao.count({
          where: { usuarioId: user.id, acao: 'LOGIN' },
        }),
      ).toBe(1);
    },
  );

  it.each(['ADMINISTRADOR', 'OPERACIONAL'] as const)(
    'sessão de %s apresenta nome fantasia e somente as filiais visíveis da própria empresa',
    async (perfil) => {
      const user = await criarUsuario(perfil);
      const outraEmpresa = await criarUsuario('ADMINISTRADOR');
      const cookie = token(await login(user.email));
      const response = await validar(cookie);
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.json()).toEqual({
        usuarioId: user.id,
        perfil,
        empresaId: user.empresaId,
        filialId: user.filialId,
        nome: 'Teste',
        empresaNomeFantasia: 'Empresa de Teste',
        capacidades: ['CATALOGO', 'CLIENTES', 'ESTOQUE', 'VENDAS_CAIXA'],
        filiaisAtivas: [
          { id: user.filialTesteId, nome: 'Centro' },
          ...(perfil === 'ADMINISTRADOR'
            ? [{ id: user.outraFilialId, nome: 'Outra' }]
            : []),
        ],
      });
      expect(JSON.stringify(response.json())).not.toContain(
        outraEmpresa.empresaId,
      );
      expect(JSON.stringify(response.json())).not.toContain(
        outraEmpresa.filialTesteId,
      );
      await database.empresa.update({
        where: { id: user.empresaId! },
        data: { nomeFantasia: 'Novo nome da própria empresa' },
      });
      expect((await validar(cookie)).json().empresaNomeFantasia).toBe(
        'Novo nome da própria empresa',
      );
    },
  );

  it('sessão do Super Admin apresenta seu nome sem dados empresariais', async () => {
    const user = await criarUsuario('SUPER_ADMIN');
    const response = await validar(token(await login(user.email)));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      usuarioId: user.id,
      perfil: 'SUPER_ADMIN',
      empresaId: null,
      filialId: null,
      nome: 'Teste',
      capacidades: [],
    });
  });

  it('nome da sessão acompanha o cadastro e não aceita consulta por ID arbitrário', async () => {
    const user = await criarUsuario('SUPER_ADMIN');
    const cookie = token(await login(user.email));
    await database.usuario.update({
      where: { id: user.id },
      data: { nome: 'Ana Oliveira' },
    });
    expect((await validar(cookie)).json().nome).toBe('Ana Oliveira');
    const invalid = await runtime.query(
      'SELECT * FROM public.korus_auth_validar_com_nome($1, false)',
      [user.id],
    );
    expect(invalid.rows).toEqual([]);
    const permissions = await runtime.query(
      `SELECT COALESCE(bool_or(acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'), false) AS public_execute
       FROM pg_proc AS function
       CROSS JOIN LATERAL aclexplode(COALESCE(function.proacl, acldefault('f', function.proowner))) AS acl
       WHERE function.oid = 'public.korus_auth_validar_com_nome(text,boolean)'::regprocedure`,
    );
    expect(permissions.rows[0].public_execute).toBe(false);
  });

  it('login HTTP dá a mesma resposta para conta empresarial, Super Admin e conta inexistente', async () => {
    const empresa = await criarUsuario('ADMINISTRADOR');
    const superAdmin = await criarUsuario('SUPER_ADMIN');
    for (const email of [empresa.email, superAdmin.email, 'inexistente@korus.test']) {
      const resposta = await login(email, 'SenhaInvalida123');
      expect(resposta.statusCode).toBe(401);
      expect(resposta.json()).toEqual({
        statusCode: 401,
        code: 'AUTHENTICATION',
        message: 'Autenticação necessária ou inválida.',
        requestId: expect.any(String),
      });
      expect(resposta.headers['set-cookie']).toBeUndefined();
    }
    expect(await database.sessao.count()).toBe(0);
  });

  it.each(['PENDENTE_ATIVACAO', 'BLOQUEADA', 'DESATIVADA'] as const)(
    'conta %s não recebe sessão',
    async (estado) => {
      const user = await criarUsuario('ADMINISTRADOR', estado);
      const response = await login(user.email);
      expect(response.statusCode).toBe(401);
      expect(response.json().message).toBe(
        'Autenticação necessária ou inválida.',
      );
      expect(response.json().code).toBe('AUTHENTICATION');
      expect(await database.sessao.count()).toBe(0);
    },
  );

  it('conta ativa porém não habilitada não recebe sessão', async () => {
    const user = await criarUsuario('ADMINISTRADOR', 'ATIVA', false);
    expect((await login(user.email)).statusCode).toBe(401);
  });
  it('empresa bloqueada impede login', async () => {
    const user = await criarUsuario();
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'BLOQUEADA' },
    });
    expect((await login(user.email)).statusCode).toBe(401);
    expect(await database.sessao.count()).toBe(0);
  });
  it('filial inativa impede login operacional', async () => {
    const user = await criarUsuario('OPERACIONAL');
    await database.filial.update({
      where: { id: user.filialId! },
      data: { ativa: false },
    });
    expect((await login(user.email)).statusCode).toBe(401);
  });

  it.each(['ADMINISTRADOR', 'SUPER_ADMIN', 'OPERACIONAL'] as const)(
    'segundo login de %s revoga o primeiro e preserva histórico',
    async (perfil) => {
      const user = await criarUsuario(perfil);
      const first = token(await login(user.email));
      const second = token(await login(user.email));
      expect(first).not.toBe(second);
      expect((await validar(first)).statusCode).toBe(401);
      expect((await validar(second)).statusCode).toBe(200);
      expect(
        await database.sessao.count({ where: { usuarioId: user.id } }),
      ).toBe(2);
      expect(
        await database.sessao.count({
          where: { usuarioId: user.id, revokedAt: null },
        }),
      ).toBe(1);
    },
  );

  it.each(['ADMINISTRADOR', 'SUPER_ADMIN', 'OPERACIONAL'] as const)(
    'logins realmente concorrentes de %s deixam uma única sessão válida',
    async (perfil) => {
      const user = await criarUsuario(perfil);
      const blocker = await pool.connect();
      let pending: Promise<Awaited<ReturnType<typeof login>>[]> | undefined;
      try {
        await blocker.query('BEGIN');
        await blocker.query(
          'SELECT id FROM public.usuarios WHERE id=$1 FOR UPDATE',
          [user.id],
        );
        pending = Promise.all([login(user.email), login(user.email)]);
        // Prove both HTTP logins are concurrently waiting in distinct DB backends.
        await vi.waitFor(
          async () => {
            const waiting = await runtime.query<{ n: number }>(
              `SELECT count(DISTINCT pid)::int AS n FROM pg_stat_activity WHERE usename='korus_runtime' AND wait_event_type='Lock' AND query LIKE '%korus_auth_login%'`,
            );
            expect(waiting.rows[0].n).toBe(2);
          },
          { timeout: 3000, interval: 20 },
        );
        await blocker.query('COMMIT');
        const responses = await pending;
        expect(responses.map((response) => response.statusCode)).toEqual([
          200, 200,
        ]);
        const sessions = await database.sessao.findMany({
          where: { usuarioId: user.id },
        });
        expect(sessions).toHaveLength(2);
        expect(sessions.filter((session) => !session.revokedAt)).toHaveLength(
          1,
        );
        const statuses = await Promise.all(
          responses.map(
            async (response) => (await validar(token(response))).statusCode,
          ),
        );
        expect(statuses.sort((a, b) => a - b)).toEqual([200, 401]);
      } finally {
        await blocker.query('ROLLBACK');
        blocker.release();
        await pending;
      }
    },
    15000,
  );

  it('um usuário bloqueado por lock não serializa login de outro usuário', async () => {
    const first = await criarUsuario('SUPER_ADMIN');
    const other = await criarUsuario('SUPER_ADMIN');
    const blocker = await pool.connect();
    let pending: ReturnType<typeof login> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        'SELECT id FROM public.usuarios WHERE id=$1 FOR UPDATE',
        [first.id],
      );
      pending = login(first.email);
      // Inject starts when awaited/then'ed.
      const started = Promise.resolve(pending);
      expect((await login(other.email)).statusCode).toBe(200);
      await blocker.query('COMMIT');
      expect((await started).statusCode).toBe(200);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await pending;
    }
  });

  it('índice rejeita segunda sessão não revogada mesmo fora do serviço', async () => {
    const user = await criarUsuario('SUPER_ADMIN');
    await login(user.email);
    await expect(
      database.sessao.create({
        data: { usuarioId: user.id, tokenHash: 'a'.repeat(64) },
      }),
    ).rejects.toThrow();
  });

  it('cookie ausente, sessão inexistente e revogada são rejeitados', async () => {
    expect(
      (await app.inject({ method: 'GET', url: '/auth/session' })).statusCode,
    ).toBe(401);
    expect(
      (await validar(randomBytes(32).toString('base64url'))).statusCode,
    ).toBe(401);
    const user = await criarUsuario();
    const raw = token(await login(user.email));
    await database.sessao.update({
      where: { tokenHash: hashToken(raw) },
      data: { revokedAt: new Date() },
    });
    expect((await validar(raw)).statusCode).toBe(401);
  });
  it('cada requisição válida atualiza atividade e atualizações concorrentes não retrocedem', async () => {
    const user = await criarUsuario();
    const raw = token(await login(user.email));
    await pool.query(
      "UPDATE public.sessoes SET last_activity_at=clock_timestamp()-interval '14 minutes' WHERE token_hash=$1",
      [hashToken(raw)],
    );
    const before = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(raw) },
    });
    const responses = await Promise.all([validar(raw), validar(raw)]);
    expect(responses.map((response) => response.statusCode)).toEqual([
      200, 200,
    ]);
    const after = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(raw) },
    });
    expect(after.lastActivityAt.getTime()).toBeGreaterThan(
      before.lastActivityAt.getTime(),
    );
    await validar(raw);
    const again = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(raw) },
    });
    expect(again.lastActivityAt.getTime()).toBeGreaterThanOrEqual(
      after.lastActivityAt.getTime(),
    );
  });
  it('mais de 15 minutos expira, não atualiza atividade e não reativa sessão', async () => {
    const user = await criarUsuario();
    const raw = token(await login(user.email));
    await pool.query(
      "UPDATE public.sessoes SET last_activity_at=clock_timestamp()-interval '15 minutes 1 millisecond' WHERE token_hash=$1",
      [hashToken(raw)],
    );
    const before = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(raw) },
    });
    const responses = await Promise.all([validar(raw), validar(raw)]);
    expect(responses.map((response) => response.statusCode)).toEqual([
      401, 401,
    ]);
    const after = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(raw) },
    });
    expect(after.lastActivityAt).toEqual(before.lastActivityAt);
    expect(after.revokedAt).not.toBeNull();
    expect((await validar(raw)).statusCode).toBe(401);
  });
  it('avalia expiração depois de esperar o lock, não no início da transação', async () => {
    const user = await criarUsuario();
    const raw = token(await login(user.email));
    const blocker = await pool.connect();
    let pending: Promise<Awaited<ReturnType<typeof validar>>> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        'SELECT id FROM public.usuarios WHERE id=$1 FOR UPDATE',
        [user.id],
      );
      pending = Promise.resolve(validar(raw));
      await vi.waitFor(async () => {
        const waiting = await runtime.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='korus_runtime' AND wait_event_type='Lock' AND query LIKE '%korus_auth_validar%'`,
        );
        expect(waiting.rows[0].n).toBe(1);
      });
      await blocker.query(
        "UPDATE public.sessoes SET last_activity_at=clock_timestamp()-interval '16 minutes' WHERE token_hash=$1",
        [hashToken(raw)],
      );
      await blocker.query('COMMIT');
      expect((await pending).statusCode).toBe(401);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await pending;
    }
  });

  it('logout revoga, remove cookie e rejeita reutilização e logout repetido', async () => {
    const user = await criarUsuario();
    const raw = token(await login(user.email));
    const response = await sair(raw);
    expect(response.statusCode).toBe(204);
    expect(response.headers['set-cookie']).toContain('korus_session=;');
    expect(response.headers['set-cookie']).toContain(
      'Expires=Thu, 01 Jan 1970',
    );
    expect((await validar(raw)).statusCode).toBe(401);
    expect((await sair(raw)).statusCode).toBe(401);
    expect(
      await database.eventoAutenticacao.count({
        where: { usuarioId: user.id, acao: 'LOGOUT' },
      }),
    ).toBe(1);
  });

  it.each(['conta', 'empresa', 'filial', 'transferencia'] as const)(
    'alteração de %s revoga imediatamente e reativação não restaura sessão',
    async (change) => {
      const user = await criarUsuario('OPERACIONAL');
      const raw = token(await login(user.email));
      if (change === 'conta') {
        await database.usuario.update({
          where: { id: user.id },
          data: { estado: 'BLOQUEADA' },
        });
        await database.usuario.update({
          where: { id: user.id },
          data: { estado: 'ATIVA' },
        });
      } else if (change === 'empresa') {
        await database.empresa.update({
          where: { id: user.empresaId! },
          data: { status: 'BLOQUEADA' },
        });
        await database.empresa.update({
          where: { id: user.empresaId! },
          data: { status: 'ATIVA' },
        });
      } else if (change === 'filial') {
        await database.filial.update({
          where: { id: user.filialId! },
          data: { ativa: false },
        });
        await database.filial.update({
          where: { id: user.filialId! },
          data: { ativa: true },
        });
      } else {
        await database.usuario.update({
          where: { id: user.id },
          data: { filialId: user.outraFilialId },
        });
      }
      const session = await database.sessao.findUniqueOrThrow({
        where: { tokenHash: hashToken(raw) },
      });
      expect(session.revokedAt).not.toBeNull();
      expect((await validar(raw)).statusCode).toBe(401);
      expect((await login(user.email)).statusCode).toBe(200);
    },
  );

  it('cookie é HttpOnly, Lax, Path=/ e não expõe token no corpo', async () => {
    const user = await criarUsuario();
    const response = await login(user.email);
    expect(response.headers['set-cookie']).toContain('HttpOnly');
    expect(response.headers['set-cookie']).toContain('SameSite=Lax');
    expect(response.headers['set-cookie']).toContain('Path=/');
    expect(response.body).not.toContain(token(response));
    expect(response.body).not.toContain(senhaHash);
  });
  it('logs HTTP reais e eventos persistidos não contêm senha, hash ou token', async () => {
    const user = await criarUsuario();
    const raw = token(await login(user.email));
    await validar(raw);
    await login(user.email, 'senha-errada-secreta');
    await sair(raw);
    const persisted = JSON.stringify(
      await database.eventoAutenticacao.findMany(),
    );
    expect(logs.join('')).toContain('request completed');
    for (const secret of [
      raw,
      senha,
      senhaHash,
      hashToken(raw),
      'senha-errada-secreta',
    ]) {
      expect(logs.join('')).not.toContain(secret);
      expect(persisted).not.toContain(secret);
    }
  });

  it.each([
    undefined,
    'null',
    'https://evil.test',
    'http://localhost:3001.evil.test',
  ])(
    'CSRF rejeita origem %s sem renovar atividade ou revogar sessão',
    async (untrusted) => {
      const user = await criarUsuario();
      const raw = token(await login(user.email));
      const before = await database.sessao.findUniqueOrThrow({
        where: { tokenHash: hashToken(raw) },
      });
      const headers = untrusted === undefined ? {} : { origin: untrusted };
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/login',
            headers,
            payload: { email: user.email, senha },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/logout',
            headers,
            cookies: { korus_session: raw },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        await database.sessao.findUniqueOrThrow({
          where: { tokenHash: hashToken(raw) },
        }),
      ).toEqual(before);
    },
  );
  it('CORS permite somente origem configurada com credenciais', async () => {
    const allowed = await app.inject({
      method: 'OPTIONS',
      url: '/auth/login',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(allowed.headers['access-control-allow-origin']).toBe(origin);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const denied = await app.inject({
      method: 'OPTIONS',
      url: '/auth/login',
      headers: {
        origin: 'https://evil.test',
        'access-control-request-method': 'POST',
      },
    });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('rejeita empresa_id, perfil e campos arbitrários fornecidos no login', async () => {
    const user = await criarUsuario();
    for (const extra of [
      { empresa_id: user.empresaId },
      { perfil: 'SUPER_ADMIN' },
      { sql: 'SELECT * FROM usuarios' },
    ]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/login',
            headers: { origin },
            payload: { email: user.email, senha, ...extra },
          })
        ).statusCode,
      ).toBe(400);
    }
    expect(await database.sessao.count()).toBe(0);
  });

  it('pré-tenant retorna apenas credencial exata, sem liberar RLS nem consultas arbitrárias', async () => {
    const user = await criarUsuario();
    const result = await runtime.query(
      'SELECT * FROM public.korus_auth_credencial($1)',
      [user.email],
    );
    expect(Object.keys(result.rows[0]).sort()).toEqual([
      'algoritmo',
      'senha_hash',
      'usuario_id',
      'versao',
    ]);
    expect(
      (
        await runtime.query('SELECT * FROM public.korus_auth_credencial($1)', [
          "' OR true --",
        ])
      ).rows,
    ).toEqual([]);
    for (const sql of [
      'SELECT * FROM public.usuarios',
      'SELECT * FROM public.filiais',
      'SELECT * FROM public.sessoes',
      'SELECT * FROM public.eventos_autenticacao',
      `SELECT * FROM public.korus_auth_identidade('${user.id}')`,
    ]) {
      await expect(runtime.query(sql)).rejects.toThrow();
    }
    const settings = await runtime.query(
      "SELECT NULLIF(current_setting('app.current_empresa_id', true), '') AS tenant",
    );
    expect(settings.rows[0].tenant).toBeNull();
    const invalid = await runtime.query(
      'SELECT * FROM public.korus_auth_login($1, $2, $3)',
      [user.id, randomUUID(), 'b'.repeat(64)],
    );
    expect(invalid.rows).toEqual([]);
    expect(await database.sessao.count()).toBe(0);
  });

  it('parâmetros/logs Prisma do login não recebem senha_hash nem senha', async () => {
    const user = await criarUsuario();
    const credential = await database.usuarioCredencial.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    const response = await login(user.email);
    expect(response.statusCode).toBe(200);
    const creation = prismaQueries.filter((event) =>
      event.query.includes('korus_auth_login'),
    );
    expect(creation).toHaveLength(1);
    expect(JSON.parse(creation[0].params)).toEqual([
      user.id,
      credential.versao,
      hashToken(token(response)),
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    ]);
    expect(creation[0].query).toContain('$2::uuid');
    for (const secret of [senhaHash, senha]) {
      expect(JSON.stringify(prismaQueries)).not.toContain(secret);
      expect(logs.join('')).not.toContain(secret);
      expect(response.body).not.toContain(secret);
    }
    const obsolete = await runtime.query(
      "SELECT to_regprocedure('public.korus_auth_login(uuid,text,text)') AS old_signature",
    );
    expect(obsolete.rows[0].old_signature).toBeNull();
    await expect(
      runtime.query('SELECT public.korus_auth_versionar_credencial()'),
    ).rejects.toThrow(/permission denied/);
  });

  it('troca concorrente da credencial após verificar senha impede login com a versão antiga', async () => {
    const user = await criarUsuario();
    const novaSenha = 'nova-senha-do-fixture';
    const novoHash = await criarHashDeSenha(novaSenha);
    const blocker = await pool.connect();
    let pending: Promise<Awaited<ReturnType<typeof login>>> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        'SELECT id FROM public.usuarios WHERE id=$1 FOR UPDATE',
        [user.id],
      );
      pending = Promise.resolve(login(user.email));
      // Reaching auth_login proves the Node password verification already succeeded.
      await vi.waitFor(
        async () => {
          const waiting = await runtime.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='korus_runtime' AND wait_event_type='Lock' AND query LIKE '%korus_auth_login%'",
          );
          expect(waiting.rows[0].n).toBe(1);
        },
        { timeout: 3000, interval: 20 },
      );
      await blocker.query(
        'UPDATE public.usuario_credenciais SET senha_hash=$1 WHERE usuario_id=$2',
        [novoHash, user.id],
      );
      await blocker.query('COMMIT');
      const response = await pending;
      expect(response.statusCode).toBe(401);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await database.sessao.count()).toBe(0);
      expect(await database.eventoAutenticacao.count()).toBe(0);
      expect((await login(user.email)).statusCode).toBe(401);
      expect((await login(user.email, novaSenha)).statusCode).toBe(200);
      for (const secret of [senhaHash, novoHash, senha, novaSenha]) {
        expect(JSON.stringify(prismaQueries)).not.toContain(secret);
        expect(logs.join('')).not.toContain(secret);
      }
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await pending;
    }
  });

  it('versão não pode ser restaurada pelo escritor nem por reinserção da mesma credencial', async () => {
    const user = await criarUsuario();
    const original = await database.usuarioCredencial.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    const writer = await pool.connect();
    try {
      await writer.query('BEGIN');
      // O migrator tem permissão de escrever. A versão ainda é gerada pela trigger.
      const result = await writer.query(
        'UPDATE public.usuario_credenciais SET versao=$1 WHERE usuario_id=$2 RETURNING versao',
        [original.versao, user.id],
      );
      expect(result.rows[0].versao).not.toBe(original.versao);
      await writer.query('COMMIT');
      await database.usuarioCredencial.delete({
        where: { usuarioId: user.id },
      });
      const restored = await database.usuarioCredencial.create({
        data: original,
      });
      expect(restored.versao).not.toBe(original.versao);
      const rejected = await runtime.query(
        'SELECT * FROM public.korus_auth_login($1::uuid,$2::uuid,$3)',
        [user.id, original.versao, 'a'.repeat(64)],
      );
      expect(rejected.rows).toEqual([]);
    } finally {
      await writer.query('ROLLBACK');
      writer.release();
    }
  });

  it('lock da credencial protege o intervalo entre conferência de versão e commit da sessão', async () => {
    const user = await criarUsuario();
    const credential = await database.usuarioCredencial.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    const transaction = await runtime.connect();
    let change: Promise<unknown> | undefined;
    try {
      await transaction.query('BEGIN');
      const created = await transaction.query(
        'SELECT * FROM public.korus_auth_login($1::uuid,$2::uuid,$3)',
        [user.id, credential.versao, 'a'.repeat(64)],
      );
      expect(created.rows).toHaveLength(1);
      change = pool.query(
        'UPDATE public.usuario_credenciais SET versao=versao WHERE usuario_id=$1',
        [user.id],
      );
      await vi.waitFor(
        async () => {
          const waiting = await pool.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='korus_migrator' AND wait_event_type='Lock' AND query LIKE 'UPDATE public.usuario_credenciais%'",
          );
          expect(waiting.rows[0].n).toBe(1);
        },
        { timeout: 3000, interval: 20 },
      );
      await transaction.query('COMMIT');
      await change;
      const changed = await database.usuarioCredencial.findUniqueOrThrow({
        where: { usuarioId: user.id },
      });
      expect(changed.versao).not.toBe(credential.versao);
    } finally {
      await transaction.query('ROLLBACK');
      transaction.release();
      await change;
    }
  });

  it.each([
    { label: 'imediatamente antes', inactivityMs: 899_999, status: 200 },
    { label: 'exatamente', inactivityMs: 900_000, status: 401 },
    { label: 'imediatamente depois', inactivityMs: 900_001, status: 401 },
  ])(
    '$label de 15 minutos: limite determinístico no PostgreSQL',
    async ({ inactivityMs, status }) => {
      const user = await criarUsuario();
      const raw = token(await login(user.email));
      const fixedNow = '2030-01-01T12:00:00.000Z';
      const result = await pool.query<{ definition: string }>(
        "SELECT pg_get_functiondef('public.korus_auth_validar(text,boolean)'::regprocedure) AS definition",
      );
      const original = result.rows[0].definition;
      // Test-only replacement by the migration owner in a disposable, serial suite.
      // Keep the production body/predicate intact; replace only its clock sample.
      expect(original.match(/v_agora := clock_timestamp\(\);/g)).toHaveLength(
        1,
      );
      const frozen = original.replace(
        'v_agora := clock_timestamp();',
        `v_agora := TIMESTAMPTZ '${fixedNow}';`,
      );
      try {
        await pool.query(frozen);
        await pool.query(
          "UPDATE public.sessoes SET last_activity_at=$1::timestamptz - $2 * interval '1 millisecond' WHERE token_hash=$3",
          [fixedNow, inactivityMs, hashToken(raw)],
        );
        const before = await database.sessao.findUniqueOrThrow({
          where: { tokenHash: hashToken(raw) },
        });
        expect((await validar(raw)).statusCode).toBe(status);
        const after = await database.sessao.findUniqueOrThrow({
          where: { tokenHash: hashToken(raw) },
        });
        if (status === 200) {
          expect(after.lastActivityAt).toEqual(new Date(fixedNow));
          expect(after.revokedAt).toBeNull();
        } else {
          expect(after.lastActivityAt).toEqual(before.lastActivityAt);
          expect(after.revokedAt).toEqual(new Date(fixedNow));
          expect((await validar(raw)).statusCode).toBe(401);
          expect(
            await database.sessao.findUniqueOrThrow({
              where: { tokenHash: hashToken(raw) },
            }),
          ).toEqual(after);
        }
      } finally {
        await pool.query(original);
      }
    },
  );
  it('contexto derivado da sessão permite apenas tenant autenticado; Super Admin permanece sem tenant', async () => {
    const a = await criarUsuario();
    const b = await criarUsuario();
    const superAdmin = await criarUsuario('SUPER_ADMIN');
    const auth = app.get(AuthService);
    const result = await auth.login(a.email, senha, '127.0.0.1');
    const claims = await auth.validar(result.token);
    expect(claims.empresaId).toBe(a.empresaId);
    const transactions = new PrismaInternalTenantTransactionExecutor(
      app.get(PrismaService),
    );
    const rows = await transactions.execute(
      claims.empresaId!,
      prismaTransactionOperation((tx) => tx.empresa.findMany()),
    );
    expect(rows.map((row) => row.id)).toEqual([a.empresaId]);
    expect(rows.map((row) => row.id)).not.toContain(b.empresaId);
    const global = new PrismaGlobalTransactionExecutor(app.get(PrismaService));
    const superClaims = (await auth.login(superAdmin.email, senha, '127.0.0.1')).identidade;
    expect(superClaims.empresaId).toBeNull();
    expect(superClaims.filialId).toBeNull();
    await expect(
      global.execute(prismaTransactionOperation((tx) => tx.filial.findMany())),
    ).rejects.toThrow();
  });

  it('validação reconsulta estado atual mesmo quando a revogação foi removida pelo fixture', async () => {
    const user = await criarUsuario('OPERACIONAL');
    const raw = token(await login(user.email));
    await database.usuario.update({
      where: { id: user.id },
      data: { estado: 'BLOQUEADA' },
    });
    // Simulate a missing revocation to prove validation independently checks state.
    await database.sessao.update({
      where: { tokenHash: hashToken(raw) },
      data: { revokedAt: null },
    });
    expect((await validar(raw)).statusCode).toBe(401);
    expect(
      (
        await database.sessao.findUniqueOrThrow({
          where: { tokenHash: hashToken(raw) },
        })
      ).revokedAt,
    ).not.toBeNull();
  });

  it('senha incorreta não revoga a sessão válida anterior', async () => {
    const user = await criarUsuario('SUPER_ADMIN');
    const raw = token(await login(user.email));
    expect((await login(user.email, 'incorreta')).statusCode).toBe(401);
    expect((await validar(raw)).statusCode).toBe(200);
    expect(await database.sessao.count()).toBe(1);
  });

  it('erro real de persistência não expõe SQL ou segredos na resposta/logs', async () => {
    const user = await criarUsuario();
    await pool.query(
      'REVOKE EXECUTE ON FUNCTION public.korus_auth_credencial(TEXT) FROM korus_runtime',
    );
    try {
      const response = await login(user.email);
      expect(response.statusCode).toBe(503);
      expect(response.json().message).toBe(
        'Autenticação temporariamente indisponível. Tente novamente mais tarde.',
      );
      expect(response.headers['retry-after']).toBe('30');
      expect(response.headers['cache-control']).toBe('no-store');
      for (const secret of [
        senha,
        senhaHash,
        'korus_auth_credencial',
        'permission denied',
      ]) {
        expect(response.body).not.toContain(secret);
        expect(logs.join('')).not.toContain(secret);
      }
    } finally {
      await pool.query(
        'GRANT EXECUTE ON FUNCTION public.korus_auth_credencial(TEXT) TO korus_runtime',
      );
    }
  });

  it('cookie Secure é serializado por Fastify em configuração de produção', async () => {
    const config = new AuthConfig({
      NODE_ENV: 'production',
      AUTH_TRUSTED_ORIGINS: 'https://app.korus.test',
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    const secureApp = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    try {
      await configureAuthHttp(secureApp, config);
      await secureApp.init();
      const user = await criarUsuario('SUPER_ADMIN');
      const response = await secureApp.inject({
        method: 'POST',
        url: '/auth/login',
        headers: { origin: 'https://app.korus.test' },
        payload: { email: user.email, senha },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['set-cookie']).toContain('Secure');
      expect(response.headers['set-cookie']).toContain('HttpOnly');
      expect(response.headers['set-cookie']).toContain('SameSite=Lax');
      const logout = await secureApp.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: { origin: 'https://app.korus.test' },
        cookies: { korus_session: token(response) },
      });
      expect(logout.statusCode).toBe(204);
      expect(logout.headers['set-cookie']).toContain('Secure');
    } finally {
      await secureApp.close();
    }
  });
});
