import { AuthConfig } from './auth.config.js';
import { cookieOptions } from './auth-http.js';

describe('configuração de autenticação', () => {
  it('não presume origens e fecha operações mutáveis sem configuração', () => {
    expect(new AuthConfig({}).origins).toEqual([]);
  });
  it.each([
    '*',
    'https://*.korus.test',
    'null',
    'https://app.test/path',
    'https://app.test/',
    'https://user:pass@app.test',
  ])('rejeita origem ambígua %s', (origin) => {
    expect(() => new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin })).toThrow();
  });
  it('produção exige origens HTTPS e sempre habilita Secure', () => {
    expect(() => new AuthConfig({ NODE_ENV: 'production' })).toThrow();
    expect(
      () =>
        new AuthConfig({
          NODE_ENV: 'production',
          AUTH_TRUSTED_ORIGINS: 'http://localhost:3001',
        }),
    ).toThrow();
    const config = new AuthConfig({
      NODE_ENV: 'production',
      AUTH_TRUSTED_ORIGINS: 'https://app.test',
      AUTH_COOKIE_SECURE: 'false',
    });
    expect(cookieOptions(config, { protocol: 'http' })).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
  });
  it('HTTPS direto ou configuração de proxy força Secure', () => {
    expect(
      cookieOptions(new AuthConfig({}), { protocol: 'https' }).secure,
    ).toBe(true);
    expect(
      cookieOptions(new AuthConfig({ AUTH_COOKIE_SECURE: 'true' }), {
        protocol: 'http',
      }).secure,
    ).toBe(true);
  });
  it('rejeita valor inválido de Secure', () => {
    expect(() => new AuthConfig({ AUTH_COOKIE_SECURE: 'yes' })).toThrow();
  });
});
