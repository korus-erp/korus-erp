# Issue #98 — validação do acompanhamento operacional de OS

Base: `developer`, commit `3c25380a8adc2598665064dc03282ad5144a6a9a`.
Issue: https://github.com/STATURETECH/LTD.2026.2.031/issues/98.

## Entrega e contratos

O detalhe em `/app/ordens-servico/:osId` integra atribuição de técnico,
diagnóstico, decisão presencial da versão apresentada, execução interna,
envio/retorno do prestador autorizado, peças, recebimentos e conclusão/retirada.
O contexto consolidado permanece somente para leitura. A página recebe o ID do
usuário autenticado; o backend continua autorizando cada comando e validando
tenant, filial, atribuição, versão, estoque e caixa.

Os relays Next.js preservam sessão no servidor, Origin nas mutações e no-store.
Os comandos aceitos são uma lista fechada dos endpoints existentes. A seleção de
caixa consulta `GET /caixas?estado=ABERTO`; recebimentos são registrados somente
por `POST /ordens-servico/:osId/pagamentos`. Peças usam os produtos e saldos por
local existentes, com unidades físicas explícitas quando aplicável. Nenhuma
movimentação ou saldo é simulado no cliente.

As publicações podem incluir escopos externos identificados por UUID e prestador
acordado opcional. A execução externa referencia o item da versão autorizada.
Uma nova proposta substitui a versão anterior e exige nova decisão explícita.

## Verificações automatizadas

Executar em `frontend/`, usando as dependências já instaladas:

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

Na raiz, executar `git diff --check`.

Resultados desta execução em 17/11/2026:

| Verificação | Classificação | Evidência |
| --- | --- | --- |
| `npm test` | Aprovada | 185 testes Node e 321 testes Vitest; 506 no total |
| `npm run lint` | Aprovada | Saída sem erros, código 0 |
| `npm run typecheck` | Aprovada | Saída sem erros, código 0 |
| `npm run build` | Aprovada | Build de produção, geração de páginas e rotas concluídos, código 0 |
| `git diff --check` e whitespace dos arquivos novos | Aprovada | Sem erros nos 24 arquivos da entrega |
| Smoke HTTP local do build | Aprovada | Em localhost:3100: caixas, pagamentos, peças e início de execução sem sessão retornam 401; retirada com origem externa retorna 403; comando desconhecido retorna 404; todas as respostas no-store |
| Revisão Standards | Aprovada | Erros associados aos campos; nenhum achado remanescente |
| Revisão Spec | Aprovada | Busca vazia e atualização dos resumos corrigidas; nenhum achado funcional remanescente na revisão estática |
| Smoke integrado em homologação e roteiro de Arthur | Não executada | Exigem ambiente e execução funcional pelos responsáveis |
| Validação visual em navegador | Não executada | Testes DOM não comprovam aparência responsiva |

O build inicial teve `EPERM` ao criar saída em `.next`; a repetição autorizada
fora da restrição concluiu com sucesso. O primeiro smoke com 127.0.0.1 retornou
403 em mutação por diferença da origem normalizada; o smoke aprovado usa
localhost, conforme o endereço de desenvolvimento indicado no projeto. O uso
de um hostname alternativo exige validação da configuração de origem do ambiente.

Arquivos da entrega:

- Página `frontend/src/app/app/ordens-servico/[osId]/page.tsx` e os relays em
  `frontend/src/app/api/empresa/caixas/route.ts` e
  `frontend/src/app/api/empresa/ordens-servico/[osId]/{[...comando],pagamentos,pecas}/route.ts`.
- Em `frontend/src/features/empresa/ordens-servico/components/`:
  `os-detail-screen.tsx`, `os-operation-form.tsx`, `os-operations.tsx`,
  `os-technician.tsx`, `os-parts.tsx`, `os-payments.tsx` e os testes
  `os.interaction.test.tsx`, `os-operations.interaction.test.tsx` e
  `os-parts.interaction.test.tsx`.
- Na mesma feature, modelos `model/os.ts`, `model/documentos.ts` e
  `model/operacao.ts`; serviços `services/os-http.ts`, `services/os-relay.ts`,
  `services/operacao-http.ts`; testes `services/os-relay.test.ts`,
  `services/operacao-http.test.ts` e `services/operacao-relay.test.ts`.
- Este roteiro `docs/testes/issue-98-operacao-os.md`.

A alteração preexistente de `frontend/package-lock.json` foi preservada e não
compõe a entrega. Não houve alteração em `.github/`, README ou
especificação oficial. A skill de revisão referencia
`docs/agents/issue-tracker.md`, ausente nesta árvore; para configurar esse
workflow genérico, execute `/setup-matt-pocock-skills`. A revisão desta issue
usou o ticket informado diretamente, sem depender desse arquivo.

Os testes da feature exercitam contratos HTTP/relays, ausência de autorização,
caixa indisponível, preservação de rascunhos, duplo acionamento, repetição da
mesma chave após resultado incerto, consulta após sucesso confirmado,
terceirização, consumo por quantidade e unidades físicas, recusa e renovação
dos resumos após atualização geral. Usam respostas controladas de teste; não
demonstram integração real com PostgreSQL ou homologação.

## Roteiro integrado pendente — Arthur

Pré-condições: homologação com as dependências #92, #96, #93, #89, #94, #95 e
#97 integradas, migrations versionadas aplicadas pelo procedimento do ambiente,
API e frontend configurados, contas autorizadas de administrador, técnico e
operacional não atribuído. Preparar caixas abertos da mesma filial pelo fluxo
real de caixa e produtos com estoque próprio em locais ativos. Não utilizar
dados pessoais reais nas evidências.

1. Abrir uma OS, conferir checklist/custódia/recibo e atribuir o técnico como
   administrador. Confirmar que o operacional comum não pode executar ações
   técnicas; testar também contexto consolidado e outra filial/empresa.
2. Publicar proposta com garantia individual e, se aplicável, escopo externo.
   Conferir a versão apresentada e registrar manifestação presencial explícita
   do cliente. Antes da autorização, confirmar os bloqueios técnicos.
3. Como técnico atribuído, iniciar execução interna. Buscar peças inicialmente
   sem filtro e com filtro; selecionar produto/local/quantidade. Para produto
   individualizado, selecionar unidades explícitas. Conferir a saída uma única
   vez na API e no estoque; testar falta de saldo e local indisponível.
4. Para terceirização, selecionar escopo da versão autorizada, identificar o
   prestador e confirmar a saída física. Conferir `EM_TERCEIRO`, registrar a
   conferência do retorno e conferir `EM_EXECUCAO` e histórico de custódia.
5. Registrar sinal no caixa A. Registrar o restante no caixa B, conferindo em
   cada passo o histórico, o caixa, o total recebido e o saldo retornados pela
   API. Fechar um caixa entre seleção e confirmação: a API deve rejeitar novo
   recebimento. Sem caixas abertos, a interface deve impedir o envio.
6. Repetir cliques durante requisição e simular perda de resposta de um comando
   idempotente: a repetição deve usar a mesma chave e criar um único efeito.
   Se a mutação foi confirmada e somente a consulta falhou, atualizar sem
   reenviar a mutação. Conferir o histórico real no servidor.
7. Concluir o serviço com resultado/condição final; conferir os termos da
   garantia e `PRONTA_PARA_RETIRADA`. Confirmar entrega com identificação do
   recebedor; conferir encerramento da custódia, início da garantia e documentos
   existentes de recebimento, evolução e garantia.
8. Em outra OS, publicar proposta e registrar recusa. Confirmar que não se
   permite reparo/consumo/cobrança de diagnóstico sem autorização prévia.
   Registrar retirada; conferir `ORCAMENTO_RECUSADO`, sem garantia de reparo.
9. Em uma OS aberta, publicar nova versão após pagamento e conferir a nova
   autorização necessária. Em outra sessão autorizada, registrar um evento e
   usar “Atualizar detalhe”: recebimentos, caixas, peças e disponibilidade devem
   renovar preservando campos preenchidos.
10. Repetir os fluxos essenciais por teclado e em larguras mobile/desktop.
    Conferir foco e retorno de foco dos dialogs, labels, erros associados aos
    campos, fichas responsivas, textos extensos e ações disponíveis.

Registrar ambiente, versão, executor, data, IDs de teste e resultados sem
tokens, cookies ou dados sensíveis. O smoke em homologação, a validação visual
e a execução por Arthur estão **não executados nesta entrega automatizada**.

## Limites preservados

- O backend atual não bloqueia retirada por saldo financeiro; a tela informa
  essa condição e não decide uma nova regra de cobrança.
- Estorno/correção de pagamentos e retorno em garantia por nova OS vinculada
  continuam indisponíveis por ausência de contrato específico aprovado.
- A interface não cria PDV/vendas, abertura/fechamento de caixa, motor paralelo
  de estoque ou alterações de schema/RLS.
- Há trechos históricos nos contratos das dependências descrevendo ausência
  de pagamentos ou consumo restrito ao administrador. O código integrado atual
  já possui pagamentos e permite peças ao técnico atribuído. A implementação
  consome esses comandos reais sem ampliar permissões no backend.
