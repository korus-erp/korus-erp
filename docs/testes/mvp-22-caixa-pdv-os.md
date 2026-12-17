# MVP-22 · Validação integrada de Caixa, PDV e OS

[Issue #92](https://github.com/korus-erp/korus-erp/issues/92)

Foram usadas as revisões vigentes do [Catálogo de Requisitos](../requisitos/02-catalogo-de-requisitos.md)
(1.9) e da [Arquitetura Técnica](../arquitetura/03-arquitetura-tecnica-v1.4.md)
(1.11), especialmente o Domínio 08, os recebimentos de OS do Domínio 09
e a seção 12 de verificações de qualidade.

## Persistência

Os cenários MVP-22 da [suíte de vendas](../../backend/test/vendas.persistence.e2e-spec.ts)
usam sessões autenticadas de Administrador e Operacional, o HTTP NestJS/Fastify e
PostgreSQL 18 descartável. As 77 migrações foram aplicadas com a credencial de
migração. Os comandos de negócio executaram com a credencial restrita de runtime.

Execução dirigida **aprovada** com três cenários MVP-22 no comando
`test:persistence:isolated`.

| Verificação | Resultado esperado e observado |
| --- | --- |
| Venda em dinheiro | R$ 30,00 recebidos, R$ 5,30 de troco e R$ 24,70 lançados. |
| Venda mista | R$ 2,31 em dinheiro, R$ 4,02 em PIX, R$ 3,01 em débito e R$ 3,01 em crédito. |
| OS | Sinal de R$ 2,02 em dinheiro e saldo de R$ 8,03 em PIX no mesmo caixa. A OS registrou dois recebimentos e saldo zero. |
| Segregação | O extrato contém exatamente dez lançamentos, com vínculos distintos para venda e OS. Vendas líquidas de R$ 24,70 e recebimentos de OS de R$ 10,05. Fundo inicial de R$ 50,11 e sangria de R$ 12,04. A devolução parcial estornou R$ 12,35 em dinheiro. |
| Repetições | Reenvios idênticos das duas vendas, dos dois recebimentos de OS e da devolução após o fechamento retornaram os resultados originais sem novos lançamentos. |
| Venda obtém o bloqueio do caixa primeiro | A conclusão registra exatamente uma baixa e um recebimento de R$ 12,35. A tentativa de consumir a última unidade pela OS recebe HTTP 409. O fechamento inclui a venda, cujo movimento ocorreu até o horário do fechamento. |
| Fechamento obtém o bloqueio primeiro | O fechamento apura R$ 0,00. A conclusão e o consumo concorrente recebem HTTP 409. Depois de cancelar a venda, a unidade volta a ficar disponível e pode ser consumida pela OS, sem lançamento financeiro no caixa fechado. |
| Pagamento concorrente de OS | O recebimento enfileirado na mesma corrida recebe HTTP 409 nas duas ordens. A OS continua com R$ 0,00 recebidos. |

| Meio | Esperado | Contado | Diferença |
| --- | ---: | ---: | ---: |
| Dinheiro | R$ 54,75 | R$ 54,74 | −R$ 0,01 |
| PIX | R$ 12,05 | R$ 12,07 | +R$ 0,02 |
| Cartão de débito | R$ 3,01 | R$ 3,01 | R$ 0,00 |
| Cartão de crédito | R$ 3,01 | R$ 3,01 | R$ 0,00 |

As duas corridas aguardam a confirmação dos bloqueios no PostgreSQL antes de
liberar o caixa. Cada cenário verifica a última unidade do mesmo produto e
local, o saldo disponível e reservado, a baixa e o extrato confirmado.

## Roteiro funcional executado em 17/12/2026

Frontend Next.js e backend NestJS/Fastify locais, conectados a um PostgreSQL 18
descartável com dados de demonstração. Sessão de Administrador na Loja 1 da
Korus Demonstração Aurora.

| Etapa | Evidência observada | Resultado |
| --- | --- | --- |
| `/app/caixas` | Caixa `3F14F82B` aberto com fundo de R$ 100,11. | Aprovada |
| `/app/pdv` | O endereço da issue retorna 404. O menu **Vendas / PDV** abre o ponto de venda em `/app/vendas`. | Reprovada para o endereço direto |
| PDV pelo menu | Venda `EE286645` de R$ 99,80, com R$ 110,00 recebidos e R$ 10,20 de troco. Segunda venda de R$ 49,90, com R$ 29,89 em PIX e R$ 20,01 em dinheiro. | Aprovada |
| `/app/ordens-servico` | OS `DE016468` recebida, proposta presencial autorizada, sinal de R$ 10,02 em dinheiro e saldo de R$ 20,03 em PIX no caixa `3F14F82B`. O histórico exibiu os dois recebimentos e saldo zero. | Aprovada |
| `/app/vendas` e detalhe | Devolução parcial de uma unidade na venda `EE286645`. O comprovante não fiscal exibiu R$ 49,90 estornados em dinheiro e uma unidade pendente de inspeção. | Aprovada |
| `/app/caixas` | Sangria de R$ 15,03, fechamento confirmado e oito lançamentos no extrato. O resumo exibiu R$ 30,05 de serviços. Três recebimentos de venda e um estorno no extrato somam R$ 99,80 líquidos. | Aprovada |

| Meio | Esperado na tela | Contado | Diferença na tela |
| --- | ---: | ---: | ---: |
| Dinheiro | R$ 165,01 | R$ 165,00 | −R$ 0,01 · Falta |
| PIX | R$ 49,92 | R$ 49,94 | +R$ 0,02 · Sobra |
| Cartão de débito | R$ 0,00 | R$ 0,00 | Sem divergência |
| Cartão de crédito | R$ 0,00 | R$ 0,00 | Sem divergência |

### Reteste de recebimentos

No roteiro inicial, a confirmação da OS aparecia enquanto o resumo ainda
exibia o saldo anterior. A tela passou a exibir o carregamento após confirmar
um pagamento e aguarda as consultas de saldo e caixas antes de liberar outro.
O teste de interação reproduziu a falha antes da correção.

No reteste aprovado, a OS `B5153F85` mostrou saldo de R$ 5,03 após o sinal de R$ 3,22
e saldo zero após o PIX de R$ 5,03. Após autorizar uma proposta revisada e
receber os R$ 2,25 restantes, a tela exibiu R$ 10,50 recebidos, saldo zero e
o botão de recebimento desabilitado. Os saldos apareceram sem atualização manual.
O navegador capturou o fechamento do primeiro caixa e a quitação da OS
do reteste.

## Verificações locais

| Verificação | Resultado |
| --- | --- |
| Backend · `npm run test:persistence:isolated` | Aprovada na reexecução com 24 suítes, 647 testes aprovados e 1 ignorado. |
| Backend · `npm test` | Aprovada, 674 testes passaram e 3 foram ignorados pela suíte. |
| Frontend · `npm test` | Aprovada, 204 testes Node e 412 testes de interação. |
| Typecheck dos dois pacotes | Aprovada. |
| Lint dos dois pacotes | Aprovada com avisos em arquivos preexistentes. |
| Frontend · `npm run build` | Aprovada. |
| `git diff --check` | Aprovada. |

A primeira execução completa de `npm run test:persistence:isolated` foi
reprovada por dez limites de tempo de 5 segundos na suíte de vendas durante
o roteiro no navegador. Ela registrou 637 testes aprovados e 1 ignorado.
O cenário financeiro integrado passou a usar o mesmo limite de 15 segundos
dos dois cenários de concorrência. A execução completa foi repetida com
o ambiente do navegador encerrado.

### Reprodução

Execute em `backend/` para repetir os três cenários integrados.

```powershell
npm run test:persistence:isolated -- --test-file=test/vendas.persistence.e2e-spec.ts --test-name=MVP-22
```

1. Em **Caixas**, selecione uma filial de demonstração e abra um caixa com
   R$ 100,11 de fundo.
2. Em **Vendas / PDV**, selecione o caixa e venda duas unidades de um produto de
   R$ 49,90 em dinheiro, informando R$ 110,00 recebidos. Em um novo atendimento,
   venda uma unidade com PIX de R$ 29,89 e dinheiro de R$ 20,01.
3. Em **Ordens de serviço**, abra uma OS, publique um preço acordado de R$ 30,05
   e registre a autorização presencial. Receba R$ 10,02 em dinheiro e R$ 20,03
   em PIX no mesmo caixa.
4. No histórico de vendas, devolva uma unidade da primeira venda com estorno
   de R$ 49,90 no caixa da jornada. Em **Caixas**, registre a sangria de
   R$ 15,03 e feche com as contagens da tabela acima.
