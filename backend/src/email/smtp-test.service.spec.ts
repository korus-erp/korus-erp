import { randomUUID } from 'node:crypto';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { SmtpCredentialsCipher } from './smtp-credentials.js';
import { SmtpTestService } from './smtp-test.service.js';

const context: GlobalAuthorizationContext = { scope: 'GLOBAL', perfil: 'SUPER_ADMIN', usuarioId: randomUUID(),
  state: { usuario: 'ATIVA', empresa: null, filial: null } };

afterEach(() => vi.unstubAllEnvs());

function setup() {
  vi.stubEnv('SMTP_ENCRYPTION_KEY', 'a'.repeat(64));
  vi.stubEnv('CONVITE_ACTIVATION_URL', 'http://localhost:3000/ativar');
  const cipher = new SmtpCredentialsCipher();
  const tentativaId = randomUUID();
  const repository = {
    reserveTest: vi.fn().mockResolvedValue({ tentativaId, versao: 1, dadosCifrados: cipher.encrypt({
      SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASSWORD: '', SMTP_FROM: 'teste@korus.local',
    }) }),
    finishTest: vi.fn().mockResolvedValue(undefined),
  };
  const transport = { enviar: vi.fn().mockResolvedValue(undefined) };
  const service = new SmtpTestService(repository, cipher, transport);
  return { service, repository, transport, tentativaId };
}

it('aguarda reserva auditada e aceite SMTP, registra resultado sem destinatário ou credenciais', async () => {
  const { service, repository, transport, tentativaId } = setup();
  transport.enviar.mockImplementation(async () => {
    expect(repository.reserveTest).toHaveBeenCalledWith(context, 1);
    expect(repository.finishTest).not.toHaveBeenCalled();
  });
  expect(await service.testar(context, { destinatario: 'Pessoa@empresa.test ', versao: 1 })).toEqual({ estado: 'ACEITO_SMTP' });
  expect(transport.enviar).toHaveBeenCalledWith(expect.objectContaining({ host: '127.0.0.1' }), 'Pessoa@empresa.test',
    expect.objectContaining({ subject: 'Teste de envio de e-mail do Korus' }));
  expect(repository.finishTest).toHaveBeenCalledWith(context, tentativaId, true);
});

it('não informa sucesso se SMTP falhar e não revela a resposta do provedor', async () => {
  const { service, repository, transport, tentativaId } = setup();
  transport.enviar.mockRejectedValue(new Error('credencial privada e resposta SMTP'));
  await expect(service.testar(context, { destinatario: 'teste@empresa.test', versao: 1 })).rejects.toMatchObject({
    category: 'INTERNAL', message: 'O servidor SMTP não confirmou o envio.',
  });
  expect(repository.finishTest).toHaveBeenCalledWith(context, tentativaId, false);
});

it('falha de reserva, limite ou auditoria impede envio; falha na conclusão não confirma sucesso', async () => {
  const { service, repository, transport } = setup();
  repository.reserveTest.mockRejectedValueOnce(new Error('banco indisponível'));
  await expect(service.testar(context, { destinatario: 'teste@empresa.test', versao: 1 })).rejects.toThrow();
  expect(transport.enviar).not.toHaveBeenCalled();
  repository.finishTest.mockRejectedValueOnce(new Error('auditoria indisponível'));
  await expect(service.testar(context, { destinatario: 'teste@empresa.test', versao: 1 })).rejects.toThrow();
});

it.each([
  { destinatario: 'a@b.test,c@d.test', versao: 1 }, { destinatario: 'A <a@b.test>', versao: 1 },
  { destinatario: 'a@b.test\r\nBCC: c@d.test', versao: 1 }, { destinatario: 'a@b.test', versao: 0 },
  { destinatario: 'a@b.test', versao: 1, SMTP_HOST: 'outro' },
])('rejeita entrada inválida sem reservar nem enviar: %j', async (input) => {
  const { service, repository, transport } = setup();
  await expect(service.testar(context, input)).rejects.toMatchObject({ category: 'VALIDATION' });
  expect(repository.reserveTest).not.toHaveBeenCalled(); expect(transport.enviar).not.toHaveBeenCalled();
});

it('rejeita outro perfil antes de reservar', async () => {
  const { service, repository } = setup();
  await expect(service.testar({ ...context, perfil: 'ADMINISTRADOR' } as unknown as GlobalAuthorizationContext,
    { destinatario: 'a@b.test', versao: 1 })).rejects.toMatchObject({ category: 'AUTHORIZATION' });
  expect(repository.reserveTest).not.toHaveBeenCalled();
});
