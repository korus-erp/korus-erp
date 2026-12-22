import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Pool } from 'pg';

const target = '20261221010000_fundacao_modular';
const dir = new URL('../prisma/migrations/', import.meta.url);
const sql = (nome) =>
  readFileSync(new URL(nome + '/migration.sql', dir), 'utf8');

export async function proveModularMigration(migrationUrl) {
  const url = new URL(migrationUrl);
  if (
    url.hostname !== '127.0.0.1' ||
    url.username !== 'korus_migrator' ||
    !/^\/korus_test_[a-f0-9]+_shadow$/.test(url.pathname)
  ) {
    throw new Error('Shadow descartável obrigatório.');
  }
  const pool = new Pool({ connectionString: migrationUrl });
  const db = await pool.connect();
  try {
    for (const nome of readdirSync(dir)
      .sort()
      .filter((nome) => /^\d+_/.test(nome) && nome < target)) {
      await db.query(sql(nome));
    }

    const ativa = randomUUID(),
      bloqueada = randomUUID();
    const superAdmin = randomUUID(),
      admin = randomUUID();
    const filial = randomUUID();
    await db.query('BEGIN');
    await db.query(
      `INSERT INTO public.empresas(id, razao_social, nome_fantasia, cnpj, status, updated_at)
      VALUES ($1,'Ativa','Ativa','11222333000181','ATIVA',now()),
        ($2,'Bloqueada','Bloqueada','04252011000110','BLOQUEADA',now())`,
      [ativa, bloqueada],
    );
    await db.query(
      `INSERT INTO public.filiais(id, empresa_id, nome, cnpj, endereco, contato, ativa, updated_at)
      VALUES ($1,$2,'Matriz','11222333000181','Endereço sintético','Contato sintético',true,now()),
        ($3,$4,'Matriz','04252011000110','Endereço sintético','Contato sintético',true,now())`,
      [filial, ativa, randomUUID(), bloqueada],
    );
    await db.query(
      `INSERT INTO public.usuarios(id, nome, email, perfil, estado, habilitada, empresa_id, updated_at)
      VALUES ($1,'Super Admin','super@migration.test','SUPER_ADMIN','ATIVA',true,NULL,now()),
        ($2,'Admin','admin@migration.test','ADMINISTRADOR','ATIVA',true,$3,now())`,
      [superAdmin, admin, ativa],
    );
    await db.query(
      "INSERT INTO public.sessoes(token_hash, usuario_id) VALUES (repeat('a',64),$1)",
      [admin],
    );
    await db.query(
      `INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade,
      entidade_id, resultado, escopo, empresa_id) VALUES ($1,'USUARIO',$2,'CRIAR_EMPRESA','EMPRESA',$3,'SUCESSO','ADMINISTRATIVO',$3)`,
      [randomUUID(), superAdmin, ativa],
    );
    await db.query('COMMIT');

    const snapshot = async () =>
      (
        await db.query(`SELECT jsonb_build_object(
      'empresas', (SELECT jsonb_agg(to_jsonb(e) - 'segmento' ORDER BY id) FROM public.empresas e),
      'filiais', (SELECT jsonb_agg(f ORDER BY id) FROM public.filiais f),
      'usuarios', (SELECT jsonb_agg(u ORDER BY id) FROM public.usuarios u),
      'sessoes', (SELECT jsonb_agg(s ORDER BY token_hash) FROM public.sessoes s),
      'auditoria', (SELECT jsonb_agg(a ORDER BY id) FROM public.eventos_auditoria a)
    ) AS dados`)
      ).rows[0].dados;
    const legado = await snapshot();
    await db.query(sql(target));
    assert.deepEqual(await snapshot(), legado);

    const configuracoes = async () =>
      (
        await db.query(`SELECT c.empresa_id AS id, c.versao::text, c.atualizada_em,
      jsonb_object_agg(m.codigo, m.habilitado) AS modulos
      FROM public.empresas_configuracoes_modulares c JOIN public.empresas_modulos m USING (empresa_id)
      GROUP BY c.empresa_id ORDER BY c.empresa_id`)
      ).rows;
    const primeira = await configuracoes();
    assert.equal(primeira.length, 2);
    for (const { versao, modulos } of primeira) {
      assert.equal(versao, '1');
      assert.deepEqual(modulos, {
        CATALOGO: true,
        ESTOQUE: true,
        CLIENTES: true,
        VENDAS_CAIXA: true,
        ORDENS_SERVICO: true,
        ORCAMENTOS: false,
        ENCOMENDAS: false,
        ENTREGAS: false,
        FISCAL: false,
        WHITE_LABEL: false,
      });
    }

    await db.query('BEGIN');
    await db.query('SELECT public.korus_admin_contexto($1)', [superAdmin]);
    await db.query('SELECT public.korus_admin_alterar_modulos($1, 1, $2, $3)', [
      bloqueada,
      { ORDENS_SERVICO: false, CLIENTES: false },
      'Revisão após o backfill',
    ]);
    await db.query('COMMIT');
    const alterada = await configuracoes();
    assert.equal(alterada.find(({ id }) => id === bloqueada).versao, '2');
    await db.query('SELECT public.korus_backfill_modulos()');
    await db.query('SELECT public.korus_backfill_modulos()');
    assert.deepEqual(await configuracoes(), alterada);
    console.log(
      '[migração modular] Backfill sobre empresas, filiais, sessão e auditoria preexistentes preservados. Reexecução sem alterações.',
    );
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
}
