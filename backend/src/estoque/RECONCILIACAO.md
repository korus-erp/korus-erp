# Integração transacional de unidades e estoque — Issue #55

Fontes: Documento 02 revisão 1.2 (LF-01/RC-01), Documento 03 revisão 1.5 (§8.3/DC-10) e ADR 0002. Este contrato complementa os contratos de estoque, locais, catálogo e unidades físicas. Não implementa vendas, OS ou transferência entre filiais.

## Composição atual e operações ordinárias

O modo explícito e imutável do produto permanece `QUANTIDADE` ou `UNIDADES`.

- `QUANTIDADE` mantém os comandos existentes e rejeita `unidadesIds`.
- `UNIDADES` exige `unidadesIds: UUID[]` nas entradas, saídas, ajustes e movimentos/correções entre locais. A lista não pode ser vazia ou conter repetições; a quantidade deve ser igual ao número de unidades selecionadas. IDs são canonicalizados e ordenados antes do hash. Alterar a seleção altera o conteúdo idempotente.
- Cadastrar uma identidade pela API de unidades não altera saldo nem atribui localização. Uma entrada seleciona identidades já cadastradas, do produto e escopo autorizados, fora do estoque atual. Saída/redução seleciona unidades da classificação e local informados. Movimento entre locais seleciona somente unidades presentes na origem; não muda total nem classificação.
- Unidades físicas acrescentam `conferida`, `classificacaoAtual` e `localAtualId` às consultas. `conferida=false` indica identidade ainda sem composição conferida; `conferida=true` e classificação/local nulos registram explicitamente ausência no estoque atual. Não são criados estados de venda, perda, trânsito ou custódia. UUIDs, IMEIs e histórico permanecem.
- Uma unidade em `PROPRIO_LOJA` tem exatamente um local; `PROPRIO_TERCEIRO` não tem local interno. A reconciliação de loja não muda unidades nem saldos em terceiros.
- A existência de uma confirmação RC-01 e a coerência corrente por classificação/local são verificadas antes de liberar operações individualizadas. Modo migrado e igualdade numérica isolada não comprovam conferência. Divergência bloqueia movimentos, sem bloquear consultas ou a conferência.

Movimentos ordinários e histórico retornam `unidadesIds`. A reconciliação registra os UUIDs e a distribuição completa em seu resultado/auditoria; seus movimentos de correção de quantidades legadas não inferem quais identidades correspondiam a uma quantidade antiga ainda não conferida.

## Diagnóstico e confirmação RC-01

Base HTTP: `/empresas/:empresaId/filiais/:filialId/estoque`.

`GET /reconciliacao/:produtoId` retorna:

```json
{
  "produtoId": "uuid",
  "base": "sha256-opaco",
  "coerente": false,
  "saldo": 5,
  "locais": [{ "id": "uuid", "codigo": "A", "descricao": "Depósito", "ativo": true, "quantidade": 5 }],
  "unidades": [{ "id": "uuid", "conferida": false, "classificacao": null, "localId": null }]
}
```

Administrador e operacional consultam no seu escopo. A consulta de identidade/IMEIs permanece na API de unidades físicas. Super Admin não acessa esse fluxo.

`POST /reconciliacao/:produtoId` é confirmação explícita exclusiva do administrador na filial ativa selecionada. O cliente deve apresentar para revisão o diagnóstico anterior, a distribuição proposta, contagens, diferenças e unidades incluídas/não encontradas antes de enviar:

```json
{
  "base": "sha256-obtido-no-diagnostico",
  "chaveIdempotencia": "uuid",
  "justificativa": "Conferência física presencial",
  "locais": [{
    "localId": "uuid",
    "contagem": 2,
    "unidadesIds": ["uuid-da-unidade-conhecida"],
    "novas": [{ "imeis": ["490154203237518"] }]
  }],
  "naoEncontradas": ["uuid-da-unidade-nao-encontrada"]
}
```

Campos desconhecidos são rejeitados. A distribuição deve conter exatamente todos os locais ativos da base. Contagem é inteiro de 0 a 2147483647, e deve corresponder às unidades selecionadas mais os cadastros explicitamente informados naquele local; o total também tem esse limite. Justificativa exige 1–500 pontos de código após trim. Cada identidade conhecida fora de terceiros deve aparecer exatamente uma vez, encontrada ou não encontrada. Unidades de outro produto, filial ou empresa e locais inativos/alheios são recusados. Omissão de IMEIs em um cadastro explicitamente identificado representa ausência conhecida, não geração de unidades a partir de contagem; formato/Luhn, unicidade global e mensagens neutras continuam DC-01.

A resposta 201 é `{ resultado, repetido }`. `resultado` contém ID da reconciliação, produto, saldo anterior/posterior, diferença, distribuição por local com quantidades anteriores/posteriores e UUIDs, UUIDs incluídos/não encontrados e movimentos vinculados. Não contém IMEIs, hash de conteúdo, chave idempotente ou segredos.

Só a diferença gera ajuste de estoque, no sentido correspondente e com o local afetado. Redistribuição de quantidade já existente gera movimentos entre locais, sem alterar total. Diferença zero não gera ajuste fictício; contagem final zero é válida. A reconciliação não reescreve movimentos antigos. A distribuição anterior de quantidades deve conservar o total, conforme a invariante do motor; inconsistência estrutural desses saldos é recusada, sem inventar local para uma diferença não localizada.

## Concorrência, idempotência e persistência

A conferência física ocorre fora de transação. Cada consulta/confirmação faz uma fotografia curta: lock do produto, catálogo de locais e locais ordenados. A base inclui saldos, composição/versões das unidades, movimentos, confirmações anteriores, versões dos locais e estado cadastral de autorização. Mudanças relevantes entre diagnóstico e confirmação retornam 409 e exigem nova leitura/revisão. Autorização, empresa e filial são revalidadas pelo executor existente na mesma conexão/transação das consultas protegidas por RLS.

Mutações seguem chave idempotente → produto → catálogo/locais por UUID → saldos → movimentos/composição/auditoria. Cadastro de identidade também disputa o produto; edição de locais disputa catálogo/local, impedindo inativação durante uma confirmação que utiliza o local. Não há transação aberta durante a contagem física nem transação aninhada.

A confirmação inteira usa uma chave por empresa, compartilhando a reserva de chaves do motor com movimentos gerais e locais. Mesma chave/conteúdo normalizado/ator retorna o resultado original, inclusive UUIDs criados, sem repetir cadastro, ajuste ou auditoria; conteúdo ou ator diferente retorna 409. Uma falha reverte todos os participantes e permite retry com a mesma chave. Erros inesperados mantêm o contrato público neutro existente.

`ReconciliacaoService` coordena a confirmação e usa a porta `ReconciliacaoTransaction`; `planejarMovimentosReconciliacao` calcula diferenças no domínio. `ComposicaoUnidadesTransaction` fornece os dados atuais e aplica posições; `validarSelecaoUnidades` protege as seleções na aplicação. Os adaptadores Prisma recebem o cliente da transação autorizada, sem abrir conexão própria. Os participantes existentes de estoque, locais e unidades são compostos com essa mesma instância.

Auditoria da confirmação inclui responsável, horário, antes/depois, justificativa, UUIDs e referências dos movimentos. Não copia IMEIs. Registros de reconciliação são imutáveis para runtime; RLS é forçada e confirmação requer administrador. Atualização de unidade concede apenas colunas de composição; identidade e identificadores não são alteráveis.

## Exclusão lógica e implantação

O catálogo bloqueia exclusão quando houver saldo disponível/reservado/em trânsito ou identidade ainda pendente/presente. O lock do produto serializa cadastro, entrada e exclusão; uma proteção no banco reforça o impedimento. Após conferência explícita de ausência e saldo zero, exclusão preserva unidades e histórico consultáveis no escopo autorizado.

Migration nova: `20261024030000_integracao_unidades_estoque`. Não aloca unidades legadas por suposição nem marca produto como reconciliado. Aplicar no ambiente de desenvolvimento é ação separada: em `backend/`, executar `npm run prisma:generate`, `npm run prisma:migrate:deploy` e `npm run prisma:migrate:status`, com as credenciais existentes. A validação da issue usa apenas bancos descartáveis, sem reset do banco local.

Verificações: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e` e `npm run test:persistence:isolated`. Para uma fatia durante desenvolvimento: `npm run test:persistence:isolated -- --test-file=test/estoque.persistence.e2e-spec.ts`; `--test-name=RC-01` permite filtrar os casos. O runner remove somente seu próprio ambiente temporário.
