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

test('teste encaminha apenas destinatário/versão, exige CSRF e não expõe detalhes do SMTP', async () => {
  const makeRequest = (body: unknown, origin = 'http://localhost') => new Request('http://localhost/api/super-admin/configuracao-smtp/teste', {
    method: 'POST', headers: { cookie: `korus_session=${token}`, origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const upstream = vi.fn<typeof fetch>(async () => Response.json({ estado: 'ACEITO_SMTP', SMTP_PASSWORD: 'segredo', resposta: 'interno' }));
  const input = { destinatario: 'teste@empresa.test', versao: 1 };
  expect((await relaySmtp(makeRequest(input, 'http://outro'), 'http://backend.test', upstream, 'teste')).status).toBe(403);
  expect((await relaySmtp(makeRequest({ ...input, SMTP_PASSWORD: 'segredo' }), 'http://backend.test', upstream, 'teste')).status).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
  const result = await relaySmtp(makeRequest(input), 'http://backend.test', upstream, 'teste');
  expect(await result.json()).toEqual({ estado: 'ACEITO_SMTP' });
  expect(String(upstream.mock.calls[0]?.[0])).toBe('http://backend.test/super-admin/configuracao-smtp/teste');
  const limited = vi.fn(async () => new Response(null, { status: 429 }));
  expect((await relaySmtp(makeRequest(input), 'http://backend.test', limited, 'teste')).status).toBe(429);
});
