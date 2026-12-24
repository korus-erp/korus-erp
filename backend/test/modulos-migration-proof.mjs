import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Pool } from 'pg';

const target = '20261221010000_fundacao_modular';
const whiteLabel = '20261222010000_white_label_administrativo';
const fotografia = '20261222020000_fotografia_modular_sessao';
const enforcement = '20261222030000_enforcement_operacional_os';
const confirmacao = '20261222040000_modulos_justificativa_opcional';
const disponibilidadeWhiteLabel = '20261223024000_disponibilizar_white_label';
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
    const servidor = await db.query('SHOW server_version_num');
    assert.equal(Math.floor(Number(servidor.rows[0].server_version_num) / 10000), 18);
    for (const nome of readdirSync(dir)
      .sort()
      .filter((nome) => /^\d+_/.test(nome) && nome < target)) {
      await db.query(sql(nome));
    }
    await db.query(sql(whiteLabel));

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
      "INSERT INTO public.sessoes(token_hash, usuario_id) VALUES (repeat('a',64),$1),(repeat('b',64),$2)",
      [admin, superAdmin],
    );
    await db.query(
      `INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade,
      entidade_id, resultado, escopo, empresa_id) VALUES ($1,'USUARIO',$2,'CRIAR_EMPRESA','EMPRESA',$3,'SUCESSO','ADMINISTRATIVO',$3)`,
      [randomUUID(), superAdmin, ativa],
    );
    const logoId = randomUUID();
    await db.query(
      `INSERT INTO public.white_label_midias(empresa_id, id, tipo, mime, tamanho, chave_objeto, etag)
      VALUES ($1,$2,'logo','image/png',128,'teste-incremental/logo','etag-sintetico')`,
      [ativa, logoId],
    );
    await db.query(
      `INSERT INTO public.white_label_temas(empresa_id, revisao, rascunho, versao_publicada,
        publicado, logo_rascunho_id, logo_publicado_id)
      VALUES ($1,2,$2,1,$3,$4,$4)`,
      [ativa, { nomeExibicao: 'Rascunho sintético' }, { nomeExibicao: 'Marca sintética' }, logoId],
    );
    await db.query('COMMIT');

    const snapshot = async () =>
      (
        await db.query(`SELECT jsonb_build_object(
      'empresas', (SELECT jsonb_agg(to_jsonb(e) - 'segmento' ORDER BY id) FROM public.empresas e),
      'filiais', (SELECT jsonb_agg(f ORDER BY id) FROM public.filiais f),
      'usuarios', (SELECT jsonb_agg(u ORDER BY id) FROM public.usuarios u),
      'sessoes', (SELECT jsonb_agg(s ORDER BY token_hash) FROM public.sessoes s),
      'auditoria', (SELECT jsonb_agg(a ORDER BY id) FROM public.eventos_auditoria a),
      'temas', (SELECT jsonb_agg(t ORDER BY empresa_id) FROM public.white_label_temas t),
      'midias', (SELECT jsonb_agg(m ORDER BY empresa_id, id) FROM public.white_label_midias m)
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
    assert.deepEqual(await snapshot(), {
      ...legado,
      auditoria: (await snapshot()).auditoria,
    });
    console.log(
      '[migração modular] PostgreSQL 18: White-label → fundação modular. Empresas, filiais, sessão, auditoria, rascunho, publicação e mídia preexistentes preservados. Backfill idempotente.',
    );

    await db.query(sql(fotografia));
    const sessoes = await db.query(`SELECT usuario_id, id IS NOT NULL AS tem_id, versao_modular, revoked_at IS NOT NULL AS revogada
      FROM public.sessoes ORDER BY token_hash`);
    assert.deepEqual(sessoes.rows, [
      { usuario_id: admin, tem_id: true, versao_modular: null, revogada: true },
      { usuario_id: superAdmin, tem_id: true, versao_modular: null, revogada: false },
    ]);
    assert.equal((await db.query("SELECT 1 FROM public.korus_auth_validar_com_fotografia(repeat('a',64),false)")).rowCount, 0);
    assert.deepEqual((await db.query("SELECT capacidades FROM public.korus_auth_validar_com_fotografia(repeat('b',64),false)")).rows, [{ capacidades: [] }]);
    assert.deepEqual(await configuracoes(), alterada);
    console.log('[migração de sessões] Corte revogou somente a sessão de tenant legada. Sessão global e configurações preservadas.');
    const antesDoEnforcement = await snapshot();
    await db.query(sql(enforcement));
    assert.deepEqual(await snapshot(), antesDoEnforcement);
    assert.deepEqual(await configuracoes(), alterada);
    const { rows: [acesso] } = await db.query(`SELECT
      has_function_privilege('korus_runtime', 'public.korus_os_consultar_link(character)', 'EXECUTE') AS consulta,
      has_function_privilege('korus_runtime', 'public.korus_os_decidir_link(character,integer,text,uuid)', 'EXECUTE') AS decisao,
      has_function_privilege('korus_runtime', 'public.korus_os_capacidade_link(character)', 'EXECUTE') AS helper,
      has_function_privilege('korus_runtime', 'public.korus_os_decidir_link_autorizado(character,integer,text,uuid)', 'EXECUTE') AS nucleo`);
    assert.deepEqual(acesso, { consulta: true, decisao: true, helper: false, nucleo: false });
    assert.deepEqual((await db.query(`SELECT public.korus_os_consultar_link(repeat('c',64)::char(64)) AS consulta,
      public.korus_os_decidir_link(repeat('c',64)::char(64),1,'AUTORIZADA',gen_random_uuid()) AS decisao`)).rows,
    [{ consulta: null, decisao: { erro: 'INVALID' } }]);
    console.log('[migração de enforcement] Registros e configurações preservados. Fronteira pública mantém resposta neutra e helpers privados.');

    const legadoDaConfirmacao = await snapshot();
    await db.query(sql(confirmacao));
    assert.deepEqual(await snapshot(), legadoDaConfirmacao);
    assert.deepEqual(await configuracoes(), alterada);
    await db.query('BEGIN');
    await db.query('SELECT public.korus_admin_contexto($1)', [superAdmin]);
    await db.query('SELECT public.korus_admin_alterar_modulos($1, 2, $2, NULL)', [
      bloqueada, { CLIENTES: true },
    ]);
    await db.query('COMMIT');
    const { rows: [evento] } = await db.query(
      `SELECT ator_usuario_id, depois FROM public.eventos_auditoria
       WHERE empresa_id=$1 AND depois->>'versao'='3'`,
      [bloqueada],
    );
    assert.deepEqual(evento, {
      ator_usuario_id: superAdmin, depois: { versao: '3', modulos: { CLIENTES: true } },
    });
    console.log('[migração de confirmação] Preserva histórico e audita o novo lote sem justificativa.');

    const catalogo = async () => (await db.query(`SELECT codigo, disponivel, padrao_habilitado
      FROM public.modulos_catalogo ORDER BY codigo`)).rows;
    const antesDaLiberacao = await snapshot();
    const configuracoesAntesDaLiberacao = await configuracoes();
    const catalogoAnterior = await catalogo();
    await db.query(sql(disponibilidadeWhiteLabel));
    assert.deepEqual(await catalogo(), catalogoAnterior.map((modulo) => modulo.codigo === 'WHITE_LABEL'
      ? { codigo: 'WHITE_LABEL', disponivel: true, padrao_habilitado: false }
      : modulo));
    assert.deepEqual(await snapshot(), antesDaLiberacao);
    assert.deepEqual(await configuracoes(), configuracoesAntesDaLiberacao);
    console.log('[migração de White-label] Apenas a disponibilidade técnica muda. Temas, mídia, sessões e configurações por empresa preservados.');
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
}
