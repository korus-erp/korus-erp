import { isPublicSmtpAddress, resolveSmtpDestination } from './smtp-destination.js';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({ lookup }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
it.each(['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '100.100.100.200',
  '::1', '::ffff:127.0.0.1', 'fe80::1', 'fc00::1', '2001:db8::1', '2002:a00:1::'])('bloqueia endereço não público %s', (host) => {
  expect(isPublicSmtpAddress(host)).toBe(false);
});
it('valida todas as respostas DNS e devolve IP fixado, sem nova resolução no transporte', async () => {
  vi.mocked(lookup).mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
  expect(await resolveSmtpDestination('smtp.example.test', 587)).toBe('8.8.8.8');
  vi.mocked(lookup).mockResolvedValue([{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]);
  await expect(resolveSmtpDestination('smtp.example.test', 587)).rejects.toMatchObject({ category: 'VALIDATION' });
});
it('restringe exceção loopback ao desenvolvimento e exige porta SMTP para destino externo', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  expect(await resolveSmtpDestination('127.0.0.1', 1025)).toBe('127.0.0.1');
  vi.stubEnv('NODE_ENV', 'production');
  await expect(resolveSmtpDestination('127.0.0.1', 587)).rejects.toMatchObject({ category: 'VALIDATION' });
  await expect(resolveSmtpDestination('8.8.8.8', 443)).rejects.toMatchObject({ category: 'VALIDATION' });
  expect(isPublicSmtpAddress('2606:4700::1')).toBe(true);
});

it('encerra resolução DNS indisponível dentro do prazo', async () => {
  vi.useFakeTimers();
  try {
    lookup.mockReturnValueOnce(new Promise(() => {}));
    const check = expect(resolveSmtpDestination('smtp.example.test', 587)).rejects.toMatchObject({ category: 'VALIDATION' });
    await vi.advanceTimersByTimeAsync(5_000);
    await check;
  } finally { vi.useRealTimers(); }
});
