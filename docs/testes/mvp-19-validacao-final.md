# MVP-19 · Validação do pós-venda em 15/12/2026

## Escopo e base

A [issue #88](https://github.com/korus-erp/korus-erp/issues/88) depende da #87 e prepara o backend da #91. A branch local `feat/mvp-19-pos-venda` parte de `7207fff205b224c7df3fa24c31c43ac90b4babdb`, com os quatro commits da MVP-18. A referência publicada da main era `9780dec564dc9c4ee52f8ee0b1fd4d9b92e7a6ba`, sem `backend/src/vendas`. A integração em developer já aparecia na referência local. Nenhuma operação de publicação ou integração foi realizada.

Foram usados os Documentos 01 v1.0, 02 v1.8 e 03 v1.11 da base, o AIP v1.1 e os manuais do projeto. As versões históricas no texto da issue ficaram superadas pelos cabeçalhos locais. O SSD citado no AIP permanece ausente. A inspeção de peças D13-03 serve de referência de integridade, sem dependência funcional de OS.

## Rastreabilidade e provas

| Fonte | Comportamento demonstrado | Evidência local |
|---|---|---|
| RF-140, RN-171, RNF-092, CA-67, VND-01/04/05 | Justificativa, cobertura integral, cancelamento distinto do abandono do carrinho, bloqueio após parcial, fotografia preservada, pós-venda depois do prazo | Testes HTTP de cancelamento, inspeção fracionada e proteção de snapshots |
| RF-141, RN-172/173, RNF-093, CA-68, VND-05/07, DC-03 | Limites acumulados, item removido, unidade removida com vínculo residual, UUID estranho ou repetido, arredondamento exato e saldo final | [Domínio](../../backend/src/vendas/pos-venda.spec.ts) e [HTTP com PostgreSQL](../../backend/test/vendas.persistence.e2e-spec.ts) |
| RF-116/142, RN-143/174, CA-61, LF-01, RC-01, DC-10 | Pendência, aptidão, inaptidão, reposição única, reserva de outro carrinho preservada, exclusão, local inativo, entrada manual, ajuste, reconciliação e alteração SQL recusados sem aptidão | Teste com zero, um ou dois IMEIs e duas vendas do mesmo UUID, testes de produto e local em disputa |
| VND-02/03/06, DC-05 | Desconto integral sem movimento, pagamento misto, troco, teto líquido, dupla alocação, confirmação eletrônica, caixa diferente, sangria, saldo insuficiente, esperado PIX negativo, fechamento anterior preservado | HTTP de caixa, conclusão e pós-venda. Apuração do extrato também coberta no [modelo do frontend](../../frontend/src/features/empresa/caixas/model/caixa.test.ts) |
| VND-08/09, RNF-088, DC-01, AUD-01–06 | Perfis, isolamento empresa/filial, consolidado sem escrita, replay após mudança de perfil, recibos mínimos e auditoria atômica | Sessões HTTP, conexão runtime com contexto local, consultas de RLS e permissões, falhas injetadas e retry |

## Escolhas de implementação

- Cada devolução ou cancelamento tem uma operação própria. Cada inspeção posterior tem uma operação filha e uma versão própria. O cancelamento pré-conclusão mantém o contrato anterior. O prazo do carrinho não expira direitos de pós-venda.
- Em QUANTIDADE, a diferença entre cotas acumuladas em centavos com HALF_UP conserva o líquido independentemente do agrupamento. Para UNIDADES, o valor é o líquido gravado na conclusão da unidade consumida. O DTO normaliza UUIDs, seleção de unidades e parcelas. A ordem das linhas de destinação integra o comando.
- Uma linha física representa um UUID ou uma quantidade. O saldo pendente é a quantidade recebida menos as resoluções. A identificação do ciclo usa venda, item e unidade. O registro apto antecede a ENTRADA na mesma transação. O registro inapto ou pendente não credita estoque.
- O caixa é explícito mesmo com líquido zero. Apenas estornos positivos geram movimentos. O momento efetivo é gravado no caixa de destino. A confirmação manual eletrônica registra o ato do administrador. Não houve comunicação com bancos, TEF ou gateway.
- Foram ajustados apenas o tipo, a classificação e a soma no modelo do extrato e seu teste no frontend. Histórico visual, comprovante, telas e consolidado continuam para a MVP-21.

## Banco e concorrência

1. A [migração dos enums](../../backend/prisma/migrations/20261215030000_estorno_venda/migration.sql) é confirmada antes do uso de ESTORNO_VENDA. A [migração de integridade](../../backend/prisma/migrations/20261215040000_pos_venda/migration.sql) cria `operacoes_pos_venda`, `itens_pos_venda`, `inspecoes_venda` e `estornos_venda`. O runtime recebe SELECT/INSERT sob RLS ENABLE/FORCE e sem UPDATE/DELETE nessas tabelas. O migrador permanece separado do runtime.
2. A [prova incremental](../../backend/test/vendas-migration-proof.mjs) confirma uma venda da #87 com líquido de R$ 10,00, recebimento de R$ 15,00 e troco de R$ 5,00. Compara registros de venda, item, pagamento, movimento financeiro, saída de estoque, reserva e recibo. Exclui apenas a coluna nova de vínculo de inspeção na comparação estrutural. Confere ausência de operações fabricadas. Outra base vazia recebe a cadeia de 72 migrações. Nenhuma migration anterior foi editada.
3. As mutações usam o executor autorizado e uma única TransactionClient. A ordem é chave principal, venda, chaves filhas ordenadas, produtos, pares local/produto, saldos agregados, UUIDs e caixa quando aplicável. O pós-venda lê a política congelada e as reservas já consumidas. A resolução posterior dispensa o caixa. O replay autorizado termina antes da versão e do caixa correntes.
4. Os testes usam uma conexão de controle e `pg_blocking_pids` para observar bloqueios antes de liberar as operações. Cobrem devolução concorrente com devolução, cancelamento, replay, fechamento e sangria, duas inspeções, reposição contra inativação, exclusão e entrada manual. O teste de vencimento aguarda o relógio do PostgreSQL. Essas interações não constituem prova de ausência universal de deadlock.
5. Triggers temporários no banco descartável provocam falhas na venda, linha de retorno, movimento físico, posicionamento de unidade, movimento financeiro, auditoria e commit diferido. Os testes verificam rollback e repetição com a mesma chave. As verificações de commit também exigem os eventos de venda, estorno, inspeção e entrada aplicáveis.

## Verificações

Os comandos npm abaixo partem de `backend/` ou `frontend/` conforme a coluna. A validação Postman e o Git partem da raiz.

| Área | Comando | Classificação | Resultado observado |
|---|---|---|---|
| Backend | `npm.cmd run prisma:validate` | Aprovada | Schema válido |
| Backend | `npm.cmd run build` | Aprovada | Prebuild com Prisma Client 7.10.1 e compilação Nest. Ver observação sobre Windows |
| Backend | `npm.cmd run typecheck` | Aprovada | TypeScript sem erros |
| Backend | `npm.cmd run lint` | Aprovada | Saída 0 com aviso preexistente de unbound-method em `src/caixa/caixa.service.spec.ts:106` |
| Backend | `npm.cmd test` | Aprovada | 62 arquivos, 669 aprovados e 3 ignorados |
| Backend | `npm.cmd run test:e2e` | Aprovada | 4 arquivos, 32 aprovados |
| Backend | `npm.cmd run test:persistence:isolated -- --test-file=vendas.persistence --test-name=MVP-19` | Aprovada | 24 aprovados, 62 fora do filtro, 34,75 s no Vitest. Inclui a barreira de entrada manual e a inspeção fracionada com reserva ativa |
| Backend | `npm.cmd run test:persistence:isolated -- --vendas-migration-proof` | Aprovada | Upgrade incremental e 72 migrations em banco vazio. 24 arquivos, 625 aprovados e 1 ignorado em 350,86 s. Contêiner e volume removidos |
| Git | `git diff --check` e revisão dos arquivos novos | Aprovada | Sem erros de espaços. Índice vazio |
| Frontend | `npm.cmd test` | Aprovada | Etapa Node com saída 0 e Vitest com 390 aprovados em 61 arquivos |
| Frontend | `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build` | Aprovadas | ESLint, geração de tipos, TypeScript e Next.js com saída 0 |
| Postman | `node postman/validate-collection.cjs` | Aprovada | 26 controllers, 128 rotas únicas, 145 requisições, 9 exemplos, 47 variáveis. Validação estática |
| Produção, integração bancária e homologação visual | Fora do escopo | Não executadas | Sem deploy, cobrança ou estorno externo |

## Ocorrências e limites da evidência

- A execução completa iniciou com 23 casos da #88. A versão final da suíte focada estendeu a disputa de unidade e acrescentou o caso de inspeção fracionada. Os números das duas execuções se sobrepõem e não devem ser somados. O teste condicional de navegador depende de `KORUS_BROWSER_SMOKE=1`. Os três unitários ignorados são dois exclusivos de Linux e um de R2. O runner emitiu aviso do pg sobre consultas simultâneas no cliente e o Vite avisou sobre a resolução de caminhos.
- Nas rodadas intermediárias, o teste de rollback tinha delimitador SQL incorreto e a prova de upgrade reutilizava um nome de variável. Ambos foram corrigidos. A entrada manual de unidade vendida chegava ao trigger antes da validação do serviço. O motor passou a verificar o consumo antes do movimento, retornando 409. A policy do pós-venda passou a exigir READ_WRITE também na seleção para atualização. O primeiro typecheck do frontend apontou falta de tipo de retorno no formatador de negativos. A correção foi validada por nova execução.
- A geração inicial do Prisma falhou no Prettier com erro Windows `UNKNOWN` ao reabrir arquivos. Repetir fora do sandbox não resolveu. Como na MVP-18, o build aprovado utilizou um preload temporário via `NODE_OPTIONS` que somente repete `fs.promises.writeFile` em `src/generated/prisma/` para esse erro. A primeira configuração do preload falhou pela interpretação do caminho Windows e foi corrigida. Scripts, dependências e etapas do build permanecem inalterados. O preload não está no repositório. A geração pode voltar a exigir repetição nesse ambiente.
- A validação Postman identificou quatro rotas novas ausentes do inventário. Foram incluídas na coleção e em COBERTURA.md. O parâmetro `:id` da inspeção usa `devolucaoId` e continua usando `aprovacaoId` na decisão comercial. As variáveis adicionadas aos dois ambientes estão vazias.
- Não houve homologação em produção, carga de grandes históricos ou ensaio de cobrança externa. Na implantação, dimensionar a janela de DDL dos índices e FKs. As decisões jurídicas de retenção e privacidade em DC-08/P-01 e os demais temas fora da #88 continuam pendentes.

## Arquivos para revisão

- `backend/prisma/` contém o schema e as duas migrações vinculadas acima. `backend/src/generated/prisma/` contém os exports, enums, tipos internos, cinco modelos atualizados e quatro novos modelos gerados.
- `backend/src/vendas/` contém [o contrato](../../backend/src/vendas/CONTRATOS.md), `venda.ts`, `pos-venda.ts`, `pos-venda.spec.ts`, `prisma-pos-venda.ts`, `prisma-vendas.repository.ts`, `vendas.repository.ts`, `vendas.service.ts`, `vendas.module.ts` e `vendas.controller.ts`.
- `backend/src/caixa/` contém [o contrato](../../backend/src/caixa/CONTRATOS.md), `caixa.ts`, `caixa.repository.ts`, `caixa.service.ts` e `prisma-caixa.repository.ts`.
- `backend/src/estoque/` contém [o contrato](../../backend/src/estoque/CONTRATOS.md), `estoque.repository.ts`, `estoque.service.ts`, `composicao-unidades.ts`, `prisma-composicao-unidades.ts` e `prisma-estoque.repository.ts`. O bloqueio de exclusão está em `backend/src/produtos/prisma-produtos.repository.ts`.
- `backend/test/` contém a prova incremental e 22 suítes com limpeza explícita das novas tabelas. Apenas `vendas.persistence.e2e-spec.ts` também ganhou cenários HTTP e SQL.
- `frontend/src/features/empresa/caixas/model/` contém `caixa.ts` e `caixa.test.ts`. Em `postman/`, a coleção, os dois ambientes, o inventário e o mapeamento de variáveis no validador acompanham as novas rotas.

## Reprodução e revisão técnica

1. Conferir `git status --short --branch`, `git diff` e os arquivos novos. A entrega local tem 62 arquivos rastreados modificados e 10 novos. Os quatro não rastreados anteriores à tarefa foram preservados.
2. Com as dependências existentes, executar os comandos da tabela a partir das pastas indicadas. Usar o runner isolado com Docker para ambas as provas de banco. Não apontar para volume de desenvolvimento, homologação ou produção.
3. Na raiz, conferir Postman, `git diff --check` e as rotas dos três contratos. A revisão cruzada e a decisão de integração ficam com a equipe.
