export class StartupConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StartupConfigurationError';
  }
}
