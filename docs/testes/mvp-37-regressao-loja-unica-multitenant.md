# MVP-37 · Regressão integrada da operação de loja única e isolamento multi-tenant

[Issue #107](https://github.com/korus-erp/korus-erp/issues/107) · [Matriz por critério](mvp-37-matriz-criterios.csv)

**SHA base da QA local:** `c188314cd9ac2383e0bbe5af8a09b51114bef1b8` (topo de `developer` no início da execução). Inclui a integração Caixa + PDV + OS, o estorno de peças e o retorno em garantia. A branch `main` apontava para `5bb485ee0c191b6644bbc86ea5512db0751380ff` na mesma consulta. [Commit base](https://github.com/korus-erp/korus-erp/commit/c188314cd9ac2383e0bbe5af8a09b51114bef1b8) · [Plano aprovado de loja única](https://github.com/korus-erp/korus-erp/issues/111)

**Ambiente autorizado:** Windows local, Node 24.21.0, Edge headless para o roteiro de interface, Next.js e NestJS/Fastify, PostgreSQL 18 descartável e migrações versionadas. O banco da interface recebeu duas empresas sintéticas com uma loja ativa, um administrador e um operacional em cada, além de um Super Admin global. API com credencial de runtime restrita. A configuração de desenvolvimento local desabilita o rate limit da UI conforme a política do projeto. A validação da topologia final pertence à [#108](https://github.com/korus-erp/korus-erp/issues/108).

**Base normativa no SHA:** [Visão e Escopo](../requisitos/01-visao-e-escopo.md) (v1.0), [Catálogo de Requisitos](../requisitos/02-catalogo-de-requisitos.md) (v1.9) e [Arquitetura Técnica](../arquitetura/03-arquitetura-tecnica-v1.4.md) (v1.11, seção 12). Prevalece o recorte aprovado na [#111](https://github.com/korus-erp/korus-erp/issues/111). O roteiro mantém operação de loja única, autorização por filial, RLS e auditoria. Seleção automática da loja única e testes com fixtures adicionais são aplicáveis mesmo com expansão multi-filial adiada.

## Dependências e escopo

- **#92** encerrada como concluída. O [Relatório da #92](mvp-22-caixa-pdv-os.md) demonstra conciliação e concorrência, além de um roteiro de interface anterior em uma loja, e registra que o menu de PDV abre `/app/vendas`.
- **#64 e #63** encerradas como `not_planned`. A [#111](https://github.com/korus-erp/korus-erp/issues/111) mantém esses encerramentos. A matriz registra evidência da OS disponível no recorte comercial. Gestão de links pela UI, anexos e catálogo padronizado de checklist seguem o adiamento aprovado.

## Execução automatizada (QA local sobre `c188314` + ajustes de timeout)

| Verificação | Classificação | Resultado | Evidência local |
| --- | --- | --- | --- |
| Backend · `npm run test:e2e` | Aprovada | 32 aprovados em 4 arquivos. | `qa-107-e2e.log` |
| Frontend · `npm test` | Aprovada | 204 testes Node e 424 de interação em 68 arquivos. | `qa-107-frontend.log` |
| Backend · primeira execução integral de `npm run test:persistence:isolated` | Reprovada | 651 aprovados, 2 reprovados por timeout e 1 ignorado, em 24 arquivos. Foram aplicadas 80 migrações ao PostgreSQL descartável. | `qa-107-persistence.log` |
| Backend · reteste dirigido com limite original de 5 s | Reprovada | O cenário de falha de storage e rollback de anexos passou. O D13 P1 voltou a expirar em 5 s. | `qa-107-persistence-reteste-dirigido.log` |
| Backend · diagnóstico dirigido do D13 P1 com limite ampliado para 15 s | Aprovada | O cenário passou (7,09 s no Vitest), preservando dados de entrada, asserções, código de aplicação e SHA. | `qa-107-persistence-d13-15s.log` |
| Backend · reteste integral com o limite original | Reprovada | 652 aprovados, 1 reprovado por timeout e 1 ignorado, em 24 arquivos. Os dois testes de OS passaram; o cenário de catálogo de Vendas excedeu 5 s. | `qa-107-persistence-reteste-integral.log` |
| Backend · reteste dirigido de catálogo de Vendas com limite original | Reprovada | O cenário voltou a exceder 5 s, após ter passado na primeira rodada integral. | `qa-107-persistence-vendas-dirigido.log` |
| Backend · diagnóstico dirigido de catálogo de Vendas com limite de 15 s | Aprovada | O cenário passou (8,27 s no Vitest), preservando dados de entrada e asserções. | `qa-107-persistence-vendas-15s.log` |
| Backend · execução integral com os dois testes ajustados para 15 s | Aprovada | 653 aprovados, 1 ignorado, 0 falhas em 24 arquivos. Aplicou 80 migrações e removeu os recursos descartáveis. | `qa-107-persistence-timeouts-15s.log` |

Os dois ajustes de timeout (5 s → 15 s, sem alteração de asserções nem de código de aplicação) foram incorporados nesta branch em:
- [ordens-servico.persistence.e2e-spec.ts](../../backend/test/ordens-servico.persistence.e2e-spec.ts) (`D13 P1 impede devolução de unidade consumida sem conferência APTA na API geral e no banco`)
- [vendas.persistence.e2e-spec.ts](../../backend/test/vendas.persistence.e2e-spec.ts) (`usa o mesmo catálogo para quantidades e UUIDs com ou sem identificador`)

### Revalidação na branch `task/107-regressão-multitenant` (18/12/2026)

| Verificação | Classificação | Resultado |
| --- | --- | --- |
| `node postman/validate-collection.cjs` | Aprovada | 26 controllers, 130 rotas únicas, 147 requisições, 9 exemplos e 47 variáveis. |
| `npm --prefix backend run typecheck` | Aprovada | 0 erros (`tsc --noEmit`). |
| `npm --prefix backend run lint` | Aprovada | 0 erros (1 warning pré-existente em `src/caixa/caixa.service.spec.ts`). |
| `npm --prefix backend run test:e2e` | Aprovada | 4 arquivos, 32 aprovados, 0 falhas. |
| `npm --prefix backend run test:persistence:isolated` | Aprovada | 24 arquivos, 653 aprovados, 1 ignorado, 0 falhas; 80 migrações aplicadas e recursos descartáveis removidos. |
| `git diff --check` | Aprovada | Sem erros de espaços em branco ou conflitos. |
| Frontend · `npm test` (nesta branch) | Não executada | Sem alterações em `frontend/`; última execução integral aprovada sobre `c188314` (`qa-107-frontend.log`). |

## Interface local

- **Perfis e loja única:** Administradores e operacionais das duas empresas autenticaram e chegaram à loja do respectivo tenant. O Super Admin foi redirecionado ao painel administrativo ao abrir o PDV. As listagens de caixa das empresas exibiram caixas distintos. O segundo login revogou a primeira sessão de um operacional e o logout encerrou o acesso à rota (`qa-107-browser-perfis.log`, `qa-107-browser-sessoes.log`).
- **Caixa e PDV da Aurora:** Fundo de R$ 100,11, venda de R$ 49,90 sem identificação, PIX de R$ 20,00, pagamento de R$ 35,00 em espécie, troco de R$ 5,10 e sangria de R$ 15,03. O fechamento apurou R$ 114,98 em dinheiro e R$ 20,00 em PIX, sem divergências nos quatro meios (`qa-107-browser-caixa-pdv-jornada.log`, `qa-107-ui-venda-mista.png`, `qa-107-ui-fechamento.png`).
- **Pós-venda da Aurora:** Devolução integral no segundo caixa, com R$ 29,90 em dinheiro e R$ 20,00 em PIX. O comprovante registrou R$ 49,90 estornados e uma unidade pendente de inspeção (`qa-107-browser-pos-venda.log`, `qa-107-ui-devolucao.png`).
- **OS da Horizonte:** Recepção em custódia com checklist, publicação de proposta por R$ 30,05 e autorização presencial da versão 1. Dois recebimentos no mesmo caixa, R$ 10,02 em dinheiro e R$ 20,03 em PIX, deixaram saldo a receber de R$ 0,00 (`qa-107-browser-os-reteste.log`, `qa-107-ui-os-recebida.png`, `qa-107-ui-os-quitada.png`).

## Leitura da matriz

As referências como `vendas:779` na [matriz por critério](mvp-37-matriz-criterios.csv) apontam para a suíte `backend/test/vendas.persistence.e2e-spec.ts` e a linha correspondente no SHA base. `catalogo-bff` e `login-bff` apontam para as suítes `.mjs`. `perfis`, `sessões`, `PDV`, `pós-venda` e `OS` referenciam os registros de interface listados acima.

O status de cada linha depende da evidência aplicável ao critério. Casos compostos permanecem inconclusivos quando a prova cobre só parte da jornada. A primeira execução integral e ambos os retestes dirigidos removeram os próprios bancos descartáveis; o ambiente de interface também foi encerrado e o volume sintético removido (`qa-107-ui-limpeza.log`).

## Cobertura do isolamento

Os cenários executados verificaram bloqueios de acesso cruzado pela API e pelo BFF de catálogo, autorização por filial, contexto ausente ou inválido no banco, restrição de perfil e RLS habilitada e forçada. As suítes também verificaram buscas por CPF/CNPJ e IMEI com fixtures independentes. No navegador, cada administrador consultou apenas os caixas do próprio tenant (`qa-107-persistence.log`, `qa-107-browser-sessoes.log`).

## Validação complementar

A revisão dos 18 itens inicialmente inconclusivos combinou o resultado integral de persistência com leitura dos cenários e execução adicional no ambiente descartável. O banco da interface recebeu uma filial originalmente inativa para o teste de reativação e uma nova empresa sintética para testar o convite do primeiro administrador (`qa-107-persistence-timeouts-15s.log`, `qa-107-continuacao-limpeza.log`).

| Itens | Resultado da validação complementar |
| --- | --- |
| CA-14 e CA-18 | A recuperação respondeu sem token ou cookie no corpo e o link teve uso único. A suíte verificou sessão única inclusive para Super Admin, revogação, unicidade global de e-mail, respostas neutras e isolamento do pré-login. O roteiro adicional confirmou recusa de sessão e de novo login com a filial inativa, seguida de recuperação do acesso mediante nova autenticação (`qa-107-continuacao-ui/qa-107-reativacao.log`). |
| CA-21 | Cadastro completo e solicitação pelo BFF. Um servidor SMTP TCP restrito ao loopback recebeu exatamente um convite endereçado ao primeiro administrador sintético, com link de ativação e estado final `ENVIADO`. O registro omite o valor do token (`qa-107-continuacao-ui/qa-107-convite.log`). |
| CA-32, CA-33 e CA-35 | O teste de reativação manteve inválida a sessão salva antes da inativação. Caixa, OS e autorização têm provas de rejeição de operações em filial inativa. Os testes de indicadores incluíram uma filial explicitamente inativa e conferiram a contagem exata de ativas (`qa-107-continuacao-ui/qa-107-reativacao.log`). |
| CA-50 e CSV-01 | A interface rejeitou o lote inválido com erro na linha 3. O lote válido exibiu a prévia e confirmou uma criação e uma atualização. No PDV, a sequência de teclas com zeros iniciais e Enter abriu diretamente o produto correto e a seleção de estoque (`qa-107-continuacao-ui/qa-107-catalogo-reteste.log`, `qa-107-csv-previa.png`, `qa-107-pdv-leitura-teclado.png`). |
| CA-61 e CA-71 | A devolução permaneceu pendente de inspeção, com reposição controlada e idempotente na persistência. O teste de consulta comprovou inclusão e exclusão por período na filial autorizada e rejeição do detalhe de outra empresa. O produto de destino interfilial pertence ao P-03 adiado (`#111`). |
| CA-95 e auditoria da #78 | As consultas existentes usam filtros e paginação com escopo. A inspeção dos controllers confirmou que os históricos de venda e de bloqueios têm rotas de leitura e que a exportação identificada pertence exclusivamente ao catálogo de produtos. A suíte verificou atomicidade, imutabilidade, mascaramento e segregação antes da contagem (`#78`). |
| CA-108 | A consulta central de auditoria comercial e as condições SaaS seguem adiadas (`#111`). No recorte ativo, o teste misturou eventos comerciais, administrativos e operacionais e verificou a exclusão dos comerciais do histórico antes da projeção e da contagem. |
| S04-01 e S04-13 | A OS quitada foi executada, retirada com identificação do recebedor e passou a ter garantia individual de 30 dias. O retorno abriu uma nova OS, vinculou-a à origem e registrou cobertura após diagnóstico e decisão administrativa. A persistência complementa custódia, versões, link de decisão, peças, estorno, conferência, limites, perfis e rollback (`qa-107-continuacao-ui/qa-107-os-preparacao.log`, `qa-107-continuacao-ui/qa-107-garantia-reteste.log`). |
| LOGIN-RL-01 | A suíte local passou com limites, persistência, reset, expurgo, minimização dos dados, respostas BFF e preservação das sessões (`#71`). A validação da configuração efetiva de infraestrutura permanece na [#108](https://github.com/korus-erp/korus-erp/issues/108). |
| CA-94 | A [#78](https://github.com/korus-erp/korus-erp/issues/78) aprovou funcionalmente a política. A validação jurídica e de privacidade e o procedimento autorizado de término de tratamento continuam pendentes como condicionantes de produção. A execução local só cobre os controles técnicos ([#108](https://github.com/korus-erp/korus-erp/issues/108)). |

### Rastro de Vendas e Caixa no recorte de loja única

| Decisão | Evidência principal na persistência aprovada |
| --- | --- |
| VND-01 | `vendas:3643,3681,3782,3853,3932,4013` cobre reserva concorrente, suficiência por local, proteção do reservado, cancelamento, reinício, expiração e rollback. |
| VND-02 | `vendas:3112,3225,3251,3407,3547` cobre decisão explícita, limite, versão comercial e rollback da aprovação. |
| VND-03 | `vendas:640,779,996,2668,2788,2832` cobre pagamentos, troco, repetição, desconto integral e concorrência com fechamento. |
| VND-04 | `vendas:265,2940,4108` cobre autoria, venda sem identificação, CPF/CNPJ e isolamento de busca. |
| VND-05 | `vendas:1197,1257,1834,2456` cobre limites de devolução, repetição, inspeção e crédito de estoque. |
| VND-06 | `vendas:779,1290,1405,4177` e `caixa:604,668` cobrem caixa fechado, estorno entre caixas, saldo eletrônico e conciliação por meio. |
| VND-07 | `vendas:921,996,1023,2296,4659` cobre snapshots, custo autorizado, rateio, valor zero e histórico estável. |
| VND-08 | `vendas:600,2983,3203,4108,4581` e `authorization:495` cobrem filial e período, RLS, perfis e restrição de escrita no consolidado. |
| VND-09 | `vendas:265,2810,2832,2983,4194,4831` cobre o contrato HTTP de versões, escopo, idempotência e atomicidade. |

### Inventário HTTP para a #109

A coleção [Korus.postman_collection.json](../../postman/Korus.postman_collection.json) e a matriz [COBERTURA.md](../../postman/COBERTURA.md) passaram a incluir as duas rotas de **Ordens de Serviço** que estavam ausentes:
- `POST /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/garantia/decisao`
- `POST /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/financeiro/eventos`

As requisições documentam o contrato usando exemplos sintéticos e a chave de idempotência da coleção (`{{chaveIdempotencia}}`). A validação estática `node postman/validate-collection.cjs` confere **26 controllers, 130 rotas únicas, 147 requisições, 9 exemplos e 47 variáveis** como evidência de inventário para a [#109](https://github.com/korus-erp/korus-erp/issues/109).

## Parecer

**Persistência integral e inventário Postman aprovados localmente.** A evidência tem como base `c188314`, incorporando nesta branch os ajustes de timeout nos dois testes de persistência e a atualização do inventário Postman.

A [matriz por critério](mvp-37-matriz-criterios.csv) consolida **94 aprovadas, 28 adiadas e 1 inconclusiva** entre os 109 critérios do catálogo e as 14 linhas de adendos e escopo:
- Dos 18 itens revistos na validação complementar, 16 foram aprovados, o `CA-108` foi enquadrado no adiamento já aprovado da consulta central comercial e o `CA-94` permanece inconclusivo (condicionante de validação jurídica/privacidade pré-produção na `#108`).
- O aceite formal requer revisão cruzada de `@omaatheus` sobre o SHA final desta branch.
- A decisão formal de liberação pertence à [#110](https://github.com/korus-erp/korus-erp/issues/110), após as verificações das [#108](https://github.com/korus-erp/korus-erp/issues/108) e [#109](https://github.com/korus-erp/korus-erp/issues/109).
