import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { Pool } from 'pg';

const backendDirectory = fileURLToPath(new URL('..', import.meta.url));
const repositoryDirectory = fileURLToPath(new URL('../..', import.meta.url));
const vitestCli = fileURLToPath(
  new URL('../node_modules/vitest/vitest.mjs', import.meta.url),
);
const regressionTestName =
  'isola leituras dos tenants A e B mesmo sem filtro explícito';
const smoke = [
  {
    argumento: '--orcamentos-browser-smoke', nome: 'orcamentos', variavel: 'KORUS_BROWSER_ORCAMENTOS',
    teste: 'reabre orçamento com outro vendedor em desktop e mobile', arquivo: './test/catalogo-bff.persistence.e2e-spec.mjs',
  },
  {
    argumento: '--clientes-browser-smoke', nome: 'clientes', variavel: 'KORUS_BROWSER_CLIENTES',
    teste: 'captura a listagem de Clientes em desktop e mobile', arquivo: './test/catalogo-bff.persistence.e2e-spec.mjs',
  },
  {
    argumento: '--white-label-browser-smoke', nome: 'white-label', variavel: 'KORUS_BROWSER_WHITE_LABEL',
    teste: 'valida White-label publicado em desktop e mobile com mídia real', arquivo: './test/white-label-browser.persistence.e2e-spec.mjs',
  },
].find(({ argumento }) => process.argv.includes(argumento));
const suffix = randomBytes(6).toString('hex');
const projectName = `korus-issue7-${suffix}`;
const databaseName = `korus_test_${suffix}`;
const adminPassword = randomBytes(24).toString('hex');
const migratorPassword = randomBytes(24).toString('hex');
const runtimePassword = randomBytes(24).toString('hex');
const composeEnvironment = {
  ...process.env,
  POSTGRES_USER: 'korus_test_admin',
  POSTGRES_PASSWORD: adminPassword,
  POSTGRES_DB: databaseName,
  POSTGRES_PORT: '0',
  KORUS_MIGRATOR_PASSWORD: migratorPassword,
  KORUS_RUNTIME_PASSWORD: runtimePassword,
  KORUS_SHADOW_DB: `${databaseName}_shadow`,
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repositoryDirectory,
    env: composeEnvironment,
    encoding: 'utf8',
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function runCompose(args, options = {}) {
  return run(
    'docker',
    ['compose', '--project-name', projectName, ...args],
    options,
  );
}

function requireSuccess(result, action) {
  if (result.status !== 0) {
    throw new Error(
      `${action} falhou com código ${result.status ?? 'desconhecido'}.`,
    );
  }
}

function ambiente() {
  console.log(`[isolado] Node ${process.version} (${process.platform}/${process.arch}).`);
  const engine = run('docker', ['version', '--format', 'cliente {{.Client.Version}}, engine {{.Server.Version}}']);
  requireSuccess(engine, 'O acesso ao Docker Engine');
  const compose = runCompose(['version', '--short']);
  requireSuccess(compose, 'A verificação do Docker Compose');
  console.log(`[isolado] Docker ${engine.stdout.trim()}, Compose ${compose.stdout.trim()}.`);
}

function configuracaoR2Teste() {
  const arquivo = join(repositoryDirectory, '.env');
  const valores = {
    ...(existsSync(arquivo) ? parseEnv(readFileSync(arquivo, 'utf8')) : {}),
    ...process.env,
  };
  const chaves = [
    'WHITE_LABEL_R2_ENDPOINT', 'WHITE_LABEL_R2_BUCKET',
    'WHITE_LABEL_R2_ACCESS_KEY_ID', 'WHITE_LABEL_R2_SECRET_ACCESS_KEY',
  ];
  const bucketConfirmado = process.env.KORUS_WHITE_LABEL_TEST_R2_BUCKET;
  if (!bucketConfirmado || valores.WHITE_LABEL_R2_BUCKET !== bucketConfirmado ||
      chaves.some((chave) => !valores[chave]?.trim())) {
    throw new Error('Configure o R2 de White-label e confirme o bucket privado de teste em KORUS_WHITE_LABEL_TEST_R2_BUCKET.');
  }
  if (valores.OS_STORAGE_BUCKET === bucketConfirmado ||
      valores.OS_STORAGE_ACCESS_KEY_ID === valores.WHITE_LABEL_R2_ACCESS_KEY_ID) {
    throw new Error('Use bucket e credencial próprios de White-label, separados dos anexos de OS.');
  }
  return Object.fromEntries(chaves.map((chave) => [chave, valores[chave]]));
}

async function origemBrowser() {
  const server = createServer();
  await new Promise((aceitar, rejeitar) => {
    server.once('error', rejeitar);
    server.listen(0, 'localhost', aceitar);
  });
  const { port } = server.address();
  await new Promise((aceitar, rejeitar) => {
    server.close((erro) => erro ? rejeitar(erro) : aceitar());
  });
  return `http://localhost:${port}`;
}

// Compose's socket healthcheck can succeed during the temporary init server.
// Wait for the published TCP port and the restricted runtime role to work.
async function waitForRuntime(connectionString) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const probe = new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 1000,
    });
    try {
      await probe.query('SELECT 1');
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    } finally {
      await probe.end();
    }
  }
  throw new Error(
    'PostgreSQL descartável não disponibilizou a conexão de runtime.',
  );
}

function runVitest(
  testEnvironment,
  cleanDatabase,
  testName,
  outputFile,
  testFile,
) {
  const args = [
    vitestCli,
    'run',
    '--config',
    cleanDatabase
      ? './vitest.config.persistence-clean.ts'
      : './vitest.config.persistence.ts',
  ];
  if (testName) {
    args.push(testFile ?? './test/rls.persistence.e2e-spec.ts', '-t', testName);
  }
  if (!testName) {
    const file = process.argv.find((arg) => arg.startsWith('--test-file='));
    const name = process.argv.find((arg) => arg.startsWith('--test-name='));
    if (file) args.push(file.slice('--test-file='.length));
    if (name) args.push('-t', name.slice('--test-name='.length));
  }
  if (outputFile) {
    args.push('--reporter=json', `--outputFile=${outputFile}`);
  }
  return spawnSync(process.execPath, args, {
    cwd: backendDirectory,
    env: testEnvironment,
    stdio: 'inherit',
  });
}

async function setFiliaisRlsEnabled(migrationUrl, enabled) {
  const pool = new Pool({ connectionString: migrationUrl, max: 1 });
  try {
    await pool.query(
      `ALTER TABLE "filiais" ${enabled ? 'ENABLE' : 'DISABLE'} ROW LEVEL SECURITY`,
    );
  } finally {
    await pool.end();
  }
}

async function proveRegressionSensitivity(testEnvironment, migrationUrl) {
  const reportFile = join(tmpdir(), `korus-issue7-${suffix}.json`);
  console.log(
    '\n[regressão] Desabilitando o RLS de filiais no banco descartável.',
  );
  await setFiliaisRlsEnabled(migrationUrl, false);
  try {
    const unprotected = runVitest(
      testEnvironment,
      false,
      regressionTestName,
      reportFile,
    );
    if (unprotected.status !== 1 || !existsSync(reportFile)) {
      throw new Error(
        'A execução mutada não produziu o relatório de falha esperado.',
      );
    }

    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    const failedAssertions = (report.testResults ?? [])
      .flatMap((testResult) => testResult.assertionResults ?? [])
      .filter((assertion) => assertion.status === 'failed');
    if (
      report.numFailedTests !== 1 ||
      failedAssertions.length !== 1 ||
      failedAssertions[0]?.title !== regressionTestName
    ) {
      throw new Error(
        'A falha observada não correspondeu ao cenário de isolamento mutado.',
      );
    }
    console.log(
      '[regressão] Falha esperada detectada; a proteção será restaurada.',
    );
  } finally {
    if (existsSync(reportFile)) unlinkSync(reportFile);
    await setFiliaisRlsEnabled(migrationUrl, true);
  }

  const restored = runVitest(testEnvironment, false, regressionTestName);
  requireSuccess(restored, 'A confirmação após restaurar o RLS');
}

async function proveOsRegressionSensitivity(testEnvironment, migrationUrl) {
  const reportFile = join(tmpdir(), `korus-os-${suffix}.json`);
  const pool = new Pool({ connectionString: migrationUrl, max: 1 });
  const name =
    'SQL adversarial: COMMIT sem checklist reverte recepção completa';
  const file = './test/ordens-servico.persistence.e2e-spec.ts';
  const { rows } = await pool.query(
    "SELECT pg_get_functiondef('public.korus_os_conferir_agregado(uuid)'::regprocedure) AS definition",
  );
  try {
    console.log(
      '[OS regressão] Removendo somente o validador de agregado no banco descartável.',
    );
    await pool.query(`CREATE OR REPLACE FUNCTION public.korus_os_conferir_agregado(os_uuid UUID) RETURNS VOID
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN RETURN; END $$`);
    const mutated = runVitest(testEnvironment, false, name, reportFile, file);
    if (mutated.status !== 1 || !existsSync(reportFile))
      throw new Error('Mutação OS não produziu falha esperada.');
    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    const failed = (report.testResults ?? [])
      .flatMap((r) => r.assertionResults ?? [])
      .filter((a) => a.status === 'failed');
    if (
      report.numFailedTests !== 1 ||
      failed.length !== 1 ||
      failed[0].title !== name
    )
      throw new Error('Falha não corresponde à invariante de agregado.');
    console.log(
      '[OS regressão] Teste detectou a remoção; restaurando proteção.',
    );
  } finally {
    await pool.query(rows[0].definition);
    await pool.end();
    if (existsSync(reportFile)) unlinkSync(reportFile);
  }
  requireSuccess(
    runVitest(testEnvironment, false, name, undefined, file),
    'A confirmação da proteção OS restaurada',
  );
}

let containerStarted = false;
let composeIniciado = false;
try {
  const storageTeste = smoke?.nome === 'white-label' ? configuracaoR2Teste() : {};
  ambiente();
  composeIniciado = true;
  console.log(`[isolado] Iniciando PostgreSQL descartável (${projectName}).`);
  const up = runCompose(['up', '-d', '--wait', 'postgres'], {
    stdio: 'inherit',
  });
  requireSuccess(up, 'A inicialização do PostgreSQL descartável');
  containerStarted = true;

  const portResult = runCompose(['port', 'postgres', '5432']);
  requireSuccess(portResult, 'A descoberta da porta do PostgreSQL');
  const portMatch = portResult.stdout.trim().match(/:(\d+)$/);
  if (!portMatch) {
    throw new Error(
      'Não foi possível identificar a porta publicada pelo Docker.',
    );
  }

  const port = portMatch[1];
  const runtimeUrl = `postgresql://korus_runtime:${runtimePassword}@127.0.0.1:${port}/${databaseName}`;
  const migrationUrl = `postgresql://korus_migrator:${migratorPassword}@127.0.0.1:${port}/${databaseName}`;
  const testEnvironment = {
    ...process.env,
    ...storageTeste,
    TEST_DATABASE_URL: runtimeUrl,
    TEST_MIGRATION_DATABASE_URL: migrationUrl,
  };

  await waitForRuntime(runtimeUrl);
  if (process.argv.includes('--vendas-migration-proof')) {
    const { proveVendasMigration } =
      await import('./vendas-migration-proof.mjs');
    const shadowUrl = new URL(migrationUrl);
    shadowUrl.pathname = `/${databaseName}_shadow`;
    const adminSql = (database, input) => {
      const result = runCompose(
        [
          'exec',
          '-T',
          'postgres',
          'psql',
          '-U',
          'korus_test_admin',
          '-d',
          database,
          '-v',
          'ON_ERROR_STOP=1',
        ],
        { input },
      );
      requireSuccess(result, 'O preparo administrativo da prova incremental');
    };
    // Somente o cluster descartável deste runner. O papel ainda não tem policies ou objetos.
    for (const database of [databaseName, `${databaseName}_shadow`]) {
      adminSql(
        database,
        'REVOKE ALL ON SCHEMA public FROM korus_vendas_expiracao;',
      );
    }
    adminSql(databaseName, 'DROP ROLE korus_vendas_expiracao;');
    const provisionamento = readFileSync(
      join(
        repositoryDirectory,
        'docker/postgres/provision-vendas-expiracao-role.sql',
      ),
      'utf8',
    );
    await proveVendasMigration(shadowUrl.toString(), async () => {
      for (const database of [databaseName, `${databaseName}_shadow`])
        adminSql(database, provisionamento);
    });
  }
  // Credencial efêmera e sem privilégios comerciais, somente no cluster descartável.
  const senhaTecnica = randomBytes(24).toString('hex');
  const provisionamento = readFileSync(
    join(repositoryDirectory, 'docker/postgres/provision-vendas-expiracao-role.sql'),
    'utf8',
  );
  for (const etapa of ['provisionamento', 'reaplicação']) {
    const tecnico = runCompose(
      ['exec', '-T', '-e', `KORUS_VENDAS_EXPIRACAO_PASSWORD=${senhaTecnica}`,
        'postgres', 'psql', '-U', 'korus_test_admin', '-d', databaseName, '-v', 'ON_ERROR_STOP=1'],
      { input: provisionamento },
    );
    if (tecnico.status !== 0) console.error(tecnico.stderr);
    requireSuccess(tecnico, `A etapa de ${etapa} do papel técnico descartável`);
  }
  testEnvironment.TEST_VENDAS_EXPIRACAO_URL = `postgresql://korus_vendas_expiracao_login:${senhaTecnica}@127.0.0.1:${port}/${databaseName}`;
  if (process.argv.includes('--checkpoint2-migration-proof')) {
    if (process.argv.includes('--os-migration-proof') || process.argv.includes('--modulos-migration-proof') || process.argv.includes('--vendas-migration-proof')) {
      throw new Error('Execute a prova do Checkpoint 2 separadamente no shadow descartável.');
    }
    const { proveCheckpoint2Migration } = await import('./checkpoint2-migration-proof.mjs');
    const shadowUrl = new URL(migrationUrl);
    shadowUrl.pathname = `/${databaseName}_shadow`;
    await proveCheckpoint2Migration(shadowUrl.toString());
  }
  if (process.argv.includes('--os-migration-proof') && process.argv.includes('--modulos-migration-proof')) {
    throw new Error('Execute as provas de migração separadamente no shadow descartável.');
  }
  if (process.argv.includes('--os-migration-proof')) {
    const { proveOsMigration } = await import('./os-migration-proof.mjs');
    const shadowUrl = new URL(migrationUrl);
    shadowUrl.pathname = `/${databaseName}_shadow`;
    await proveOsMigration(shadowUrl.toString());
  }
  if (process.argv.includes('--modulos-migration-proof')) {
    const { proveModularMigration } = await import('./modulos-migration-proof.mjs');
    const shadowUrl = new URL(migrationUrl);
    shadowUrl.pathname = `/${databaseName}_shadow`;
    await proveModularMigration(shadowUrl.toString());
  }
  if (smoke) {
    testEnvironment[smoke.variavel] = '1';
    testEnvironment.KORUS_BROWSER_ORIGIN = await origemBrowser();
    testEnvironment.KORUS_BROWSER_CAPTURES_DIR = resolve(
      process.env.KORUS_BROWSER_OUTPUT_DIR ?? tmpdir(),
      `korus-${smoke.nome}-${suffix}`,
    );
    testEnvironment.BFF_PROXY_SECRET = randomBytes(32).toString('hex');
  }
  const baseline = smoke
    ? runVitest(testEnvironment, true, smoke.teste, undefined, smoke.arquivo)
    : runVitest(testEnvironment, true);
  requireSuccess(baseline, 'A suíte de persistência em banco limpo');
  if (smoke) {
    console.log(
      `[smoke] Desktop 1440×1000 e mobile 390×850 verificados. Capturas sintéticas em ${testEnvironment.KORUS_BROWSER_CAPTURES_DIR}`,
    );
  }

  if (process.argv.includes('--os-regression-proof')) {
    await proveOsRegressionSensitivity(testEnvironment, migrationUrl);
  }

  if (process.argv.includes('--regression-proof')) {
    await proveRegressionSensitivity(testEnvironment, migrationUrl);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  if (containerStarted) {
    console.log(`\n[isolado] Removendo contêiner e volume (${projectName}).`);
  }
  if (composeIniciado) {
    const down = runCompose(['down', '--volumes', '--remove-orphans'], {
      stdio: 'inherit',
    });
    if (down.status !== 0) {
      console.error('A limpeza do PostgreSQL descartável falhou.');
      process.exitCode = 1;
    }
  }
}
