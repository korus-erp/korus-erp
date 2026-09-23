import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function loadLocalEnv(path: URL, keys: readonly string[]): void {
  if (existsSync(path)) {
    const values = parseEnv(readFileSync(path, 'utf8'));
    for (const key of keys) {
      if (process.env[key] === undefined && values[key] !== undefined) {
        process.env[key] = values[key];
      }
    }
  }
}
