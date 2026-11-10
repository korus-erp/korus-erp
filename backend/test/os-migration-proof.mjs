import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import {
  inserirRecepcaoSql,
  inserirPropostaSql,
  inserirAuditoriaSql,
} from './os-sql.fixture.ts';

// Executado somente no shadow descartável criado pelo runner, antes do deploy
// no banco principal vazio. Migrações e fixtures são confirmadas de verdade.
export async function proveOsMigration(migrationUrl) {
  const url = new URL(migrationUrl);
  if (
    url.hostname !== '127.0.0.1' ||
    !/^\/korus_test_[a-f0-9]+_shadow$/.test(url.pathname)
  )
    throw new Error('Shadow descartável obrigatório.');
  const pool = new Pool({ connectionString: migrationUrl });
  const client = await pool.connect();
  const directory = fileURLToPath(
    new URL('../prisma/migrations/', import.meta.url),
  );
  const target = '20261110010000_os_agregados_atomicos';
  const sql = (name) =>
    readFileSync(`${directory}/${name}/migration.sql`, 'utf8');
  try {
    for (const name of readdirSync(directory)
      .sort()
      .filter((name) => name < target && !name.endsWith('.toml'))) {
      await client.query(sql(name));
    }
    await client.query('BEGIN');
    const ctx = {
      empresaId: randomUUID(),
      filialId: randomUUID(),
      usuarioId: randomUUID(),
    };
    await client.query(
      `INSERT INTO empresas(id,razao_social,nome_fantasia,cnpj,status,updated_at)
      VALUES($1,'Teste','Teste','11222333000181','ATIVA',now())`,
      [ctx.empresaId],
    );
    await client.query(
      `INSERT INTO filiais(id,empresa_id,nome,cnpj,endereco,contato,ativa,updated_at)
      VALUES($1,$2,'Centro','11222333000181','Rua','Contato',true,now())`,
      [ctx.filialId, ctx.empresaId],
    );
    await client.query(
      `INSERT INTO usuarios(id,email,nome,perfil,estado,habilitada,empresa_id,updated_at)
      VALUES($1,'admin@migration.test','Admin','ADMINISTRADOR','ATIVA',true,$2,now())`,
      [ctx.usuarioId, ctx.empresaId],
    );
    await inserirRecepcaoSql(client, ctx);
    const publicada = await inserirRecepcaoSql(client, ctx);
    await inserirPropostaSql(client, ctx, publicada);
    const snapshot = async () =>
      (
        await client.query(`SELECT jsonb_build_object(
      'os',(SELECT jsonb_agg(to_jsonb(o) - 'checklist_estrutura_versao' ORDER BY id) FROM ordens_servico o),
      'identificadores',(SELECT jsonb_agg(i ORDER BY id) FROM ordens_servico_identificadores i),
      'checklist',(SELECT jsonb_agg(c ORDER BY id) FROM ordens_servico_checklist_itens c),
      'chaves',(SELECT jsonb_agg(c ORDER BY empresa_id,chave) FROM chaves_os c),
      'custodia',(SELECT jsonb_agg(c ORDER BY id) FROM ordens_servico_custodia_eventos c),
      'recibos',(SELECT jsonb_agg(r ORDER BY id) FROM ordens_servico_recibo_eventos r),
      'propostas',(SELECT jsonb_agg(p ORDER BY id) FROM ordens_servico_propostas p),
      'itens',(SELECT jsonb_agg(i ORDER BY id) FROM ordens_servico_proposta_itens i),
      'audit',(SELECT jsonb_agg(a ORDER BY id) FROM eventos_auditoria a)) AS data`)
      ).rows[0].data;
    await client.query('COMMIT');
    const before = JSON.stringify(await snapshot());
    // A linha inconsistente é uma fixture em banco descartável, nunca dado real.
    const badId = randomUUID();
    const badKey = randomUUID();
    await client.query(
      `INSERT INTO ordens_servico(id,empresa_id,filial_id,situacao,cpf,nome,telefone,marca,defeito_relatado,chave_idempotencia,hash_conteudo,aberta_por)
      VALUES($1,$2,$3,'EM_EXECUCAO','52998224725','Teste','11988887777','Marca','Defeito',$4,repeat('c',64),$5)`,
      [badId, ctx.empresaId, ctx.filialId, badKey, ctx.usuarioId],
    );
    let rejected = false;
    try {
      await client.query(sql(target));
    } catch (error) {
      if (!error.message.includes('Preflight OS bloqueado')) throw error;
      rejected = true;
      console.log(
        '[OS migração] Dados inconsistentes previamente COMMITados: bloqueio explícito sem reparo.',
      );
    }
    await client.query('ROLLBACK');
    if (!rejected)
      throw new Error('Preflight aceitou OS em execução sem agregado.');
    await client.query('DELETE FROM ordens_servico WHERE id=$1', [badId]);
    await client.query(
      'DELETE FROM chaves_os WHERE empresa_id=$1 AND chave=$2',
      [ctx.empresaId, badKey],
    );
    const orphanId = randomUUID();
    await inserirAuditoriaSql(
      client,
      ctx,
      orphanId,
      'ABRIR_OS_RECEPCAO',
      {},
      {},
    );
    try {
      await client.query(sql(target));
      throw new Error('Preflight aceitou auditoria órfã.');
    } catch (error) {
      if (!error.message.includes('auditoria órfã')) throw error;
      if (error.message.startsWith('Preflight aceitou')) throw error;
    }
    await client.query('ROLLBACK');
    await client.query('DELETE FROM eventos_auditoria WHERE entidade_id=$1', [
      orphanId,
    ]);
    console.log(
      '[OS migração] Auditoria órfã previamente confirmada: rejeitada.',
    );
    await client.query(sql(target));
    if (JSON.stringify(await snapshot()) !== before)
      throw new Error('Migração alterou registros existentes.');
    console.log(
      '[OS migração] Migração confirmada sobre recepção e proposta v1 previamente COMMITadas; dados preservados.',
    );
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
}
