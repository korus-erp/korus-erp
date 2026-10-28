import { randomUUID } from 'node:crypto';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { SmtpConfigurationService } from './smtp-configuration.service.js';
import { SmtpCredentialsCipher } from './smtp-credentials.js';
import type { StoredSmtp } from './smtp-configuration.repository.js';

const context: GlobalAuthorizationContext = { scope: 'GLOBAL', perfil: 'SUPER_ADMIN', usuarioId: randomUUID(),
  state: { usuario: 'ATIVA', empresa: null, filial: null } };
const credentials = { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_SECURE: 'false', SMTP_USER: 'smtp-admin',
  SMTP_PASSWORD: 'private-smtp-password', SMTP_FROM: 'convites@korus.local' };
const input = { ...credentials, SMTP_SECURE: false, versao: 0 };
beforeEach(() => {
  vi.stubEnv('SMTP_ENCRYPTION_KEY', 'a'.repeat(64));
  vi.stubEnv('SMTP_ENCRYPTION_PREVIOUS_KEY', '');
  vi.stubEnv('CONVITE_ACTIVATION_URL', 'http://localhost:3000/ativar');
  for (const [key, value] of Object.entries(credentials)) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

function setup() {
  let stored: StoredSmtp | null = null;
  const repository = {
    reserveTest: vi.fn(), finishTest: vi.fn(),
    read: vi.fn(async () => stored),
    save: vi.fn(async (_context: GlobalAuthorizationContext, dadosCifrados: string, versao: number) => {
      stored = { dadosCifrados, versao: versao + 1 }; return versao + 1;
    }),
  };
  return { repository, service: new SmtpConfigurationService(repository, new SmtpCredentialsCipher()), stored: () => stored };
}

it('cifra os seis campos com nonce único e detecta adulteração e chave incorreta', () => {
  const cipher = new SmtpCredentialsCipher();
  const encrypted = cipher.encrypt(credentials);
  expect(encrypted).not.toBe(cipher.encrypt(credentials));
  for (const value of Object.values(credentials)) expect(encrypted).not.toContain(value);
  expect(cipher.decrypt(encrypted)).toEqual(credentials);
  const modified = JSON.parse(encrypted) as { tag: string };
  modified.tag = Buffer.alloc(16).toString('base64');
  expect(() => cipher.decrypt(JSON.stringify(modified))).toThrow('indisponível');
  vi.stubEnv('SMTP_ENCRYPTION_KEY', 'b'.repeat(64));
  expect(() => cipher.decrypt(encrypted)).toThrow('indisponível');
});

it('migra do ambiente ao salvar, não devolve senha e usa nova configuração em execução', async () => {
  const { repository, service, stored } = setup();
  expect(await service.consultar(context)).toMatchObject({ origem: 'AMBIENTE', versao: 0, senhaConfigurada: true });
  const result = await service.salvar(context, input);
  expect(result).toMatchObject({ origem: 'BANCO', versao: 1, senhaConfigurada: true });
  expect(result).not.toHaveProperty('SMTP_PASSWORD');
  expect(stored()?.dadosCifrados).not.toContain(credentials.SMTP_PASSWORD);
  expect(repository.save).toHaveBeenCalledWith(context, expect.any(String), 0);
  const { SMTP_PASSWORD: _password, ...withoutPassword } = input;
  await service.salvar({ ...context, usuarioId: randomUUID() }, { ...withoutPassword, versao: 1, SMTP_FROM: 'novo@korus.local' });
  vi.stubEnv('SMTP_FROM', 'antigo@korus.local');
  expect((await service.paraEnvio()).from).toBe('novo@korus.local');
  expect((await service.paraEnvio()).auth?.pass).toBe(credentials.SMTP_PASSWORD);
  await expect(service.salvar(context, input)).rejects.toMatchObject({ category: 'CONFLICT' });
});

it('preserva os defaults históricos de porta e TLS quando as variáveis não existem', async () => {
  vi.stubEnv('SMTP_PORT', undefined);
  vi.stubEnv('SMTP_SECURE', undefined);
  const { service } = setup();
  expect((await service.paraEnvio()).port).toBe(587);
  expect((await service.paraEnvio()).secure).toBe(false);
});

it('permite remoção explícita da autenticação e não salva sem chave válida', async () => {
  const { service, repository } = setup();
  await service.salvar(context, { ...input, SMTP_USER: '', SMTP_PASSWORD: '' });
  expect((await service.paraEnvio()).auth).toBeUndefined();
  vi.stubEnv('SMTP_ENCRYPTION_KEY', '');
  await expect(service.consultar(context)).rejects.toMatchObject({ category: 'INTERNAL' });
  await expect(service.salvar(context, { ...input, versao: 1 })).rejects.toMatchObject({ category: 'INTERNAL' });
  expect(repository.save).toHaveBeenCalledTimes(1);
});

it('nega outros perfis e contas bloqueadas antes de ler credenciais', async () => {
  const { service, repository } = setup();
  for (const invalid of [ { ...context, perfil: 'ADMINISTRADOR' },
    { ...context, state: { ...context.state, usuario: 'BLOQUEADA' } } ]) {
    await expect(service.consultar(invalid as GlobalAuthorizationContext)).rejects.toMatchObject({ category: 'AUTHORIZATION' });
    await expect(service.salvar(invalid as GlobalAuthorizationContext, input)).rejects.toMatchObject({ category: 'AUTHORIZATION' });
  }
  expect(repository.read).not.toHaveBeenCalled();
  expect(repository.save).not.toHaveBeenCalled();
});

it('permite rotação com chave anterior, recifra ao salvar e mantém rollback da configuração no painel', async () => {
  const { service, stored } = setup();
  await service.salvar(context, input);
  const old = stored()!.dadosCifrados;
  vi.stubEnv('SMTP_ENCRYPTION_KEY', 'b'.repeat(64));
  vi.stubEnv('SMTP_ENCRYPTION_PREVIOUS_KEY', 'a'.repeat(64));
  expect((await service.paraEnvio()).auth?.pass).toBe(credentials.SMTP_PASSWORD);
  const { SMTP_PASSWORD: _password, ...update } = input;
  await service.salvar(context, { ...update, versao: 1 });
  expect(stored()!.dadosCifrados).not.toBe(old);
  vi.stubEnv('SMTP_ENCRYPTION_PREVIOUS_KEY', '');
  expect((await service.paraEnvio()).auth?.pass).toBe(credentials.SMTP_PASSWORD);
});

it.each([
  { SMTP_HOST: 'http://localhost' }, { SMTP_HOST: '169.254.169.254', SMTP_PORT: '587' },
  { SMTP_PORT: '80', SMTP_HOST: '8.8.8.8' }, { SMTP_USER: 'injetar\r\n' },
  { SMTP_PORT: '0' }, { SMTP_SECURE: 'false' }, { SMTP_PASSWORD: null }, { versao: -1 }, { extra: 'campo' },
])('rejeita configuração inválida %j sem persistir', async (patch) => {
  const { service, repository } = setup();
  await expect(service.salvar(context, { ...input, ...patch })).rejects.toMatchObject({ category: 'VALIDATION' });
  expect(repository.save).not.toHaveBeenCalled();
});
