# MVP-18 · Conclusão atômica de venda, pagamentos e caixa

[Issue #87](https://github.com/korus-erp/korus-erp/issues/87) · 15/12/2026 · validação técnica local

## Base e escopo

Branch local `feat/mvp-18-conclusao-pagamentos`, criada diretamente de `origin/developer` em `02d66acdc1db0a86a0351fc69420b48024c799fa`. O PR #125 já incorporava a MVP-17, inclusive `8b93d82e9f4a66e0c5d1a06d72257dba52902a3d`. A referência local `developer` estava em `f246a14`. Não houve empilhamento, merge local, rebase, commit, push, PR ou deploy.

Fontes conferidas em seus caminhos vigentes — Documento 01 v1.0, Documento 02 v1.8, Documento 03 v1.11, AIP v1.1, contratos de Vendas, Estoque, Caixa e OS e relatórios das MVPs 15–17. As versões históricas na issue são anteriores aos cabeçalhos atuais. O SSD citado no AIP está ausente. Aplicam-se VND-01–09, DC-03/05/10, LF-01, RC-01, regras de auditoria e as decisões complementares D18-01–05 no limite da #87.

## Resultado funcional e aceite

O [contrato HTTP](../../backend/src/vendas/CONTRATOS.md) descreve o POST de conclusão, seus corpos, a projeção do recibo e os erros. A rota é `/empresas/:empresaId/filiais/:filialId/vendas/:vendaId/conclusao`. O sucesso devolve 200 com venda, carrinho e indicador de repetição.

| Critério da #87 | Implementação | Evidência reproduzível |
| --- | --- | --- |
| Atomicidade de estoque, caixa e auditoria | Uma transação humana de escrita. Participantes Prisma compartilham a conexão. Os efeitos incluem o recibo, a auditoria e os vínculos verificados no commit. | Em [Vendas HTTP/PostgreSQL](../../backend/test/vendas.persistence.e2e-spec.ts), os quatro casos de rollback injetam falhas no movimento de estoque, no financeiro, na auditoria e em trigger de constraint diferido. Verificam estado, saldo, reserva, pagamentos, chaves, auditoria e retentativa. |
| Caixa fechado entre seleção e comando | Bloqueio do caixa original pela função de Caixa. O vencedor do fechamento impede a baixa e o pagamento com 409. | Duas ordens em conexões independentes. Se a conclusão vence, o fechamento inclui a receita e não apura divergência. Se perde, a reserva fica intacta. |
| Meios mistos e troco | Valor total por cartão, confirmação manual, 1–99 parcelas só no crédito, alocação em espécie por ordem e 50 entradas no máximo. | [Cálculo puro](../../backend/src/vendas/conclusao.spec.ts) cobre 3000 − 2200 = 800 líquidos de 1000 com 200 de troco. Teste integrado soma fundo 1, OS 2 e venda 10 em espécie, retira 12 e fecha em 1. PIX 4,70 e dois créditos de 5 completam a venda de 24,70. Uma entrada tem líquido zero. |
| Repetição e concorrência | Hash normalizado, chave por empresa, ator e filial, chave filha por item e por ordem de pagamento. Unicidades de item baixado, movimento de pagamento e posição do pagamento. | Duas conclusões com mesma chave produzem um original e um replay. Com outra chave a segunda recebe 409. Uma única baixa e auditoria. Replay após prazo e fechamento, colisão por corpo e ator, revogação de sessão. |

## Achados da auditoria

O pedido informa as quantidades de P0 e P1, sem fornecer uma tabela de IDs individuais. A organização abaixo agrupa os achados descritos por efeito técnico para a revisão.

| Grupo | Tratamento |
| --- | --- |
| P0 · consumo | `korus_saldo_reserva` preserva o disponível, reduz físico e reservado sem sobrescrever saldo e mantém o tamanho da reserva. |
| P0 · baixa definitiva | SAIDA/REDUCAO com vínculo composto e único de item. A exceção de disponível constante não vale para as saídas comuns. |
| P0 · pagamentos | Enums separados, pagamentos individuais, vínculo composto com movimento, chave filha, confirmação e anexação ao caixa de origem. |
| P0 · apuração | Saldo e totais no adaptador, limite da sangria e recálculo de fechamento em SQL incluem o tipo de venda, separado de OS e fundo. |
| P0 · transação | Venda, política, estoque, caixa e prazo revalidados. Recibo e auditoria na mesma transação. Falhas inclusive no commit revertem tudo. |
| P0 · integridade | Constraints e triggers diferidos verificam consumo, movimento, valores, aprovação, política, rateios, autor, recibo e auditoria. |
| P1 · aprovação | Detalhe histórico usa a fotografia persistida. A fila distingue venda concluída da pendência sujeita a expiração ou troca de política. |
| P1 · identidade | Consulta inclui os UUIDs consumidos. A saída deixa a unidade sem posição atual e preserva IMEIs. |
| P1 · custos | Trigger de conclusão insere por SELECT sem RETURNING, sem grant de INSERT para runtime. A policy limita leitura ao administrador. |
| P1 · precisão | BigInt, HALF_UP, erro de arredondamento com sinal, ordem estável e teste de conservação para descontos e acréscimos. O agregado suporta 49.999.999.999,50. |
| P1 · concorrência | Bloqueios ordenados, saldos e reservas conferidos, inclusive várias linhas do mesmo produto e local. |
| P1 · escopo | Sessão e propriedade validadas inclusive no replay, escrita local e consulta administrativa consolidada sob RLS. Sem rota consolidada nova. |
| P1 · idempotência | Recibo histórico sem custos ou identificadores pessoais completos, recuperação antes de verificar a versão corrente e chaves filhas separadas por participante. |
| P2 · integração | Contratos, inventário e exemplo Postman, limpeza explícita das fixtures, prova incremental, indicação da incompatibilidade visual e instruções de recuperação manual. |

## Ordem de bloqueio e provas

1. O executor autorizado revalida sessão e vínculos. A chave de Vendas serializa tentativas da empresa, incluindo colisão com as políticas. O replay autorizado termina antes das validações de estado, versão, prazo ou caixa corrente.
2. A linha de venda serializa edições, cancelamento, conclusão e expiração. A política comercial é bloqueada em modo compartilhado. Sua revisão usa lock exclusivo sem bloquear as vendas.
3. As chaves filhas são derivadas por SHA-256 do comando com namespace de estoque e ID do item ou namespace de caixa e posição. Antes dos recursos físicos, o adaptador ordena os UUIDs e usa o mesmo par de hashes de empresa e chave usado por Caixa e Estoque. Isso evita inverter a ordem dos comandos que primeiro disputam a chave.
4. Produtos distintos por UUID, pares local/produto em ordem de local e produto, saldos agregados por produto, unidades e reservas em ordem de UUID. O participante verifica a composição antes do consumo. Os locks de produto também serializam a conferência física e o uso por OS.
5. O caixa original aberto é o último recurso de negócio. O relógio do PostgreSQL é consultado depois das esperas, antes de finalizar e ao fim do callback. O trigger de conclusão confere o caixa e o prazo outra vez. A atualização condicional sem linha significa conflito. Não há liberação persistida em uma tentativa revertida.

A suíte usa uma conexão independente de controle e exige observar a cadeia de PIDs com `pg_blocking_pids` antes de soltar a barreira. Inverte a ordem de fechamento, cancelamento e revisão comercial. Exercita o processador com a venda já bloqueada e com o processador vencedor. Em uma espera pelo caixa a reserva vence, o processador pula a venda com SKIP LOCKED, o POST falha com 409 e a próxima execução libera uma única vez. A prova não exclui todos os deadlocks possíveis, sobretudo com colisões de hashes, índices únicos e locks implícitos de FKs e triggers.

## Persistência e segurança

- [Enums](../../backend/prisma/migrations/20261215010000_pagamento_venda/migration.sql) e [integridade da conclusão](../../backend/prisma/migrations/20261215020000_conclusao_venda/migration.sql) são incrementais. A aplicação não requer credencial privilegiada. As funções de trigger com privilégios do proprietário têm caminho de busca fixo e execução pública revogada.
- O banco valida o vínculo do movimento com pagamento, filial, empresa, venda, caixa, meio e líquido. O runtime não pode excluir nem editar os registros históricos. A prova de associação cruzada verifica a recusa por unicidade no runtime e, separadamente, a FK composta com a conexão de preparação do banco descartável.
- O custo nulo é representado pela ausência de linha em `custos_itens_venda`. A prova com custo altera o cadastro depois da venda e verifica o valor histórico para o administrador e a omissão no detalhe, histórico e recibo do operador. Consulta em READ_ONLY é exercitada com contexto administrativo no PostgreSQL. O escopo da #87 não inclui criar a rota consolidada adiada pela #111.
- A [prova incremental](../../backend/test/vendas-migration-proof.mjs) usa shadow separado, incluindo usuário, filial, OS, proposta, auditoria, caixa, venda, saldo, reserva ativa e revisão de política antes do upgrade. O banco limpo recebe a cadeia completa. As listas de TRUNCATE das 22 suítes afetadas incluem pagamentos sem recorrer a CASCADE.

## Verificações de 15/12/2026

| Verificação | Resultado | Evidência |
| --- | --- | --- |
| `npm.cmd run prisma:validate` | Aprovada | Schema válido. |
| `npm.cmd run prisma:generate` | Aprovada no prebuild final | Prisma Client 7.10.1 gerado e formatado. |
| `npm.cmd run typecheck` | Aprovada | Sem erros. |
| `npm.cmd run lint` | Aprovada com aviso | Saída 0, aviso prévio `typescript(unbound-method)` em `src/caixa/caixa.service.spec.ts:106`, arquivo sem alteração. |
| `npm.cmd test` | Aprovada | 61 arquivos, 658 aprovados e 3 ignorados de 661. Os casos condicionais são dois de Linux e um de armazenamento R2. |
| `npm.cmd run test:e2e` | Aprovada | 4 arquivos, 32 de 32. Os testes HTTP de conclusão usam o banco real na suíte de persistência. |
| `npm.cmd run test:persistence:isolated -- --vendas-migration-proof` | Aprovada | Upgrade em shadow e 70 migrations no banco limpo. PostgreSQL 18, runtime restrito. Última execução com 24 arquivos aprovados, 602 testes aprovados e 1 ignorado de 603, 389,94 s no Vitest. O caso de navegador depende de `KORUS_BROWSER_SMOKE=1`. O runner removeu o contêiner e o volume. |
| `npm.cmd run build` | Aprovada | Prebuild e compilação Nest na árvore principal. |
| `node postman/validate-collection.cjs` | Aprovada | 26 controllers, 124 rotas únicas, 141 requisições, 9 exemplos e 45 variáveis. Validação estática. |
| `git diff --check` | Aprovada | Sem erros nos rastreados. Os seis arquivos novos também foram verificados separadamente quanto a espaços finais. |
| Frontend, cobranças externas e produção | Não executada | Fora do escopo. |

**Ocorrências durante a validação.** A primeira validação Prisma recusou uma relação inversa singular sem unicidade composta no lado do pagamento. O schema usa uma coleção inversa e o banco mantém a unicidade de `movimento_id`. As tentativas iniciais de geração e build falharam na regravação de arquivos pelo Prettier no Windows com erro UNKNOWN. Na execução aprovada, um import temporário via NODE_OPTIONS repetiu apenas escritas do Prettier com esse erro. Sem alterar scripts, dependências ou etapas de compilação. Arquivos gerados idênticos ao HEAD recuperaram a terminação de linha original.

As execuções focadas passaram com 36, depois 37 e depois 58 casos em fases distintas. Uma rodada intermediária teve 51 aprovados e um timeout da MVP-17. A primeira montagem da prova ampliada tentou trocar o controle imutável de um produto. O banco recusou e a fixture passou a usar outro produto. Duas regressões seguintes excederam os cinco segundos no teste anterior de catálogo com UUIDs. A primeira registrou também saída inesperada de um worker do Vitest (599 aprovados, 1 falha, 1 ignorado e um erro), a outra registrou 600 aprovados, 1 falha e 1 ignorado. A versão final usa subconsulta não correlacionada na policy para permitir ao PostgreSQL validar o contexto uma vez por instrução, inclui o teste de 50 PIX positivos e passou com as asserções e limites de tempo originais. A variação de duração continua sendo um risco local. Houve aviso de depreciação de consultas simultâneas no mesmo cliente pg e aviso do Vite sobre o plugin de caminhos.

## Pendências

### Ressalvas não bloqueantes da revisão independente

O parecer recebido aprovou os commits locais com 0 P0, 0 P1, 3 P2 e 3 P3. O consolidado informado registra 1.292 testes aprovados e 4 ignorados, com os quatro critérios de aceite atendidos. As contagens de execução local constam na seção de verificações.

- P2-1 · MVP-19 (#88) — complementar GET `/:vendaId` com pagamentos, dinheiro recebido, troco, ator da conclusão e rateios dos itens, preservando a proteção dos custos. A conformidade normativa integral desse GET permanece pendente.
- P2-2 · MVP-19 (#88) — adicionar índices e unicidades necessários às consultas e referências de estornos por venda.
- P2-3 · MVP-19 (#88) — evoluir `venda_final_chk` para estados posteriores à conclusão, preservando snapshots. Introduzir `ESTORNO_VENDA` e tratar esperados negativos dos meios eletrônicos conforme as regras normativas.
- MVP-20B (#90) — corrigir a classificação de `PAGAMENTO_VENDA` no extrato de caixa e tratar a materialização das transições comerciais no PDV. Resolver as pendências de consulta e integração antes da disponibilização ao cliente.
- P3-1 · manutenção futura — uniformizar a ordenação de UUIDs em `prepararConsumo`. Os demais achados P3 permanecem não bloqueantes conforme o parecer recebido, sem detalhamento individual fornecido nesta solicitação.

A MVP-19 (#88) deve aplicar os limites de valor e quantidade históricos, o resíduo da última unidade devolvida, estornos, destinação e inspeção. O frontend permanece intacto. A MVP-20B (#90) precisa corrigir `extratoCaixa`, que pode totalizar e exibir PAGAMENTO_VENDA como reforço de fundo, antes da integração com clientes.

O banco não estorna uma cobrança eletrônica externa. Em resposta incerta, recuperar o comando pela mesma chave e corpo antes de cobrar de novo. Divergência com o estabelecimento exige conciliação manual. Não houve cobrança real, integração bancária, ensaio de perda física da rede ou homologação de produção.

## Arquivos para revisão

As duas migrations estão vinculadas acima. Demais alterações locais agrupadas por diretório, incluindo os arquivos novos.

- `backend/prisma/` — `schema.prisma`.
- `backend/src/caixa/` — `CONTRATOS.md`, `caixa.repository.ts`, `caixa.service.ts`, `caixa.ts`, `prisma-caixa.repository.ts`.
- `backend/src/estoque/` — `CONTRATOS.md`, `estoque.repository.ts`, `prisma-estoque.repository.ts`, `prisma-reservas-venda.ts`.
- `backend/src/generated/prisma/` — `browser.ts`, `client.ts`, `enums.ts`, `models.ts`.
- `backend/src/generated/prisma/internal/` — `class.ts`, `prismaNamespace.ts`, `prismaNamespaceBrowser.ts`.
- `backend/src/generated/prisma/models/` — `CaixaMovimento.ts`, `ItemVenda.ts`, `ItemVendaUnidade.ts`, `MovimentoEstoque.ts`, `PagamentoVenda.ts`, `Venda.ts`.
- `backend/src/vendas/` — `CONTRATOS.md`, `calculo-comercial.ts`, `conclusao.spec.ts`, `conclusao.ts`, `prisma-comercial.ts`, `prisma-vendas.repository.ts`, `venda.ts`, `vendas.controller.ts`, `vendas.repository.ts`, `vendas.service.ts`.
- `backend/test/` — `administradores.persistence.e2e-spec.ts`, `audit.persistence.e2e-spec.ts`, `auth.persistence.e2e-spec.ts`, `authorization.persistence.e2e-spec.ts`, `bootstrap-super-admin.persistence.e2e-spec.ts`, `caixa.persistence.e2e-spec.ts`, `catalogo-bff.persistence.e2e-spec.mjs`, `categorias.persistence.e2e-spec.ts`, `dev-seed.persistence.e2e-spec.ts`, `empresa-dashboard.persistence.e2e-spec.ts`, `empresas-administrativas.persistence.e2e-spec.ts`, `empresas.persistence.e2e-spec.ts`, `estoque.persistence.e2e-spec.ts`, `identidades.persistence.e2e-spec.ts`, `operacionais.persistence.e2e-spec.ts`, `ordens-servico.persistence.e2e-spec.ts`, `produtos.persistence.e2e-spec.ts`, `rls.persistence.e2e-spec.ts`, `super-admin-dashboard.persistence.e2e-spec.ts`, `tenant-transactions.persistence.e2e-spec.ts`, `unidades-fisicas.persistence.e2e-spec.ts`, `vendas-migration-proof.mjs`, `vendas.persistence.e2e-spec.ts`.
- `docs/testes/` — `mvp-18-validacao-final.md`.
- `postman/` — `COBERTURA.md`, `Korus.postman_collection.json`.

## Estado de entrega e reprodução

A árvore contém 55 arquivos rastreados alterados e seis arquivos novos da #87. O índice permanece sem alterações preparadas. Foram preservados os quatro arquivos locais preexistentes `frontend/.21st/DESIGN.md`, `frontend/.vercelignore`, `frontend/src/features/session/AUTH-LOGIN-STATUS.md` e `korus-issues.json`. Sem mudança em frontend, especificações, README ou .github.

1. Na raiz, revisar `git status --short --branch`, `git diff` e os arquivos novos listados acima. Conferir especialmente as funções de commit e a janela de DDL dos índices e FKs em bases com volume.
2. Em `backend/`, com Docker ativo e dependências do projeto presentes, reproduzir os comandos da tabela. O runner de persistência cria seus próprios bancos descartáveis.
3. Na raiz, executar `node postman/validate-collection.cjs` e `git diff --check`. Conferir os fluxos manuais apenas em ambiente autorizado. A decisão de integração fica para a revisão técnica.
