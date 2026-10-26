import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { ProcessarConvitesService } from '../src/administradores/processar-convites.service.js';
import { SmtpConfigurationService } from '../src/email/smtp-configuration.service.js';

const origin = 'http://localhost:3000';
const endpoint = '/super-admin/configuracao-smtp';
const password = 'senha-teste-admin123';
const input = { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_SECURE: false, SMTP_USER: 'smtp-user',
  SMTP_PASSWORD: 'smtp-secret-integration', SMTP_FROM: 'convites@korus.local', versao: 0 };

describe('configuração SMTP em PostgreSQL descartável', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtime: Pool;
  let first: string;
  let second: string;
  let firstId: string;
  let secondId: string;
  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL || !process.env.TEST_MIGRATION_DATABASE_URL) throw new Error('Banco descartável obrigatório.');
    vi.stubEnv('SMTP_ENCRYPTION_KEY', 'c'.repeat(64));
    vi.stubEnv('CONVITE_ACTIVATION_URL', 'http://localhost:3000/ativar');
    pool = new Pool({ connectionString: process.env.TEST_MIGRATION_DATABASE_URL });
    runtime = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    await pool.query('TRUNCATE public.configuracao_smtp');
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig).useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig).useValue(config)
      .overrideProvider(ProcessarConvitesService).useValue({ despertar() {} })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
    await configureAuthHttp(app, config);
    await app.init();
    async function account(email: string) {
      const usuario = await database.usuario.create({ data: { nome: 'Super Admin SMTP', email, perfil: 'SUPER_ADMIN',
        estado: 'ATIVA', habilitada: true, credencial: { create: { senhaHash: await criarHashDeSenha(password) } } } });
      const response = await app.inject({ method: 'POST', url: '/auth/login', headers: { origin }, payload: { email, senha: password } });
      expect(response.statusCode).toBe(200);
      const cookie = response.cookies.find((item) => item.name === 'korus_session');
      if (!cookie) throw new Error('Sessão obrigatória.');
      return { id: usuario.id, cookie: `korus_session=${cookie.value}` };
    }
    const a = await account('smtp-first@korus.test'); first = a.cookie; firstId = a.id;
    const b = await account('smtp-second@korus.test'); second = b.cookie; secondId = b.id;
  });
  afterAll(async () => {
    await pool?.query('TRUNCATE public.configuracao_smtp');
    await app?.close(); await database?.$disconnect(); await pool?.end(); await runtime?.end();
    vi.unstubAllEnvs();
  });

  it('exige autenticação e CSRF, permite dois Super Admins e aplica mudanças em execução', async () => {
    expect((await app.inject({ method: 'GET', url: endpoint })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: endpoint, headers: { cookie: first }, payload: input })).statusCode).toBe(403);
    const initial = await app.inject({ method: 'GET', url: endpoint, headers: { cookie: first } });
    expect(initial.statusCode).toBe(200);
    const save = await app.inject({ method: 'POST', url: endpoint, headers: { origin, cookie: first }, payload: input });
    expect(save.statusCode).toBe(200);
    expect(save.json()).toMatchObject({ versao: 1, origem: 'BANCO', senhaConfigurada: true });
    expect(save.body).not.toContain(input.SMTP_PASSWORD);
    expect(save.json()).not.toHaveProperty('SMTP_PASSWORD');
    const { SMTP_PASSWORD: _secret, ...update } = input;
    const changed = await app.inject({ method: 'POST', url: endpoint, headers: { origin, cookie: second },
      payload: { ...update, SMTP_FROM: 'novo@korus.local', versao: 1 } });
    expect(changed.statusCode).toBe(200);
    expect((await app.get(SmtpConfigurationService).paraEnvio()).from).toBe('novo@korus.local');
    expect((await app.get(SmtpConfigurationService).paraEnvio()).auth?.pass).toBe(input.SMTP_PASSWORD);
    expect((await app.inject({ method: 'POST', url: endpoint, headers: { origin, cookie: first }, payload: input })).statusCode).toBe(409);
    const stored = await pool.query<{ dados_cifrados: string }>('SELECT dados_cifrados FROM public.configuracao_smtp');
    expect(stored.rows).toHaveLength(1);
    for (const value of [input.SMTP_HOST, input.SMTP_USER, input.SMTP_PASSWORD, input.SMTP_FROM]) expect(stored.rows[0].dados_cifrados).not.toContain(value);
    const audit = await database.eventoAuditoria.findMany({ where: { acao: 'ALTERAR_CONFIGURACAO_SMTP' } });
    expect(audit.map((event) => event.atorUsuarioId)).toEqual(expect.arrayContaining([firstId, secondId]));
    expect(JSON.stringify(audit)).not.toContain(input.SMTP_PASSWORD);
  });

  it('nega leitura e escrita direta ao runtime e força RLS', async () => {
    await expect(runtime.query('SELECT * FROM public.configuracao_smtp')).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('DELETE FROM public.configuracao_smtp')).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('SELECT public.korus_admin_salvar_smtp($1, 2)', ['ciphertext'])).rejects.toMatchObject({ code: 'K0403' });
    const result = await pool.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.configuracao_smtp'::regclass");
    expect(result.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('falha de auditoria reverte a alteração da configuração', async () => {
    await pool.query(`CREATE FUNCTION public.smtp_audit_test_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN IF NEW.acao = 'ALTERAR_CONFIGURACAO_SMTP' THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER smtp_audit_test_failure BEFORE INSERT ON public.eventos_auditoria
        FOR EACH ROW EXECUTE FUNCTION public.smtp_audit_test_failure()`);
    try {
      const response = await app.inject({ method: 'POST', url: endpoint, headers: { origin, cookie: second },
        payload: { ...input, versao: 2, SMTP_FROM: 'rollback@korus.local' } });
      expect(response.statusCode).toBe(500);
      expect((await app.get(SmtpConfigurationService).paraEnvio()).from).toBe('novo@korus.local');
    } finally {
      await pool.query('DROP TRIGGER smtp_audit_test_failure ON public.eventos_auditoria; DROP FUNCTION public.smtp_audit_test_failure()');
    }
  });
});
