export class AuthConfig {
  readonly origins: string[];
  readonly secure: boolean;

  constructor(environment: NodeJS.ProcessEnv = process.env) {
    this.origins = (environment.AUTH_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    for (const origin of this.origins) {
      let parsed: URL;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error(
          'AUTH_TRUSTED_ORIGINS deve conter origens HTTP/HTTPS explícitas.',
        );
      }
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.origin !== origin ||
        origin.includes('*')
      ) {
        throw new Error(
          'AUTH_TRUSTED_ORIGINS deve conter origens HTTP/HTTPS explícitas, sem caminho ou curinga.',
        );
      }
    }
    if (
      environment.AUTH_COOKIE_SECURE !== undefined &&
      !['true', 'false'].includes(environment.AUTH_COOKIE_SECURE)
    ) {
      throw new Error('AUTH_COOKIE_SECURE deve ser true ou false.');
    }
    this.secure =
      environment.NODE_ENV === 'production' ||
      environment.AUTH_COOKIE_SECURE === 'true';
    if (
      environment.NODE_ENV === 'production' &&
      (!this.origins.length ||
        this.origins.some((origin) => !origin.startsWith('https://')))
    ) {
      throw new Error(
        'Produção exige AUTH_TRUSTED_ORIGINS com origens HTTPS explícitas.',
      );
    }
  }
}
