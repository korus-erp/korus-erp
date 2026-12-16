# MVP-19 (#88) · Validação definitiva do pós-venda

## Árvore validada

Branch `feat/mvp-19-pos-venda`, base `b8492e3cb4f2875294d3e2bde9886e0239cc7616`. O manifesto de 1.060 arquivos teve SHA-256 `39bae83f71437c09ef457578f2f237e2bb078f664cde0e2f523ecbe7e187a46c` na rodada final de persistência. Inclui as duas migrations novas e exclui a alteração local preexistente em `frontend/package-lock.json`. A identificação foi feita sem escrita no índice. O manifesto usa caminhos ordenados de `git ls-files -c -o --exclude-standard -z`, com uma linha por caminho no formato `SHA-256 do conteúdo<TAB>tipo<TAB>caminho<LF>`. Os tipos são `regular`, `executable`, `symlink` e `missing`, usando o destino como conteúdo de links simbólicos. O relatório foi gravado após a execução.

## Resolução dos sete achados

| Achado | Garantia verificada |
|---|---|
| P0 · Reposição quantitativa | O PostgreSQL credita físico local e disponível agregado uma vez por entrada efetivamente inserida, preserva o reservado e reverte todos os efeitos em caso de falha. A transação da reposição rejeita edições diretas de saldo do mesmo produto. A aplicação deixou de aplicar esses créditos. |
| P1.1 · Isolamento | A consulta privilegiada valida o contexto e restringe referências à empresa e filial da movimentação. Referências externas e inexistentes têm o mesmo tratamento. A guarda de reposição indevida continua ativa. |
| P1.2 · Auditoria | `INSPECIONAR_ITEM_VENDA` e o evento de venda registram a destinação minimizada. |
| P1.3 · Textos livres | O PostgreSQL impede a leitura direta das colunas sensíveis pelo contexto operacional e reserva o acesso aos administradores autorizados. A consulta operacional conserva os dados estruturados de resolução. |
| P1.4 · Recibos idempotentes | O PostgreSQL valida metadados e JSON contra os efeitos da operação. Rejeita valores, referências, itens, quantidades ou campos extras divergentes. Recibos válidos mantêm o conteúdo e a ordem originais. A migration corrige divergências antigas a partir dos efeitos imutáveis da própria operação. O replay usa o recibo daquela versão mesmo após avanço de versão e fechamento do caixa. |
| P2 · Ordem dos locks | HTTP e SQL direto bloqueiam venda e produtos vendidos, em ordem de UUID, antes do caixa. O HTTP também pré-bloqueia os destinos de estoque antes do caixa. No SQL direto, um destino ou saldo em disputa retorna `55P03` para rollback e nova tentativa da transação completa. A disputa entre vendas distintas com produto e caixa comuns foi observada com `pg_blocking_pids`. |
| P2 · FKs Prisma | O schema mapeia ator, caixa, chave da venda, unidade vendida, local de inspeção e demais relações de pós-venda com as ações referenciais do PostgreSQL. O `migrate diff` preservou as FKs de pós-venda. O catálogo confirmou `DEFERRABLE INITIALLY DEFERRED` na FK da chave. O SQL mantém esse atributo, que o Prisma não representa. |

Migrations corretivas [20261215050000_pos_venda_reposicao](../../backend/prisma/migrations/20261215050000_pos_venda_reposicao/migration.sql) e [20261215060000_pos_venda_privacidade_recibos](../../backend/prisma/migrations/20261215060000_pos_venda_privacidade_recibos/migration.sql). As migrations já commitadas foram preservadas.

Contratos atualizados em [Vendas](../../backend/src/vendas/CONTRATOS.md), [Caixa](../../backend/src/caixa/CONTRATOS.md) e [Estoque](../../backend/src/estoque/CONTRATOS.md).

## Resultados

Comandos npm executados em `backend/`. Postman e Git executados na raiz.

| Verificação | Classificação | Resultado |
|---|---|---|
| `npm run prisma:validate` | Aprovada | Schema válido. |
| `npm run lint` | Aprovada | Um aviso preexistente `typescript(unbound-method)` em `src/caixa/caixa.service.spec.ts:106`. |
| `npm run typecheck` | Aprovada | TypeScript com saída 0. |
| `npm run build` | Aprovada | Prisma Client 7.10.1 regenerado no prebuild e compilação Nest concluída. |
| `npm test` | Aprovada | 62 arquivos, 671 aprovados e 1 ignorado. |
| `npm run test:e2e` | Aprovada | 4 arquivos, 32 aprovados. |
| `npm run test:persistence:isolated -- --vendas-migration-proof` | Aprovada | 24 arquivos, 640 aprovados e 1 ignorado em 239,64 s no Vitest. PostgreSQL 18 descartável, com remoção do contêiner e do volume. |
| Prova incremental de migrations | Aprovada | Preservação incremental de dados e da venda concluída preexistente. Diff de FKs e deferimento confirmados. |
| Instalação limpa das migrations | Aprovada | 74 migrations aplicadas a uma base vazia separada da prova incremental. |
| `node postman/validate-collection.cjs` | Aprovada | Validação estática de 26 controllers, 128 rotas únicas, 145 requisições, 9 exemplos e 47 variáveis. |
| `git diff --check` | Aprovada | Diff e arquivos novos conferidos. |
| Frontend | Não executada nesta rodada | O extrato de caixa continua consumindo o mesmo contrato de movimentos. Nenhum código, contrato consumido ou dependência da MVP-19 no frontend mudou desde a validação anterior, que aprovou 390 testes, lint, typecheck e build. |

## Limites da validação

- O unitário de R2 depende de `OS_R2_DEV_TEST=true`. O smoke de navegador na persistência depende de `KORUS_BROWSER_SMOKE=1`. Foram os dois testes ignorados nas respectivas suítes.
- Uma interrupção deixou parte da primeira rodada sem resultado final. O ambiente descartável interrompido foi removido. Na retomada houve uma execução unitária redundante com o mesmo resultado. A tabela registra apenas uma contagem por suíte.
- A primeira regressão completa teve 639 aprovados, um ignorado e uma falha. A guarda já rejeitava a escrita externa, mas retornava uma mensagem diferente da RLS esperada pelo teste de estoque. O ajuste conservou a rejeição com SQLSTATE `42501` e restaurou a mensagem de RLS. A reexecução completa aprovou os 640 casos aplicáveis.
- O teste concorrente observou a ordem dos bloqueios no cenário coberto. A instalação e as provas foram feitas em bases descartáveis. A validação Postman foi estática.
