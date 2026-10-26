import { expect, test, vi } from 'vitest';
import { relaySmtp } from './smtp-relay';

const token = 'a'.repeat(43);
const config = { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_SECURE: false, SMTP_USER: 'admin',
  SMTP_FROM: 'convites@example.test', senhaConfigurada: true, versao: 1, origem: 'BANCO' };
test('relay exige sessão e origem e projeta resposta sem senha nem campos internos', async () => {
  const upstream = vi.fn(async () => Response.json({ ...config, SMTP_PASSWORD: 'segredo', dadosCifrados: 'interno' }));
  expect((await relaySmtp(new Request('http://localhost/api'), 'http://backend.test', upstream)).status).toBe(401);
  expect((await relaySmtp(new Request('http://localhost/api', { method: 'POST', headers: { cookie: `korus_session=${token}`, origin: 'http://outro' } }), 'http://backend.test', upstream)).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  const response = await relaySmtp(new Request('http://localhost/api', { headers: { cookie: `korus_session=${token}` } }), 'http://backend.test', upstream);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(config);
  expect(response.headers.get('cache-control')).toBe('no-store');
});
