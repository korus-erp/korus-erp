import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadLocalEnv } from './load-local-env.js';

describe('loadLocalEnv', () => {
  const key = 'KORUS_LOCAL_ENV_TEST';

  it('loads an existing file without replacing a process variable', () => {
    const directory = mkdtempSync(join(tmpdir(), 'korus-env-'));
    const filename = join(directory, '.env');
    const previous = process.env[key];
    const excludedKey = 'KORUS_LOCAL_ENV_EXCLUDED';
    const previousExcluded = process.env[excludedKey];

    try {
      writeFileSync(
        filename,
        `${key}=from-file\n${excludedKey}=must-not-load\n`,
      );
      delete process.env[key];
      delete process.env[excludedKey];
      loadLocalEnv(pathToFileURL(filename), [key]);
      expect(process.env[key]).toBe('from-file');
      expect(process.env[excludedKey]).toBeUndefined();

      process.env[key] = 'from-process';
      loadLocalEnv(pathToFileURL(filename), [key]);
      expect(process.env[key]).toBe('from-process');
    } finally {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
      if (previousExcluded === undefined) delete process.env[excludedKey];
      else process.env[excludedKey] = previousExcluded;
      unlinkSync(filename);
      rmdirSync(directory);
    }
  });

  it('does nothing when the file does not exist', () => {
    expect(() =>
      loadLocalEnv(pathToFileURL(join(tmpdir(), 'korus-missing-env-file')), [key]),
    ).not.toThrow();
  });
});
