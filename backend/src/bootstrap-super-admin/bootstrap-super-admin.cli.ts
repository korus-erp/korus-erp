import { createInterface, emitKeypressEvents } from 'node:readline';
import type { ReadStream, WriteStream } from 'node:tty';
import {
  BootstrapSuperAdminConfigurationError,
  BootstrapSuperAdminEmailConflictError,
  BootstrapSuperAdminValidationError,
} from './bootstrap-super-admin.errors.js';

export function resolveMigrationDatabaseUrl(
  environment: NodeJS.ProcessEnv,
): string {
  const migrationUrl = environment.MIGRATION_DATABASE_URL;
  if (!migrationUrl) throw new BootstrapSuperAdminConfigurationError();

  let parsed: URL;
  try {
    parsed = new URL(migrationUrl);
  } catch {
    throw new BootstrapSuperAdminConfigurationError();
  }

  if (
    !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
    parsed.username !== 'korus_migrator' ||
    !parsed.password ||
    !parsed.pathname ||
    parsed.pathname === '/' ||
    migrationUrl === environment.DATABASE_URL
  ) {
    throw new BootstrapSuperAdminConfigurationError();
  }

  return migrationUrl;
}

export function bootstrapErrorMessage(error: unknown): string {
  if (
    error instanceof BootstrapSuperAdminConfigurationError ||
    error instanceof BootstrapSuperAdminEmailConflictError ||
    error instanceof BootstrapSuperAdminValidationError
  ) {
    return error.message;
  }

  return 'Não foi possível provisionar o Super Admin. Nenhuma alteração parcial foi mantida.';
}

export async function readText(
  question: string,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<string> {
  const prompt = createInterface({ input, output });
  try {
    return await new Promise<string>((resolve) => {
      prompt.question(question, resolve);
    });
  } finally {
    prompt.close();
  }
}

export async function readSecret(
  question: string,
  input: ReadStream = process.stdin,
  output: WriteStream = process.stdout,
): Promise<string> {
  if (!input.isTTY || !output.isTTY || !input.setRawMode) {
    throw new BootstrapSuperAdminConfigurationError(
      'A senha deve ser informada em um terminal interativo seguro.',
    );
  }

  emitKeypressEvents(input);
  const wasRaw = input.isRaw;
  const wasPaused = input.isPaused();
  output.write(question);
  input.setRawMode(true);
  input.resume();

  return new Promise<string>((resolve, reject) => {
    let value = '';

    const finish = (result?: string, error?: Error) => {
      input.off('keypress', onKeypress);
      input.setRawMode(wasRaw);
      if (wasPaused) input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(result ?? '');
    };

    const onKeypress = (
      character: string | undefined,
      key: { ctrl?: boolean; meta?: boolean; name?: string },
    ) => {
      if (key.ctrl && key.name === 'c') {
        finish(
          undefined,
          new BootstrapSuperAdminConfigurationError('Operação cancelada.'),
        );
        return;
      }
      if (key.name === 'return' || key.name === 'enter') {
        finish(value);
        return;
      }
      if (key.name === 'backspace') {
        value = Array.from(value).slice(0, -1).join('');
        return;
      }
      if (character && !key.ctrl && !key.meta && character >= ' ') {
        value += character;
      }
    };

    input.on('keypress', onKeypress);
  });
}
