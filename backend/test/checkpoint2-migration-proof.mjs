import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Pool } from 'pg';

const directory = new URL('../prisma/migrations/', import.meta.url);
const first = '20261223020000_isolar_referencia_estoque_os';
const last = '20261223023000_redigir_autorizacao_auditoria';

export async function proveCheckpoint2Migration(connectionString) {
  const url = new URL(connectionString);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.username, 'korus_migrator');
  assert.match(url.pathname, /^\/korus_test_[a-f0-9]+_shadow$/);

  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const migrations = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const apply = (name) =>
    client.query(readFileSync(new URL(name + '/migration.sql', directory), 'utf8'));
  try {
    const { rows: [server] } = await client.query('SHOW server_version_num');
    assert.equal(Math.floor(Number(server.server_version_num) / 10000), 18);
    for (const name of migrations.filter(name => name < first)) await apply(name);

    const userId = randomUUID();
    const empresaId = randomUUID();
    await client.query('BEGIN');
    await client.query(`INSERT INTO public.empresas
      (id, razao_social, nome_fantasia, cnpj, status, updated_at)
      VALUES ($1, 'Comércio sintético', 'Comércio sintético', '11222333000181', 'ATIVA', now())`, [empresaId]);
    await client.query(`INSERT INTO public.filiais
      (id, empresa_id, nome, cnpj, endereco, contato, ativa, updated_at)
      VALUES (gen_random_uuid(), $1, 'Matriz', '11222333000181', 'Rua sintética', 'Contato sintético', true, now())`, [empresaId]);
    await client.query(`INSERT INTO public.usuarios (id, nome, email, perfil, estado, habilitada, updated_at)
      VALUES ($1, 'Super Admin sintético', 'admin@checkpoint.test', 'SUPER_ADMIN', 'ATIVA', true, now())`, [userId]);
    await client.query(`INSERT INTO public.usuario_credenciais (id, usuario_id, senha_hash)
      VALUES (gen_random_uuid(), $1, 'hash-sintetico')`, [userId]);
    await client.query("INSERT INTO public.sessoes(token_hash, usuario_id) VALUES (repeat('a', 64), $1)", [userId]);
    await client.query(`INSERT INTO public.eventos_auditoria
      (id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id)
      VALUES (gen_random_uuid(), 'USUARIO', $1, 'CRIAR_EMPRESA', 'EMPRESA', $2, 'SUCESSO', 'ADMINISTRATIVO', $2)`, [userId, empresaId]);
    await client.query('COMMIT');

    const snapshot = async () => (await client.query(`SELECT jsonb_build_object(
      'empresas', (SELECT jsonb_agg(e ORDER BY id) FROM public.empresas e),
      'filiais', (SELECT jsonb_agg(f ORDER BY id) FROM public.filiais f),
      'usuarios', (SELECT jsonb_agg(u ORDER BY id) FROM public.usuarios u),
      'credenciais', (SELECT jsonb_agg(c ORDER BY id) FROM public.usuario_credenciais c),
      'sessoes', (SELECT jsonb_agg(s ORDER BY id) FROM public.sessoes s),
      'auditoria', (SELECT jsonb_agg(a ORDER BY id) FROM public.eventos_auditoria a)
    ) AS dados`)).rows[0].dados;
    const anterior = await snapshot();
    const checkpoint = migrations.filter(name => name >= first && name <= last);
    assert.equal(checkpoint.length, 4);
    for (const name of checkpoint) await apply(name);
    assert.deepEqual(await snapshot(), anterior);
    console.log('[Checkpoint 2 incremental] Quatro migrations aplicadas sobre registros sintéticos preexistentes sem alterar os dados.');
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
}
