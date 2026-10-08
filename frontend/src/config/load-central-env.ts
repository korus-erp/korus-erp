import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

type Environment = Record<string, string | undefined>;

export function loadCentralEnv(
  envFileUrl: URL,
  allowedKeys: readonly string[],
  environment: Environment = process.env,
) {
  if (!existsSync(envFileUrl)) {
    return;
  }

  const values = parseEnv(readFileSync(envFileUrl, "utf8"));

  for (const key of allowedKeys) {
    if (environment[key] === undefined && values[key] !== undefined) {
      environment[key] = values[key];
    }
  }
}
