import { SmtpTransport } from './smtp-transport.js';
import { SmtpConfig } from '../administradores/smtp.gateway.js';
import type { Socket } from 'node:net';

const mocks = vi.hoisted(() => ({ sendMail: vi.fn(), close: vi.fn(), createTransport: vi.fn<(options: { socket: Socket }) => unknown>() }));
vi.mock('nodemailer', () => ({ default: { createTransport: mocks.createTransport } }));
beforeEach(() => {
  mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail, close: mocks.close });
  vi.stubEnv('NODE_ENV', 'test');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetAllMocks(); });
const config = () => new SmtpConfig({ SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_FROM: 'teste@korus.local',
  CONVITE_ACTIVATION_URL: 'http://localhost:3000/ativar' });

it.each([['587', 'false'], ['465', 'true']])('configura a conexão cifrada na porta %s', (port, secure) => {
  const options = {
    NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', SMTP_PORT: port,
    SMTP_SECURE: secure, SMTP_FROM: 'envios@example.test',
    CONVITE_ACTIVATION_URL: 'https://app.example.test/ativar',
  };
  expect(new SmtpConfig(options)).toMatchObject({ port: Number(port), secure: secure === 'true', requireTLS: true });
  expect(() => new SmtpConfig({ ...options, SMTP_SECURE: String(secure !== 'true') })).toThrow('Configuração SMTP inválida.');
});

it('não confirma mensagem sem aceite do destinatário e fecha o transporte', async () => {
  mocks.sendMail.mockResolvedValue({ accepted: [], rejected: ['teste@empresa.test'] });
  await expect(new SmtpTransport().enviar(config(), 'teste@empresa.test', { subject: 'Teste', text: 'Teste' }))
    .rejects.toMatchObject({ category: 'INTERNAL', message: 'O servidor SMTP não confirmou o envio.' });
  expect(mocks.close).toHaveBeenCalledTimes(1);
  expect(mocks.createTransport.mock.calls[0][0].socket.destroyed).toBe(true);
});

it('encerra uma tentativa que excede trinta segundos sem serializar erros do provedor', async () => {
  vi.useFakeTimers();
  mocks.sendMail.mockReturnValue(new Promise(() => {}));
  const check = expect(new SmtpTransport().enviar(config(), 'teste@empresa.test', { subject: 'Teste', text: 'Teste' }))
    .rejects.toMatchObject({ category: 'INTERNAL', message: 'O servidor SMTP não confirmou o envio.' });
  await vi.advanceTimersByTimeAsync(30_000);
  await check;
  expect(mocks.close).toHaveBeenCalledTimes(1);
  expect(mocks.createTransport.mock.calls[0][0].socket.destroyed).toBe(true);
});
