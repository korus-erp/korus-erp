import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { inserirRecepcaoSql, inserirPropostaSql } from './os-sql.fixture.ts';

// Executado somente no shadow descartável criado pelo runner, antes do deploy
// no banco principal vazio. Migrações e fixtures são confirmadas de verdade.
export async function proveVendasMigration(migrationUrl, provisionar) {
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
  const target = '20261212020000_vendas';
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
    const os = await inserirRecepcaoSql(client, ctx);
    await inserirPropostaSql(client, ctx, os);
    await client.query('COMMIT');
    const snapshot = async () =>
      (
        await client.query(`
      SELECT to_jsonb(u) AS usuario, to_jsonb(f) AS filial, to_jsonb(o) AS os, to_jsonb(p) AS proposta,
        (SELECT jsonb_agg(a ORDER BY id) FROM eventos_auditoria a) AS auditoria
      FROM usuarios u JOIN filiais f ON u.empresa_id=f.empresa_id
      JOIN ordens_servico o ON o.filial_id=f.id
      JOIN ordens_servico_propostas p ON p.os_id=o.id`)
      ).rows;
    const antes = await snapshot();
    if (antes.length !== 1) throw new Error('Dados anteriores ausentes.');
    const papel = await client.query(
      "SELECT 1 FROM pg_roles WHERE rolname='korus_vendas_expiracao'",
    );
    if (papel.rowCount !== 0)
      throw new Error('A prova exige ausência inicial do papel técnico.');
    await provisionar();
    await provisionar();
    const roles =
      await client.query(`SELECT rolname, rolcreaterole, rolbypassrls, rolsuper, rolcanlogin
      FROM pg_roles WHERE rolname IN ('korus_migrator','korus_vendas_expiracao') ORDER BY rolname`);
    if (
      roles.rows.length !== 2 ||
      roles.rows.some((r) => r.rolcreaterole || r.rolbypassrls || r.rolsuper) ||
      roles.rows[1].rolcanlogin
    )
      throw new Error(
        'Privilégios inesperados após provisionamento idempotente.',
      );
    await client.query(sql(target));
    const reservas = sql('20261213010000_reservas_venda');
    const categoria = randomUUID();
    const produto = randomUUID();
    await client.query(
      "INSERT INTO categorias(id,empresa_id,nome,updated_at) VALUES($1,$2,'Teste',now())",
      [categoria, ctx.empresaId],
    );
    await client.query(
      `INSERT INTO produtos(id,empresa_id,filial_id,categoria_id,nome,preco_venda,controle_estoque,updated_at)
      VALUES($1,$2,$3,$4,'Produto legado',10,'UNIDADES',now())`,
      [produto, ctx.empresaId, ctx.filialId, categoria],
    );
    await client.query(
      `INSERT INTO saldos_estoque(empresa_id,filial_id,produto_id,classificacao,quantidade_reservada)
      VALUES($1,$2,$3,'PROPRIO_LOJA',1)`,
      [ctx.empresaId, ctx.filialId, produto],
    );
    async function exigirRecusa() {
      try {
        await client.query(reservas);
        throw new Error('A migration aceitou reserva sem lastro.');
      } catch (error) {
        await client.query('ROLLBACK');
        if (!error.message.includes('Estoque legado')) throw error;
      }
    }
    await exigirRecusa();
    const legado = await client.query(
      'SELECT quantidade_reservada FROM saldos_estoque WHERE produto_id=$1',
      [produto],
    );
    if (legado.rows[0]?.quantidade_reservada !== 1)
      throw new Error('Saldo legado alterado.');
    // Remove somente a fixture inconsistente do shadow descartável.
    await client.query('DELETE FROM saldos_estoque WHERE produto_id=$1', [
      produto,
    ]);
    await client.query(
      `INSERT INTO saldos_estoque(empresa_id,filial_id,produto_id,classificacao,quantidade_disponivel)
    VALUES($1,$2,$3,'PROPRIO_LOJA',1)`,
      [ctx.empresaId, ctx.filialId, produto],
    );
    await exigirRecusa();
    await client.query(
      `INSERT INTO saldos_locais(empresa_id,filial_id,produto_id,local_id,quantidade)
     SELECT empresa_id,filial_id,$1,id,1 FROM locais_estoque WHERE filial_id=$2 AND protegido`,
      [produto, ctx.filialId],
    );
    await client.query(
      `INSERT INTO reconciliacoes_estoque(empresa_id,filial_id,produto_id,chave_idempotencia,ator_usuario_id,hash_conteudo,resultado)
      VALUES($1,$2,$3,gen_random_uuid(),$4,repeat('a',64),'{}')`,
      [ctx.empresaId, ctx.filialId, produto, ctx.usuarioId],
    );
    await exigirRecusa();
    await client.query(
      'DELETE FROM reconciliacoes_estoque WHERE produto_id=$1',
      [produto],
    );
    await client.query(reservas);
    if (JSON.stringify(await snapshot()) !== JSON.stringify(antes))
      throw new Error('Migração alterou o histórico existente.');
    const caixa = randomUUID();
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.current_usuario_id',$1,true),set_config('app.current_empresa_id',$2,true),
       set_config('app.current_filial_id',$3,true),set_config('app.current_perfil','ADMINISTRADOR',true),
       set_config('app.current_access','READ_WRITE',true)`,
      [ctx.usuarioId, ctx.empresaId, ctx.filialId],
    );
    await client.query(
      `INSERT INTO chaves_caixa(empresa_id,filial_id,caixa_id,ator_usuario_id,chave_idempotencia,tipo,hash_conteudo)
       VALUES($1,$2,$3,$4,gen_random_uuid(),'ABRIR',repeat('a',64))`,
      [ctx.empresaId, ctx.filialId, caixa, ctx.usuarioId],
    );
    const venda = randomUUID();
    await client.query(
      'INSERT INTO caixas(id,empresa_id,filial_id,aberta_por) VALUES($1,$2,$3,$4)',
      [caixa, ctx.empresaId, ctx.filialId, ctx.usuarioId],
    );
    await client.query(
      'INSERT INTO vendas(id,empresa_id,filial_id,vendedor_id,caixa_id) VALUES($1,$2,$3,$4,$5)',
      [venda, ctx.empresaId, ctx.filialId, ctx.usuarioId, caixa],
    );
    await client.query(
      "UPDATE chaves_caixa SET resultado='{}' WHERE caixa_id=$1",
      [caixa],
    );
    await client.query(
      `INSERT INTO eventos_auditoria(id,empresa_id,filial_id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,escopo,resultado)
       VALUES(gen_random_uuid(),$1,$2,'USUARIO',$3,'ABRIR_CAIXA','CAIXA',$4,'OPERACIONAL','SUCESSO')`,
      [ctx.empresaId, ctx.filialId, ctx.usuarioId, caixa],
    );
    await client.query('COMMIT');
    const antesComercial = await snapshot();
    await client.query(sql('20261214010000_comercial_venda'));
    const preservada = await client.query(
      `SELECT id FROM vendas WHERE id=$1 AND versao=1 AND versao_comercial=0
        AND tipo_ajuste IS NULL AND modalidade IS NULL AND valor_ajuste IS NULL
        AND NOT ajuste_rejeitado AND NOT EXISTS(SELECT FROM aprovacoes_comerciais_venda)
        AND NOT EXISTS(SELECT FROM politicas_comerciais_venda)`,
      [venda],
    );
    if (preservada.rowCount !== 1) throw new Error('Venda legada alterada.');
    if (JSON.stringify(await snapshot()) !== JSON.stringify(antesComercial))
      throw new Error('Migração alterou o histórico existente.');
    console.log(
      '[Vendas] Migração incremental preservou usuário, filial, OS, proposta e auditoria.',
    );
  } finally {
    client.release();
    await pool.end();
  }
}
