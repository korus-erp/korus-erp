import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

export type OsSqlContext = {
  empresaId: string;
  filialId: string;
  usuarioId: string;
};
export type RecepcaoSqlOptions = {
  somenteOs?: boolean;
  situacao?: string;
  omitir?: 'checklist' | 'custodia' | 'recibo' | 'auditoria';
  depois?: Record<string, unknown>;
  recibo?: Record<string, unknown>;
};

// Fixture independente do serviço/validador SQL. Retorna só após executar todos
// os statements; o chamador deve confirmar a transação para testar os triggers.
export async function inserirRecepcaoSql(
  client: PoolClient,
  ctx: OsSqlContext,
  options: RecepcaoSqlOptions = {},
) {
  const id = randomUUID();
  const instante = new Date().toISOString();
  await client.query(
    `INSERT INTO ordens_servico(id,empresa_id,filial_id,situacao,cpf,nome,telefone,
     marca,defeito_relatado,chave_idempotencia,hash_conteudo,aberta_por)
     VALUES($1,$2,$3,$4,'52998224725','Cliente teste','11988887777','Marca',
     'Defeito', $5, repeat('a',64),$6)`,
    [
      id,
      ctx.empresaId,
      ctx.filialId,
      options.situacao ?? 'RECEBIDA',
      randomUUID(),
      ctx.usuarioId,
    ],
  );
  if (options.somenteOs) return id;
  if (options.omitir !== 'checklist')
    await client.query(
      `INSERT INTO ordens_servico_checklist_itens(id,empresa_id,filial_id,os_id,sequencia,item,condicao)
     VALUES($1,$2,$3,$4,1,'Item teste','Condição teste')`,
      [randomUUID(), ctx.empresaId, ctx.filialId, id],
    );
  if (options.omitir !== 'custodia')
    await client.query(
      `INSERT INTO ordens_servico_custodia_eventos(id,empresa_id,filial_id,os_id,tipo,responsavel_usuario_id,ocorrido_em)
     VALUES($1,$2,$3,$4,'RECEBIMENTO_FILIAL',$5,$6)`,
      [randomUUID(), ctx.empresaId, ctx.filialId, id, ctx.usuarioId, instante],
    );
  const conteudo = {
    situacao: 'RECEBIDA',
    cliente: {
      cpf: '52998224725',
      nome: 'Cliente teste',
      telefone: '11988887777',
    },
    aparelho: { marca: 'Marca', modelo: null, cor: null, identificadores: [] },
    defeitoRelatado: 'Defeito',
    checklist: [
      { item: 'Item teste', condicao: 'Condição teste', observacao: null },
    ],
    custodiaAbertaEm: instante,
    ...options.recibo,
  };
  if (options.omitir !== 'recibo')
    await client.query(
      `INSERT INTO ordens_servico_recibo_eventos(id,empresa_id,filial_id,os_id,versao,conteudo,gerado_por)
     VALUES($1,$2,$3,$4,1,$5,$6)`,
      [
        randomUUID(),
        ctx.empresaId,
        ctx.filialId,
        id,
        JSON.stringify(conteudo),
        ctx.usuarioId,
      ],
    );
  if (options.omitir !== 'auditoria')
    await inserirAuditoriaSql(
      client,
      ctx,
      id,
      'ABRIR_OS_RECEPCAO',
      {},
      {
        situacao: 'RECEBIDA',
        custodia: { tipo: 'RECEBIMENTO_FILIAL' },
        recibo: { versao: 1 },
        checklist: { quantidadeItens: 1 },
        aparelho: { quantidadeIdentificadores: 0 },
        ...options.depois,
      },
    );
  return id;
}

export async function inserirAuditoriaSql(
  client: PoolClient,
  ctx: OsSqlContext,
  osId: string,
  acao: string,
  antes: Record<string, unknown>,
  depois: Record<string, unknown>,
) {
  await client.query(
    `INSERT INTO eventos_auditoria(id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
     VALUES($1,'USUARIO',$2,$3,'ORDEM_SERVICO',$4,'SUCESSO','OPERACIONAL',$5,$6,$7,$8)`,
    [
      randomUUID(),
      ctx.usuarioId,
      acao,
      osId,
      ctx.empresaId,
      ctx.filialId,
      JSON.stringify(antes),
      JSON.stringify(depois),
    ],
  );
}

export async function inserirPropostaSql(
  client: PoolClient,
  ctx: OsSqlContext,
  osId: string,
  options: {
    antes?: string;
    rascunho?: boolean;
    total?: string;
    numero?: number;
    semItens?: boolean;
    semAuditoria?: boolean;
  } = {},
) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO ordens_servico_propostas(id,empresa_id,filial_id,os_id,numero_versao,situacao,tipo,
     diagnostico,valor_total,chave_idempotencia,hash_conteudo,publicada_por)
     VALUES($1,$2,$3,$4,$5,'RASCUNHO','ORCAMENTO','Diagnóstico', $6,$7,repeat('b',64),$8)`,
    [
      id,
      ctx.empresaId,
      ctx.filialId,
      osId,
      options.numero ?? 1,
      options.total ?? '10.00',
      randomUUID(),
      ctx.usuarioId,
    ],
  );
  if (!options.semItens)
    await client.query(
      `INSERT INTO ordens_servico_proposta_itens(id,empresa_id,filial_id,os_id,proposta_id,sequencia,descricao,quantidade,valor_unitario)
     VALUES($1,$2,$3,$4,$5,1,'Serviço',1,10.00)`,
      [randomUUID(), ctx.empresaId, ctx.filialId, osId, id],
    );
  if (options.rascunho) return id;
  await client.query(
    "UPDATE ordens_servico_propostas SET situacao='AGUARDANDO_DECISAO' WHERE id=$1",
    [id],
  );
  await client.query(
    "UPDATE ordens_servico SET situacao='AGUARDANDO_DECISAO' WHERE id=$1",
    [osId],
  );
  const result = await client.query<{ conteudo: Record<string, unknown> }>(
    'SELECT conteudo FROM ordens_servico_recibo_eventos WHERE os_id=$1 AND versao=1',
    [osId],
  );
  const conteudo = {
    ...result.rows[0].conteudo,
    situacao: 'AGUARDANDO_DECISAO',
    proposta: {
      numeroVersao: options.numero ?? 1,
      tipo: 'ORCAMENTO',
      diagnostico: 'Diagnóstico',
      taxaDiagnostico: null,
      itens: options.semItens
        ? []
        : [{ descricao: 'Serviço', quantidade: 1, valorUnitario: '10.00' }],
      valorTotal: options.total ?? '10.00',
      condicoes: null,
      condicoesGarantia: null,
      terceirizacoes: [],
    },
  };
  await client.query(
    `INSERT INTO ordens_servico_recibo_eventos(id,empresa_id,filial_id,os_id,versao,conteudo,gerado_por)
    VALUES($1,$2,$3,$4,2,$5,$6)`,
    [
      randomUUID(),
      ctx.empresaId,
      ctx.filialId,
      osId,
      JSON.stringify(conteudo),
      ctx.usuarioId,
    ],
  );
  if (!options.semAuditoria)
    await inserirAuditoriaSql(
      client,
      ctx,
      osId,
      'PUBLICAR_PROPOSTA_OS',
      { situacao: options.antes ?? 'RECEBIDA' },
      {
        situacao: 'AGUARDANDO_DECISAO',
        proposta: {
          id,
          numeroVersao: options.numero ?? 1,
          tipo: 'ORCAMENTO',
          valorTotal: options.total ?? '10.00',
          quantidadeItens: options.semItens ? 0 : 1,
        },
      },
    );
  return id;
}
