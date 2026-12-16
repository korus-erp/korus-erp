import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Pool } from 'pg';
import { inserirRecepcaoSql, inserirPropostaSql } from './os-sql.fixture.ts';

async function conferirFksPosVenda(client, migrationUrl) {
  const { rows } = await client.query(`
    SELECT condeferrable, condeferred FROM pg_constraint
    WHERE contype='f' AND conrelid='public.operacoes_pos_venda'::regclass
      AND confrelid='public.chaves_vendas'::regclass`);
  if (rows.length !== 1 || !rows[0].condeferrable || !rows[0].condeferred)
    throw new Error('A FK da chave de pós-venda deve ser inicialmente diferida.');

  const diff = execFileSync(process.execPath, [
    'node_modules/prisma/build/index.js', 'migrate', 'diff',
    '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script',
  ], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, MIGRATION_DATABASE_URL: migrationUrl, SHADOW_DATABASE_URL: '' },
    encoding: 'utf8',
  });
  const alteracoes = diff.split(';').filter((sql) => {
    if (!/\b(?:FOREIGN KEY|DROP CONSTRAINT|RENAME CONSTRAINT)\b/i.test(sql)) return false;
    const tabela = sql.match(/ALTER TABLE\s+(?:"public"\.)?"([a-z_]+)"/i)?.[1];
    return ['operacoes_pos_venda', 'itens_pos_venda', 'inspecoes_venda', 'estornos_venda'].includes(tabela)
      || (tabela === 'movimentos_estoque' && /entrada_inspecao_fk|inspecao_venda_id/i.test(sql));
  });
  if (alteracoes.length)
    throw new Error(`O diff Prisma alteraria FKs de pós-venda:\n${alteracoes.join(';\n')}`);
  console.log('[Vendas] Diff Prisma preservou as FKs de pós-venda e o catálogo confirmou a FK diferida.');
}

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
    // Estado anterior à #87 com uma reserva e uma revisão de política reais.
    await client.query('BEGIN');
    const item = randomUUID();
    const avulso = randomUUID();
    await client.query(
      `INSERT INTO produtos(id,empresa_id,filial_id,categoria_id,nome,preco_venda,controle_estoque,updated_at)
       VALUES($1,$2,$3,$4,'Produto por quantidade',10,'QUANTIDADE',now())`,
      [avulso, ctx.empresaId, ctx.filialId, categoria],
    );
    await client.query(
      `INSERT INTO saldos_estoque(empresa_id,filial_id,produto_id,classificacao,quantidade_disponivel)
       VALUES($1,$2,$3,'PROPRIO_LOJA',1)`,
      [ctx.empresaId, ctx.filialId, avulso],
    );
    await client.query(
      `INSERT INTO saldos_locais(empresa_id,filial_id,produto_id,local_id,quantidade)
       SELECT empresa_id,filial_id,$1,id,1 FROM locais_estoque WHERE filial_id=$2 AND protegido`,
      [avulso, ctx.filialId],
    );
    await client.query(
      "UPDATE vendas SET expira_em=now()+interval '15 minutes' WHERE id=$1",
      [venda],
    );
    await client.query(
      `INSERT INTO itens_venda(id,empresa_id,filial_id,venda_id,produto_id,local_id,controle_estoque,nome_produto,preco_unitario,quantidade)
       SELECT $1,empresa_id,filial_id,$2,produto_id,local_id,'QUANTIDADE','Produto por quantidade',10,1 FROM saldos_locais WHERE produto_id=$3`,
      [item, venda, avulso],
    );
    await client.query(
      `INSERT INTO reservas_venda(id,empresa_id,filial_id,venda_id,item_id,produto_id,local_id,quantidade,expira_em)
       SELECT gen_random_uuid(),i.empresa_id,i.filial_id,i.venda_id,i.id,i.produto_id,i.local_id,1,v.expira_em
       FROM itens_venda i JOIN vendas v ON v.id=i.venda_id WHERE i.id=$1`,
      [item],
    );
    await client.query(
      `INSERT INTO politicas_comerciais_venda(id,empresa_id,filial_id,chave,hash,usuario_id,versao,limite_desconto,limite_acrescimo)
       VALUES(gen_random_uuid(),$1,$2,gen_random_uuid(),repeat('b',64),$3,1,5,10)`,
      [ctx.empresaId, ctx.filialId, ctx.usuarioId],
    );
    await client.query('COMMIT');
    await client.query(sql('20261215010000_pagamento_venda'));
    await client.query(sql('20261215020000_conclusao_venda'));
    const preservada = await client.query(
      `SELECT id FROM vendas WHERE id=$1 AND versao=1 AND versao_comercial=0
        AND tipo_ajuste IS NULL AND modalidade IS NULL AND valor_ajuste IS NULL
        AND comercial IS NULL AND concluida_por IS NULL AND dinheiro_recebido IS NULL AND troco IS NULL
        AND NOT EXISTS(SELECT FROM pagamentos_venda)
        AND NOT ajuste_rejeitado AND NOT EXISTS(SELECT FROM aprovacoes_comerciais_venda)
        AND EXISTS(SELECT FROM politicas_comerciais_venda WHERE versao=1 AND limite_desconto=5)
        AND EXISTS(SELECT FROM reservas_venda r JOIN itens_venda i ON i.id=r.item_id
          JOIN saldos_estoque s ON s.produto_id=i.produto_id
          WHERE r.venda_id=$1 AND r.estado='ATIVA' AND i.liquido IS NULL
          AND s.quantidade_reservada=1 AND s.quantidade_disponivel=0)`,
      [venda],
    );
    if (preservada.rowCount !== 1) throw new Error('Venda legada alterada.');
    if (JSON.stringify(await snapshot()) !== JSON.stringify(antesComercial))
      throw new Error('Migração alterou o histórico existente.');
    // Concluir a reserva da #87 com as validações diferidas e a auditoria ativas.
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.current_usuario_id',$1,true),set_config('app.current_empresa_id',$2,true),
       set_config('app.current_filial_id',$3,true),set_config('app.current_perfil','ADMINISTRADOR',true),
       set_config('app.current_access','READ_WRITE',true)`,
      [ctx.usuarioId, ctx.empresaId, ctx.filialId],
    );
    await client.query(`
      INSERT INTO clientes(id,empresa_id,cpf) SELECT gen_random_uuid(),empresa_id,'52998224725' FROM vendas;
      UPDATE vendas SET cliente_id=(SELECT id FROM clientes);
      UPDATE reservas_venda SET estado='CONSUMIDA',resolvida_em=now();
      UPDATE itens_venda SET liquido=10,ajuste_rateado=0;
      INSERT INTO movimentos_estoque(id,empresa_id,filial_id,produto_id,local_id,venda_id,item_venda_id,
        classificacao,tipo,sentido,quantidade,destino,chave_idempotencia,hash_conteudo,
        disponivel_anterior,disponivel_posterior,ator_usuario_id)
      SELECT gen_random_uuid(),i.empresa_id,i.filial_id,i.produto_id,i.local_id,v.id,i.id,
        'PROPRIO_LOJA','SAIDA','REDUCAO',1,'Venda',gen_random_uuid(),repeat('c',64),0,0,v.vendedor_id
        FROM itens_venda i JOIN vendas v ON v.id=i.venda_id;
      INSERT INTO chaves_caixa(empresa_id,filial_id,caixa_id,ator_usuario_id,chave_idempotencia,tipo,hash_conteudo)
        SELECT empresa_id,filial_id,caixa_id,vendedor_id,gen_random_uuid(),'PAGAMENTO_VENDA',repeat('c',64) FROM vendas;
      INSERT INTO caixa_movimentos(id,empresa_id,filial_id,caixa_id,ator_usuario_id,chave_idempotencia,tipo,meio,valor,venda_id)
        SELECT gen_random_uuid(),c.empresa_id,c.filial_id,c.caixa_id,c.ator_usuario_id,c.chave_idempotencia,
          'PAGAMENTO_VENDA','DINHEIRO',10,v.id FROM chaves_caixa c JOIN vendas v USING(caixa_id) WHERE c.tipo='PAGAMENTO_VENDA';
      INSERT INTO pagamentos_venda(id,empresa_id,filial_id,venda_id,caixa_id,ordem,meio,confirmado_manualmente,recebido,liquido,movimento_id)
        SELECT gen_random_uuid(),empresa_id,filial_id,venda_id,caixa_id,1,meio,false,15,10,id FROM caixa_movimentos;
      UPDATE chaves_caixa SET resultado=(SELECT jsonb_build_object('pagamentoId',id,'movimentoId',movimento_id,'vendaId',venda_id)
        FROM pagamentos_venda) WHERE tipo='PAGAMENTO_VENDA';
      UPDATE vendas SET versao=2,estado='CONCLUIDA',concluida_por=vendedor_id,concluida_em=now(),dinheiro_recebido=15,troco=5,
        comercial=(SELECT jsonb_build_object('subtotal','10.00','totalLiquido','10.00','valorMonetario','0.00',
          'versaoComercial',0,'exigeAprovacao',false,'ajusteRejeitado',false,'elegivelComercialmente',true,
          'limite','0.00','limiteMonetario','0.00','ajuste',null,'aprovacaoId',null,'estadoAprovacao',null,
          'politica',jsonb_build_object('id',id,'versao',1,'limiteDescontoPercentual','5.00','limiteAcrescimoPercentual','10.00'))
          FROM politicas_comerciais_venda);
      INSERT INTO chaves_vendas(empresa_id,filial_id,chave_idempotencia,ator_usuario_id,hash_conteudo,acao,
        venda_id,estado,versao,cliente_id,expira_em,resultado)
        SELECT empresa_id,filial_id,gen_random_uuid(),vendedor_id,repeat('c',64),'CONCLUIR_VENDA',id,estado,versao,
          cliente_id,expira_em,jsonb_build_object('comercial',comercial) FROM vendas;
      INSERT INTO eventos_auditoria(id,empresa_id,filial_id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,escopo,resultado)
        SELECT gen_random_uuid(),empresa_id,filial_id,'USUARIO',vendedor_id,'CONCLUIR_VENDA','VENDA',id,'OPERACIONAL','SUCESSO' FROM vendas;
      COMMIT;
    `);
    const obterConclusao = async () =>
      (
        await client.query(`
      SELECT jsonb_build_array(to_jsonb(v),to_jsonb(i),to_jsonb(p),to_jsonb(c),to_jsonb(m)-'inspecao_venda_id',
        to_jsonb(r),to_jsonb(k))::text AS dados FROM vendas v
      JOIN itens_venda i ON i.venda_id=v.id JOIN pagamentos_venda p ON p.venda_id=v.id
      JOIN caixa_movimentos c ON c.id=p.movimento_id JOIN movimentos_estoque m ON m.item_venda_id=i.id
      JOIN reservas_venda r ON r.item_id=i.id JOIN chaves_vendas k ON k.venda_id=v.id
      WHERE v.estado='CONCLUIDA' AND v.troco=5 AND p.liquido=10 AND i.liquido=10`)
      ).rows;
    const concluida = await obterConclusao();
    await client.query(sql('20261215030000_estorno_venda'));
    await client.query(sql('20261215040000_pos_venda'));
    await client.query(sql('20261215050000_pos_venda_reposicao'));
    await client.query(sql('20261215060000_pos_venda_privacidade_recibos'));
    await client.query(sql('20261216010000_identificacao_opcional_venda'));
    await client.query(sql('20261216020000_integrar_pos_venda_identificacao_opcional'));
    await conferirFksPosVenda(client, migrationUrl);
    if (
      concluida.length !== 1 ||
      JSON.stringify(await obterConclusao()) !== JSON.stringify(concluida) ||
      (await client.query('SELECT FROM operacoes_pos_venda')).rowCount
    )
      throw new Error('Pós-venda alterou a conclusão preexistente.');
    console.log(
      '[Vendas] MVP-19 preservou conclusão, rateio, pagamento, troco, reserva e movimentos.',
    );
    console.log(
      '[Vendas] Migração incremental preservou usuário, filial, OS, proposta e auditoria.',
    );
  } finally {
    client.release();
    await pool.end();
  }
}
