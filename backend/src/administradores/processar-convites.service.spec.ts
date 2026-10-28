import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { ProcessarConvitesService } from './processar-convites.service.js';
import { EntregaConviteFactory } from './entrega-convite.factory.js';
import type { AdministradoresRepository } from './administradores.repository.js';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';
import { SmtpCredentialsCipher } from '../email/smtp-credentials.js';

let warnings: string[] = [];

function setup() {
  const repository = {
    listar: vi.fn(), consultar: vi.fn(), consultarConvite: vi.fn(), criar: vi.fn(),
    solicitar: vi.fn(), reservarTentativa: vi.fn(), validarConvite: vi.fn(), ativar: vi.fn(),
    obterEntrega: vi.fn().mockResolvedValue(null), concluirEntrega: vi.fn().mockResolvedValue(true),
  } satisfies AdministradoresRepository;
  const entrega = { usuarioId: randomUUID(), tentativaId: randomUUID(), email: 'admin@empresa.test' };
  const email = vi.fn().mockResolvedValue(undefined);
  const configurationRepository = { read: vi.fn().mockResolvedValue(null), save: vi.fn(), reserveTest: vi.fn(), finishTest: vi.fn() };
  const factory = new EntregaConviteFactory(repository,
    new SmtpConfigurationService(configurationRepository, new SmtpCredentialsCipher()),
    { enviar: async (_config, destinatario, mensagem) => {
      const link = mensagem.text.split('\n')[2];
      await email(destinatario, link);
    } });
  const service = new ProcessarConvitesService(factory);
  return { repository, entrega, email, service };
}

beforeEach(() => {
  warnings = [];
  vi.useFakeTimers();
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  vi.stubEnv('SMTP_PORT', '1025');
  vi.stubEnv('SMTP_FROM', 'convites@korus.local');
  vi.stubEnv('SMTP_SECURE', 'false');
  vi.stubEnv('SMTP_USER', '');
  vi.stubEnv('SMTP_PASSWORD', '');
  vi.stubEnv('CONVITE_ACTIVATION_URL', 'http://localhost:3000/ativar');
  vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => { warnings.push(String(message)); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('retoma pendências ao iniciar e processa nova solicitação sem comando externo', async () => {
  const { service, repository, entrega, email } = setup();
  repository.obterEntrega.mockResolvedValueOnce(entrega);
  service.onModuleInit();
  await vi.advanceTimersByTimeAsync(0);
  expect(email).toHaveBeenCalledWith(entrega.email, expect.stringMatching(/#token=/));
  expect(repository.concluirEntrega).toHaveBeenCalledWith(entrega, true);
  repository.obterEntrega.mockResolvedValueOnce(entrega);
  service.despertar();
  await vi.advanceTimersByTimeAsync(0);
  expect(email).toHaveBeenCalledTimes(2);
  await service.onModuleDestroy();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(email).toHaveBeenCalledTimes(2);
});

it('preserva falha SMTP e retenta quando a intenção volta a ser elegível no banco', async () => {
  const { service, repository, entrega, email } = setup();
  repository.obterEntrega.mockResolvedValueOnce(entrega);
  email.mockRejectedValueOnce(new Error('segredo privado'));
  service.onModuleInit();
  await vi.advanceTimersByTimeAsync(0);
  expect(repository.concluirEntrega).toHaveBeenLastCalledWith(entrega, false);
  repository.obterEntrega.mockResolvedValueOnce(entrega);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(repository.concluirEntrega).toHaveBeenLastCalledWith(entrega, true);
  expect(warnings.some((message) => message.includes('segredo'))).toBe(false);
  await service.onModuleDestroy();
});

it('não reserva sem configuração e recupera a entrega após correção', async () => {
  const { service, repository, entrega } = setup();
  vi.stubEnv('SMTP_HOST', '');
  service.onModuleInit();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(repository.obterEntrega).not.toHaveBeenCalled();
  expect(warnings).toHaveLength(1);
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  repository.obterEntrega.mockResolvedValueOnce(entrega);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(repository.concluirEntrega).toHaveBeenCalledWith(entrega, true);
  await service.onModuleDestroy();
});

it('não sobrepõe lotes e aguarda entrega em andamento ao encerrar', async () => {
  const { service, repository, entrega, email } = setup();
  let confirmar!: () => void;
  repository.obterEntrega.mockResolvedValueOnce(entrega);
  email.mockImplementationOnce(() => new Promise<void>((resolve) => { confirmar = resolve; }));
  service.onModuleInit();
  await vi.advanceTimersByTimeAsync(0);
  service.despertar();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(repository.obterEntrega).toHaveBeenCalledTimes(1);
  let encerrado = false;
  const encerramento = service.onModuleDestroy().then(() => { encerrado = true; });
  expect(encerrado).toBe(false);
  confirmar();
  await encerramento;
  expect(repository.concluirEntrega).toHaveBeenCalledWith(entrega, true);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(repository.obterEntrega).toHaveBeenCalledTimes(1);
});
