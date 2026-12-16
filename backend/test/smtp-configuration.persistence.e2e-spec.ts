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
import { SmtpTransport } from '../src/email/smtp-transport.js';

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
  const transport = { enviar: vi.fn().mockResolvedValue(undefined) };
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
      .overrideProvider(SmtpTransport).useValue(transport)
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

  it('falha na auditoria da reserva impede envio; endpoints exigem sessão, origem e versão salva', async () => {
    const teste = `${endpoint}/teste`;
    const payload = { destinatario: 'destino@empresa.test', versao: 2 };
    expect((await app.inject({ method: 'POST', url: teste, payload, headers: { origin } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: teste, payload, headers: { cookie: first } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: teste, payload: { ...payload, versao: 1 }, headers: { origin, cookie: first } })).statusCode).toBe(409);
    await pool.query(`CREATE FUNCTION public.smtp_test_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN IF NEW.acao = 'SOLICITAR_TESTE_SMTP' THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER smtp_test_audit_failure BEFORE INSERT ON public.eventos_auditoria
        FOR EACH ROW EXECUTE FUNCTION public.smtp_test_audit_failure()`);
    try {
      expect((await app.inject({ method: 'POST', url: teste, payload, headers: { origin, cookie: first } })).statusCode).toBe(500);
      expect(transport.enviar).not.toHaveBeenCalled();
      expect((await pool.query("SELECT id FROM public.eventos_auditoria WHERE acao = 'SOLICITAR_TESTE_SMTP'")).rows).toHaveLength(0);
    } finally {
      await pool.query('DROP TRIGGER smtp_test_audit_failure ON public.eventos_auditoria; DROP FUNCTION public.smtp_test_audit_failure()');
    }
  });

  it('limita requisições concorrentes por ator, audita aceite/falha e não persiste destinatário ou resposta SMTP', async () => {
    const payload = { destinatario: 'destino-privado@empresa.test', versao: 2 };
    const send = (cookie: string) => app.inject({ method: 'POST', url: `${endpoint}/teste`, payload, headers: { origin, cookie } });
    const responses = await Promise.all([send(first), send(first)]);
    expect(responses.map((response) => response.statusCode).sort((a, b) => a - b)).toEqual([200, 429]);
    expect(responses.find((response) => response.statusCode === 200)!.json()).toEqual({ estado: 'ACEITO_SMTP' });
    expect(transport.enviar).toHaveBeenCalledTimes(1);
    transport.enviar.mockRejectedValueOnce(new Error('resposta-privada-do-provedor'));
    const failed = await send(second);
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain('resposta-privada');
    expect((await send(second)).statusCode).toBe(429);
    const events = await database.eventoAuditoria.findMany({ where: { entidade: 'TESTE_SMTP' } });
    for (const event of events) expect(event.depois).toEqual({ versao: 2 });
    expect(events.filter((event) => event.acao === 'SOLICITAR_TESTE_SMTP')).toHaveLength(2);
    expect(events.filter((event) => event.acao === 'CONCLUIR_TESTE_SMTP').map((event) => event.resultado).sort()).toEqual(['FALHA', 'SUCESSO']);
    for (const sensitive of [payload.destinatario, input.SMTP_PASSWORD, 'resposta-privada-do-provedor']) expect(JSON.stringify(events)).not.toContain(sensitive);
    // Uma nova instância de repositório não contorna limites persistidos.
    const connection = await runtime.connect();
    try {
      await connection.query('BEGIN');
      await connection.query('SELECT public.korus_admin_contexto($1::UUID)', [firstId]);
      await expect(connection.query('SELECT public.korus_admin_reservar_teste_smtp(2)')).rejects.toMatchObject({ code: 'K0429' });
    } finally { await connection.query('ROLLBACK'); connection.release(); }
  });

  it('aplica janela global independentemente do limite individual', async () => {
    const connection = await pool.connect();
    try {
      await connection.query('BEGIN');
      // Dez reservas de dois minutos atrás: fora da janela individual, dentro da global.
      await connection.query(`INSERT INTO public.eventos_auditoria(id, ocorrido_em, ator_tipo, ator_usuario_id,
        acao, entidade, entidade_id, resultado, escopo, depois)
        SELECT gen_random_uuid(), clock_timestamp() - INTERVAL '2 minutes', 'USUARIO', $1::UUID,
          'SOLICITAR_TESTE_SMTP', 'TESTE_SMTP', gen_random_uuid(), 'SOLICITADO', 'ADMINISTRATIVO', '{"versao":2}'::JSONB
        FROM generate_series(1, 10)`, [firstId]);
      // Ator sem reserva na janela individual, para verificar o limite global independentemente.
      const third = await database.usuario.create({ data: { nome: 'Super Admin limite', email: 'smtp-global@korus.test',
        perfil: 'SUPER_ADMIN', estado: 'ATIVA', habilitada: true } });
      await connection.query('SELECT public.korus_admin_contexto($1::UUID)', [third.id]);
      await expect(connection.query('SELECT public.korus_admin_reservar_teste_smtp(2)')).rejects.toMatchObject({ code: 'K0429' });
    } finally { await connection.query('ROLLBACK'); connection.release(); }
  });

  it('permite outra tentativa após um minuto e não permite concluir a tentativa de outro ator', async () => {
    const connection = await pool.connect();
    try {
      const third = await database.usuario.findUniqueOrThrow({ where: { email: 'smtp-global@korus.test' } });
      await connection.query('BEGIN');
      await connection.query(`INSERT INTO public.eventos_auditoria(id, ocorrido_em, ator_tipo, ator_usuario_id,
        acao, entidade, entidade_id, resultado, escopo, depois)
        VALUES (gen_random_uuid(), clock_timestamp() - INTERVAL '61 seconds', 'USUARIO', $1::UUID,
          'SOLICITAR_TESTE_SMTP', 'TESTE_SMTP', gen_random_uuid(), 'SOLICITADO', 'ADMINISTRATIVO', '{"versao":2}'::JSONB)`, [third.id]);
      await connection.query('SELECT public.korus_admin_contexto($1::UUID)', [third.id]);
      const reservation = await connection.query<{ dados: { tentativaId: string } }>('SELECT public.korus_admin_reservar_teste_smtp(2) AS dados');
      expect(reservation.rows[0].dados.tentativaId).toMatch(/^[0-9a-f-]{36}$/);
      await connection.query('SELECT public.korus_admin_contexto($1::UUID)', [firstId]);
      await expect(connection.query('SELECT public.korus_admin_concluir_teste_smtp($1::UUID, true)',
        [reservation.rows[0].dados.tentativaId])).rejects.toMatchObject({ code: 'K0403' });
    } finally { await connection.query('ROLLBACK'); connection.release(); }
  });
});
