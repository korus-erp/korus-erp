import { AppConfig, DEFAULT_HTTP_PORT } from './app-config.js';

describe('AppConfig', () => {
  it('uses the development default when PORT is not defined', () => {
    expect(new AppConfig({}).port).toBe(DEFAULT_HTTP_PORT);
  });

  it('parses a valid PORT value', () => {
    expect(new AppConfig({ PORT: '4000' }).port).toBe(4000);
  });

  it.each(['', '0', '65536', '3000.5', 'abc', '  '])(
    'rejects invalid PORT value "%s"',
    (value) => {
      expect(() => new AppConfig({ PORT: value })).toThrow(
        'PORT inválida: informe um número inteiro entre 1 e 65535.',
      );
    },
  );
});
