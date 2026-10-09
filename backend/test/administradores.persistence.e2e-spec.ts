import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { AdministradoresRepository } from '../src/administradores/administradores.repository.js';
import { EntregarConvitesService } from '../src/administradores/entregar-convites.service.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';
const senha = 'senha-teste-ativacao123';
const cadastro = {
  razaoSocial: 'Empresa Teste',
  nomeFantasia: 'Loja Teste',
  cnpj: '11222333000181',
  primeiraFilial: {
    nome: 'Matriz',
    cnpj: '11222333000181',
    endereco: 'Rua Teste',
    contato: 'Contato',
  },
  administrador: { nome: 'Administrador', email: 'admin@empresa.test' },
};
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

describe('administradores e convites em PostgreSQL descartável', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtime: Pool;
  let repository: AdministradoresRepository;
  let headers: Record<string, string>;
  let atorId: string;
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
    repository = app.get(AdministradoresRepository);
  });
  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes, public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.filiais, public.empresas`;
    const user = await database.usuario.create({
      data: {
        nome: 'Super Admin',
        email: 'super@korus.test',
        perfil: 'SUPER_ADMIN',
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
      },
    });
    atorId = user.id;
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find(
      (value) => value.name === 'korus_session',
    );
    if (!cookie) throw new Error('Sessão obrigatória.');
    headers = { origin, cookie: `korus_session=${cookie.value}` };
  });
  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function onboarding() {
    const response = await app.inject({
      method: 'POST',
      url: '/super-admin/empresas',
      headers,
      payload: cadastro,
    });
    expect(response.statusCode).toBe(201);
    const user = await database.usuario.findUniqueOrThrow({
      where: { email: cadastro.administrador.email },
    });
    expect(response.json().administrador).toEqual({
      id: user.id,
      empresaId: user.empresaId,
      estado: 'PENDENTE_ATIVACAO',
    });
    return user;
  }
  function solicitar(id: string, requestHeaders = headers) {
    return app.inject({
      method: 'POST',
      url: `/super-admin/administradores/${id}/convite`,
      headers: requestHeaders,
    });
  }
  function ativar(token: string, password = senha) {
    return app.inject({
      method: 'POST',
      url: '/auth/ativacao',
      headers: { origin },
      payload: { token, senha: password },
    });
  }
  async function convite() {
    const user = await onboarding();
    expect((await solicitar(user.id)).statusCode).toBe(202);
    let token = '';
    const gateway = {
      enviar: async (_email: string, link: string) => {
        token =
          new URLSearchParams(new URL(link).hash.slice(1)).get('token') ?? '';
      },
    };
    const worker = new EntregarConvitesService(
      repository,
      gateway,
      'http://localhost:3000/ativar',
    );
    expect(await worker.executar()).toBe('ENVIADO');
    expect(token).toHaveLength(43);
    return { user, token, worker };
  }

  it('cria empresa, filial e primeiro administrador atomicamente, sem convidar nem habilitar login', async () => {
    const user = await onboarding();
    expect(user).toMatchObject({
      perfil: 'ADMINISTRADOR',
      estado: 'PENDENTE_ATIVACAO',
      habilitada: false,
      filialId: null,
    });
    expect(
      await database.filial.count({ where: { empresaId: user.empresaId! } }),
    ).toBe(1);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
    expect(await database.conviteAdministrador.count()).toBe(0);
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha },
    });
    expect(response.statusCode).toBe(401);
    expect(
      await database.eventoAuditoria.findMany({
        where: { empresaId: user.empresaId },
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          acao: 'CRIAR_ADMINISTRADOR',
          atorUsuarioId: atorId,
        }),
        expect.objectContaining({
          acao: 'CRIAR_EMPRESA',
          atorUsuarioId: atorId,
        }),
      ]),
    );
  });

  it.each([undefined, null])(
    'rejeita onboarding sem primeiro administrador (%j) sem criar registros',
    async (administrador) => {
      const response = await app.inject({
        method: 'POST',
        url: '/super-admin/empresas',
        headers,
        payload: { ...cadastro, administrador },
      });
      expect(response.statusCode).toBe(400);
      expect(await database.empresa.count()).toBe(0);
      expect(await database.filial.count()).toBe(0);
      expect(await database.usuario.count()).toBe(1);
      expect(await database.eventoAuditoria.count()).toBe(0);
    },
  );

  it('reverte onboarding inteiro diante de e-mail global duplicado, inclusive Super Admin', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/super-admin/empresas',
      headers,
      payload: {
        ...cadastro,
        administrador: { nome: 'Duplicado', email: 'super@korus.test' },
      },
    });
    expect(response.statusCode).toBe(409);
    expect(await database.empresa.count()).toBe(0);
    expect(await database.filial.count()).toBe(0);
    expect(await database.eventoAuditoria.count()).toBe(0);
  });

  it('cria administrador adicional; concorrência de e-mail entre empresas tem um único vencedor', async () => {
    const first = await onboarding();
    const dados = cadastroPersistidoParaTeste();
    const second = await database.empresa.create({
      data: {
        ...dados,
        filiais: {
          create: {
            nome: 'Outra matriz',
            cnpj: dados.cnpj,
            endereco: 'Rua Teste',
            contato: 'Contato',
          },
        },
      },
    });
    const results = await Promise.all(
      [first.empresaId, second.id].map((empresaId) =>
        app.inject({
          method: 'POST',
          url: `/super-admin/empresas/${empresaId}/administradores`,
          headers,
          payload: { nome: 'Adicional', email: 'adicional@empresa.test' },
        }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(
      await database.usuario.count({
        where: { email: 'adicional@empresa.test' },
      }),
    ).toBe(1);
    expect(await database.conviteAdministrador.count()).toBe(0);
  });

  it('autoriza somente Super Admin, exige sessão/Origin e rejeita campos de escalonamento', async () => {
    const user = await onboarding();
    expect((await solicitar(user.id, { origin })).statusCode).toBe(401);
    expect(
      (await solicitar(user.id, { cookie: headers.cookie })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/super-admin/empresas/${user.empresaId}/administradores`,
          headers,
          payload: {
            nome: 'Outro',
            email: 'outro@empresa.test',
            perfil: 'SUPER_ADMIN',
          },
        })
      ).statusCode,
    ).toBe(400);
    const active = await database.usuario.create({
      data: {
        nome: 'Tenant',
        email: 'tenant@empresa.test',
        perfil: 'ADMINISTRADOR',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: user.empresaId,
        credencial: { create: { senhaHash: await criarHashDeSenha(senha) } },
      },
    });
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: active.email, senha },
    });
    const cookie = login.cookies.find(
      (value) => value.name === 'korus_session',
    );
    expect(
      (
        await solicitar(user.id, {
          origin,
          cookie: `korus_session=${cookie?.value}`,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/super-admin/empresas/${randomUUID()}/administradores`,
          headers,
          payload: { nome: 'Outro', email: 'outro@empresa.test' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('valida convite antes da senha sem consumi-lo e rejeita o mesmo link após ativação', async () => {
    const { user, token } = await convite();
    const validar = (value = token, requestHeaders = { origin }) =>
      app.inject({
        method: 'POST',
        url: '/auth/ativacao/validar',
        headers: requestHeaders,
        payload: { token: value },
      });
    const before = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    const auditCount = await database.eventoAuditoria.count();
    const response = await validar();
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ estado: 'VALIDO' });
    expect(
      await database.conviteAdministrador.findUniqueOrThrow({
        where: { usuarioId: user.id },
      }),
    ).toEqual(before);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
    expect(await database.eventoAuditoria.count()).toBe(auditCount);
    expect(
      (await validar(token, { origin: 'https://malicioso.test' })).statusCode,
    ).toBe(403);
    expect(
      (await validar(randomBytes(32).toString('base64url'))).statusCode,
    ).toBe(400);
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'BLOQUEADA' },
    });
    expect((await validar()).statusCode).toBe(400);
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'ATIVA' },
    });
    expect((await ativar(token)).statusCode).toBe(200);
    const consumed = await validar();
    expect(consumed.statusCode).toBe(400);
    expect(consumed.body).not.toContain(token);
  });
  it('recusa consulta de convite expirado e não altera cadastro ou credencial', async () => {
    const { user, token } = await convite();
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { expiraEm: new Date(0) },
    });
    const response = await app.inject({
      method: 'POST',
      url: '/auth/ativacao/validar',
      headers: { origin },
      payload: { token },
    });
    expect(response.statusCode).toBe(400);
    expect(
      (await database.usuario.findUniqueOrThrow({ where: { id: user.id } }))
        .estado,
    ).toBe('PENDENTE_ATIVACAO');
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
  });
  it('limita consultas por IP sem consumir a janela de tentativas de ativação', async () => {
    const { token } = await convite();
    for (let i = 0; i < 5; i++) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/auth/ativacao/validar',
            headers: { origin },
            payload: { token },
          })
        ).statusCode,
      ).toBe(200);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/ativacao/validar',
          headers: { origin },
          payload: { token },
        })
      ).statusCode,
    ).toBe(429);
    expect((await ativar(token)).statusCode).toBe(200);
  });
  it('exige senha de 8–36 caracteres com letras e números e permite login com a senha mínima', async () => {
    const { user, token } = await convite();
    for (const invalid of ['abcdefgh', '12345678', 'a'.repeat(36) + '1']) {
      expect((await ativar(token, invalid)).statusCode).toBe(400);
    }
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
    expect((await ativar(token, 'abcdefg1')).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/auth/login',
          headers: { origin },
          payload: { email: user.email, senha: 'abcdefg1' },
        })
      ).statusCode,
    ).toBe(200);
  });
  it('persiste somente hash; ativa uma vez e permite login posterior sem criar sessão na ativação', async () => {
    const { user, token } = await convite();
    const saved = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    expect(saved.tokenHash).toBe(hash(token));
    expect(saved.estado).toBe('ENVIADO');
    expect(saved.enviadoEm).not.toBeNull();
    expect(
      saved.expiraEm!.getTime() - saved.enviadoEm!.getTime(),
    ).toBeGreaterThan(86_390_000);
    expect((await ativar(token)).statusCode).toBe(200);
    expect(await database.sessao.count({ where: { usuarioId: user.id } })).toBe(
      0,
    );
    expect((await ativar(token)).statusCode).toBe(400);
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha },
    });
    expect(login.statusCode).toBe(200);
    const audit = JSON.stringify(await database.eventoAuditoria.findMany());
    expect(audit).not.toContain(token);
    expect(audit).not.toContain(saved.tokenHash);
    expect(audit).not.toContain(senha);
    expect(audit).not.toContain('scrypt$');
  });

  it('recusa convite expirado, senha fora dos limites e token desconhecido', async () => {
    const { user, token } = await convite();
    expect((await ativar(token, 'curta')).statusCode).toBe(400);
    expect((await ativar(token, 'a'.repeat(129))).statusCode).toBe(400);
    expect(
      (await ativar(randomBytes(32).toString('base64url'))).statusCode,
    ).toBe(400);
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { expiraEm: new Date(0) },
    });
    expect((await ativar(token)).statusCode).toBe(400);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(0);
  });

  it('serializa ativação concorrente e preserva a primeira senha', async () => {
    const { user, token } = await convite();
    const responses = await Promise.all([
      ativar(token),
      ativar(token, 'outra-senha-teste123'),
    ]);
    expect(responses.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      200, 400,
    ]);
    expect(
      await database.usuarioCredencial.count({ where: { usuarioId: user.id } }),
    ).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'ATIVAR_ADMINISTRADOR' },
      }),
    ).toBe(1);
  });

  it('persiste limite de cinco tentativas por minuto entre instâncias/concorrência', async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => ativar('invalido')),
    );
    expect(responses.filter((r) => r.statusCode === 400)).toHaveLength(5);
    expect(responses.filter((r) => r.statusCode === 429)).toHaveLength(3);
    await database.conviteLimite.updateMany({ data: { inicio: new Date(0) } });
    expect((await ativar('invalido')).statusCode).toBe(400);
  });

  it('solicitações repetidas são idempotentes e não rotacionam token válido', async () => {
    const { user, token } = await convite();
    expect((await solicitar(user.id)).statusCode).toBe(202);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'SOLICITAR_CONVITE' },
      }),
    ).toBe(1);
    expect(
      (
        await database.conviteAdministrador.findUniqueOrThrow({
          where: { usuarioId: user.id },
        })
      ).tokenHash,
    ).toBe(hash(token));
  });

  it('falha SMTP mantém envio recuperável; retry rotaciona hash e confirma somente depois do aceite', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const failing = new EntregarConvitesService(
      repository,
      {
        enviar: async () => {
          throw new Error('falha do provedor com segredo');
        },
      },
      'http://localhost:3000/ativar',
    );
    expect(await failing.executar()).toBe('PENDENTE');
    const before = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    expect(before).toMatchObject({
      estado: 'SOLICITADO',
      enviadoEm: null,
      tentativas: 1,
    });
    expect(await failing.executar()).toBe('VAZIO');
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { proximaTentativaEm: new Date(0) },
    });
    const worker = new EntregarConvitesService(
      repository,
      {
        enviar: async () => {
          expect(
            (
              await database.conviteAdministrador.findUniqueOrThrow({
                where: { usuarioId: user.id },
              })
            ).enviadoEm,
          ).toBeNull();
        },
      },
      'http://localhost:3000/ativar',
    );
    expect(await worker.executar()).toBe('ENVIADO');
    const after = await database.conviteAdministrador.findUniqueOrThrow({
      where: { usuarioId: user.id },
    });
    expect(after.tokenHash).not.toBe(before.tokenHash);
    expect(after.tentativas).toBe(2);
    expect(
      JSON.stringify(await database.eventoAuditoria.findMany()),
    ).not.toContain('falha do provedor');
  });

  it('recupera worker interrompido e rejeita confirmação atrasada de lease anterior', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const token = randomBytes(32).toString('base64url');
    const first = await repository.obterEntrega(hash(token));
    expect(first).not.toBeNull();
    expect(await repository.obterEntrega(hash('outro'))).toBeNull();
    await database.conviteAdministrador.update({
      where: { usuarioId: user.id },
      data: { leaseAte: new Date(0) },
    });
    const second = await repository.obterEntrega(hash('novo'));
    expect(second!.tentativaId).not.toBe(first!.tentativaId);
    expect(await repository.concluirEntrega(first!, true)).toBe(false);
    expect((await ativar(token)).statusCode).toBe(400);
    expect(await repository.concluirEntrega(second!, true)).toBe(true);
  });

  it('processadores concorrentes não assumem a mesma intenção', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const results = await Promise.all([
      repository.obterEntrega(hash('primeira')),
      repository.obterEntrega(hash('segunda')),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(
      (
        await database.conviteAdministrador.findUniqueOrThrow({
          where: { usuarioId: user.id },
        })
      ).tentativas,
    ).toBe(1);
  });

  it('preserva consumo se a ativação preceder a confirmação SMTP no banco', async () => {
    const user = await onboarding();
    await solicitar(user.id);
    const token = randomBytes(32).toString('base64url');
    const entrega = await repository.obterEntrega(hash(token));
    expect(entrega).not.toBeNull();
    expect((await ativar(token)).statusCode).toBe(200);
    expect(await repository.concluirEntrega(entrega!, true)).toBe(true);
    expect(
      (
        await database.conviteAdministrador.findUniqueOrThrow({
          where: { usuarioId: user.id },
        })
      ).estado,
    ).toBe('CONSUMIDO');
    expect((await ativar(token)).statusCode).toBe(400);
  });

  it('não ativa conta bloqueada nem empresa bloqueada', async () => {
    const { user, token, worker } = await convite();
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'BLOQUEADA' },
    });
    expect((await ativar(token)).statusCode).toBe(400);
    await database.empresa.update({
      where: { id: user.empresaId! },
      data: { status: 'ATIVA' },
    });
    await database.usuario.update({
      where: { id: user.id },
      data: { estado: 'BLOQUEADA' },
    });
    expect((await ativar(token)).statusCode).toBe(400);
    expect(await worker.executar()).toBe('VAZIO');
  });

  it('RLS fecha leitura e DML direto e funções administrativas rejeitam contexto ausente', async () => {
    await convite();
    for (const table of ['convites_administrador', 'convite_limites']) {
      for (const operation of [
        `SELECT * FROM public.${table}`,
        `DELETE FROM public.${table}`,
      ]) {
        await expect(runtime.query(operation)).rejects.toThrow(
          /permission denied/,
        );
      }
      const { rows } = await pool.query(
        'SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = $1',
        [table],
      );
      expect(rows[0]).toMatchObject({
        relrowsecurity: true,
        relforcerowsecurity: true,
      });
    }
    await expect(
      runtime.query(
        'SELECT public.korus_admin_criar_administrador($1::uuid, $2, $3)',
        [randomUUID(), 'Ataque', 'ataque@empresa.test'],
      ),
    ).rejects.toMatchObject({ code: 'K0403' });
  });

  it('falha de auditoria reverte onboarding e ativação sem consumir convite', async () => {
    const { user, token } = await convite();
    await pool.query(
      `CREATE FUNCTION public.korus_test_rejeitar_auditoria_convite() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha controlada'; END $$`,
    );
    await pool.query(
      `CREATE TRIGGER korus_test_rejeitar_auditoria_convite BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW EXECUTE FUNCTION public.korus_test_rejeitar_auditoria_convite()`,
    );
    try {
      expect((await ativar(token)).statusCode).toBe(500);
      expect(
        await database.usuarioCredencial.count({
          where: { usuarioId: user.id },
        }),
      ).toBe(0);
      expect(
        (
          await database.conviteAdministrador.findUniqueOrThrow({
            where: { usuarioId: user.id },
          })
        ).consumidoEm,
      ).toBeNull();
      const before = await database.empresa.count();
      const response = await app.inject({
        method: 'POST',
        url: '/super-admin/empresas',
        headers,
        payload: {
          ...cadastro,
          cnpj: '11444777000161',
          primeiraFilial: {
            ...cadastro.primeiraFilial,
            cnpj: '11444777000161',
          },
          administrador: { nome: 'Outro', email: 'outro@empresa.test' },
        },
      });
      expect(response.statusCode).toBe(500);
      expect(await database.empresa.count()).toBe(before);
    } finally {
      await pool.query(
        'DROP TRIGGER korus_test_rejeitar_auditoria_convite ON public.eventos_auditoria',
      );
      await pool.query(
        'DROP FUNCTION public.korus_test_rejeitar_auditoria_convite()',
      );
    }
    expect((await ativar(token)).statusCode).toBe(200);
  });
});
