# Modelo e contratos do núcleo de caixa — S04-11

**Estado:** implementação autorizada pelo responsável em 11/11/2026. A
autorização dispensou a revisão formal prévia de Moretto, sem substituir a
validação técnica, os testes PostgreSQL ou a revisão dos resultados. A
implementação não habilita pagamentos efetivos de OS; essa operação depende da
S04-12.

## Parecer e decisões funcionais

Moretto aprovou preliminarmente a separação entre caixa e recebimentos de OS,
múltiplos caixas por filial, movimentos imutáveis e transações atômicas.
O parecer foi preliminar. A aprovação posterior do responsável autorizou a
implementação deste escopo e dispensou uma nova aprovação individual de
Moretto.

### Decisões funcionais confirmadas pelo responsável em 11/11/2026

- **Fundo e sangria:** somente `ADMINISTRADOR`; a sugestão de Moretto foi
  confirmada pelo responsável. Não criar perfil de caixa nem administrador de
  filial.
- **Limite de sangria:** impedir valor superior ao saldo disponível em dinheiro,
  de modo que a sangria não produza saldo esperado negativo.
- **Histórico fechado:** consulta somente por `ADMINISTRADOR` no escopo da
  própria empresa/filial autorizada.

Essas decisões resolvem as pendências funcionais identificadas no parecer.

## Escopo

O módulo atende abertura, consulta de caixas abertos da filial, fundo, sangria
e fechamento. Recebimentos registrados neste núcleo são exclusivamente de OS;
vendas, contas a receber, gateways e liquidação/conciliação não fazem parte da
S04-11. A integração que grava o pagamento da OS será coordenada pela S04-12.
Até essa integração, não existe rota HTTP para registrar pagamento isolado nem
se altera o estado financeiro de uma OS.

Meios de recebimento da OS: `DINHEIRO`, `PIX`, `CARTAO_DEBITO` e
`CARTAO_CREDITO`, confirmados manualmente conforme RN-163. Valores são strings
decimais na API e `NUMERIC(11,2)` no PostgreSQL, alinhados ao limite já adotado
por proposta de OS; cálculos de diferença usam centavos inteiros, sem ponto
flutuante.

## Modelo proposto

### `caixas`

- Identidade UUID e vínculo obrigatório a `empresa_id` e `filial_id`.
- Estado derivado de `caixas.fechado_em` nulo ou preenchido; ator e instante
  de abertura. `caixa_fechamentos` é o registro detalhado e imutável, com ator,
  instante e contagens. `caixas.fechado_em` é o marcador persistido da transição,
  sincronizado pelo trigger com o mesmo instante do fechamento. O marcador
  permite bloquear movimentos e serializar transições na linha do caixa.
- Abertura pode receber `fundoInicial` igual a zero ou positivo. Um valor
  positivo cria movimento `FUNDO` na mesma transação da abertura; zero não cria
  movimento, mas a abertura permanece auditada. Quando positivo, o motivo do
  fundo é obrigatório.
- Não há unicidade de caixa aberto por filial: múltiplos caixas abertos na
  mesma filial são permitidos.
- FKs compostas vinculam empresa/filial e impedem cruzamento de tenant.

### `caixa_movimentos`

Ledger append-only com UUID, empresa, filial, caixa, tipo, valor positivo,
meio (quando aplicável), OS (quando aplicável), ator, instante, motivo
(quando aplicável) e referência à chave idempotente do comando.

Tipos previstos: `FUNDO`, `SANGRIA` e `PAGAMENTO_OS`.

- `FUNDO` e `SANGRIA`: sem OS; meio `DINHEIRO`; motivo obrigatório; ator
  autenticado derivado do contexto autorizado; somente Administrador pode
  registrar. Sangria não pode exceder o saldo disponível em dinheiro.
- `PAGAMENTO_OS`: OS, meio e valor obrigatórios; sem motivo livre. FK composta
  `(os_id, empresa_id, filial_id)` impede referência cruzada.
- Constraints rejeitam combinações inválidas, valor zero/negativo e precisão
  superior a duas casas.
- Runtime não recebe UPDATE/DELETE. FKs com `ON DELETE RESTRICT` preservam
  histórico.

### `caixa_fechamentos` e `caixa_fechamento_contagens`

O fechamento é um registro imutável, único por caixa, com ator, instante,
chave de idempotência e hash do comando. Cada fechamento contém exatamente uma
contagem para cada meio permitido (`DINHEIRO`, `PIX`, `CARTAO_DEBITO`,
`CARTAO_CREDITO`). Para cada meio, persiste:

- total esperado calculado pelo backend na transação, nunca aceito do cliente;
- total contado informado pelo administrador, não negativo;
- diferença calculada como contado menos esperado, com sinal.

O esperado de `DINHEIRO` soma pagamentos em dinheiro e fundos, menos sangrias;
nos demais meios soma somente pagamentos daquele meio. O backend persiste a
gravação integral das quatro contagens,
fechamento, transição do caixa para `FECHADO` e auditoria é atômica. A revisão
técnica deve validar as quatro contagens no banco e impedir fechamento parcial.
O instante é obtido após o bloqueio efetivo do caixa, e o trigger grava o
mesmo valor em `caixas.fechado_em`. A migration incremental
`20261112010000_caixa_fechamento_cronologia` corrige a função sem reescrever a
migration S04-11, que pode já ter sido aplicada.

Diferença de fechamento é somente informativa: nunca cria movimento
compensatório. PIX e cartões são conferências manuais dos registros, sem
integração bancária ou com adquirentes. Fundo/sangria não corrigem pagamentos
nem diferenças automaticamente. O fechamento não apaga movimentos nem torna
indisponível o histórico para consultas autorizadas.

## Idempotência, concorrência e auditoria

- Chaves UUID, hash canônico e resposta original JSON imutável do comando são
  registrados por empresa em `chaves_caixa`. A resposta é gravada uma única vez
  na mesma transação; triggers e privilégios restringem sua alteração. A
  abertura, seus dados e seu eventual movimento `FUNDO` referenciam a mesma
  chave; cada fundo/sangria/fechamento posterior referencia a chave de seu
  próprio comando.
- Repetição da mesma chave e mesmo conteúdo/ator retorna o resultado original
  sem novo movimento, fechamento ou auditoria. Reutilização incompatível
  retorna conflito.
- Replay sempre revalida autenticação, autorização e tenant antes de retornar
  a resposta persistida; a chave nunca concede acesso ao recurso.
- O adaptador consulta/reivindica a chave antes de validar o estado: replay
  idêntico permanece sucesso mesmo após fechamento; comando novo bloqueia a
  linha do caixa (`SELECT ... FOR UPDATE`) antes de verificar que está aberto
  e gravar. Ordem proposta: chave de idempotência e depois caixa. Um fechamento
  e novos movimentos no mesmo caixa ficam serializados: um pagamento concorrente
  deve ser integralmente gravado antes do fechamento ou integralmente rejeitado
  depois dele. Depois do fechamento nenhum movimento novo é aceito, inclusive
  por acesso direto à persistência.
- Abertura, fundo inicial, fundo, sangria, pagamento e fechamento gravam os
  eventos de auditoria necessários com `AuditRepository.append` na mesma
  `TransactionClient`. Falha de auditoria reverte integralmente a mutação.
- A transição permitida é somente `ABERTO → FECHADO`. Movimentos e contagens
  são imutáveis; correções não alteram registros existentes.

## Tenant, filial e perfis

Todas as operações usam `AuthorizedTenantTransactionExecutor` e o contexto de
filial `READ_WRITE` derivado da sessão, com revalidação e RLS na mesma
transação/conexão.

- Abrir e fechar: somente `ADMINISTRADOR`.
- O operacional da filial ativa pode selecionar caixas abertos para recebimentos
  autorizados de OS. Fundo, sangria e consulta de histórico fechado são
  restritos ao Administrador da empresa no escopo autorizado.
- Recebimento de OS: o ator e sua autorização operacional vêm do fluxo S04-12;
  o caixa deve pertencer à mesma empresa/filial e estar aberto. Super Admin
  não acessa o módulo.
- RLS ENABLE + FORCE em todas as tabelas tenant. Policies verificam empresa,
  filial, perfil, ator, acesso de escrita e estado do caixa; FKs compostas
  reforçam a segregação. `korus_runtime` recebe apenas os privilégios
  necessários; ledger, fechamento, contagens e auditoria não são editáveis.

## Contratos HTTP

Base: `/empresas/:empresaId/filiais/:filialId/caixas`. Erros seguem o formato
seguro existente `{ statusCode, code, message, requestId }`; respostas usam
`Cache-Control: no-store`.

- `POST /`: Administrador abre caixa. Body: `chaveIdempotencia` (UUID),
  `fundoInicial` (decimal em string) e `motivoFundoInicial` quando o valor for
  positivo. Retorna caixa e indicador `repetido`.
- `GET /?estado=ABERTO`: lista apenas caixas abertos da filial autorizada, sem
  paginação por outra filial ou empresa; Administrador e Operacional podem
  consultar para seleção operacional autorizada.
- `GET /?pagina=1&limite=10`: somente Administrador, lista a filial ativa
  autorizada em ordem decrescente de abertura e identificador. Aceita
  `estado=ABERTO` ou `estado=FECHADO`; sem estado, inclui ambos. Retorna
  `{ itens, total, pagina, limite }`. O contrato de seleção de abertos sem
  paginação continua retornando um array.
- `GET /:caixaId`: somente Administrador; consulta o caixa e seu histórico
  imutável, inclusive após fechamento, no escopo autorizado. Inclui
  `saldoDinheiro` como string decimal para caixas abertos e `null` para
  caixas fechados. `abertaPorNome` e `fechadoPorNome` identificam quem abriu
  e fechou o caixa, inclusive sem movimentos, e são `null` quando o nome
  não estiver disponível ou a operação ainda não tiver ocorrido. Cada
  movimentação inclui `atorNome`, o nome atual do
  responsável quando disponível, e conserva `atorUsuarioId` para uso interno.
- `POST /:caixaId/fundos` e `POST /:caixaId/sangrias`: somente Administrador;
  body contém chave, valor positivo e motivo obrigatório. Ator é derivado da
  sessão. Sangria limitada ao saldo disponível em dinheiro. Quando o valor
  supera esse saldo, retorna HTTP 409 com código `SALDO_INSUFICIENTE`.
- `POST /:caixaId/fechamento`: somente Administrador; body contém chave e
  contagens decimais não negativas para os quatro meios. Esperados e diferenças
  são calculados no servidor. Retorna fechamento e `repetido`.
- Não há endpoint público de pagamento neste núcleo. A S04-12 usará o
  participante interno transacional para vincular pagamento de OS ao caixa sem
  abrir outra conexão/transação.

## Contrato interno da S04-12

`caixa.repository.ts` exporta `CaixaPagamentoOsParticipant` e
`DadosPagamentoOsCaixa` como contrato tipado para a integração. O contrato não
tem implementação nem provider nesta issue; nenhuma rota ou operação efetiva
de pagamento é disponibilizada. Na S04-12, o adaptador deverá compor o
participante na mesma transação autorizada da OS, derivar o ator do contexto e
validar empresa, filial, caixa aberto, OS e chave idempotente. Movimento,
alteração financeira da OS e auditoria deverão compartilhar a mesma
`TransactionClient`, sem transação aninhada.

Cada pagamento deverá persistir valor, meio, ator e instante, vincular-se
inequivocamente à OS e ao movimento, e ser idempotente. A S04-12 também deverá
validar os valores recebidos contra as condições financeiras da OS e impedir
duplicação ou quitação fictícia. Sinal e saldo podem usar caixas distintos.
Regras de cobrança, estorno e bloqueio de retirada permanecem fora deste
contrato e dependem da integração específica. A migration da S04-11 rejeita
`PAGAMENTO_OS` até a implementação e validação da S04-12.

## Verificações técnicas da implementação

A revisão formal prévia de Moretto foi dispensada pelo responsável. Isso não
comprova que as invariantes abaixo já foram verificadas; os testes e a revisão
do diff ainda devem cobrir:

1. chaves e conteúdo idempotente compartilhados entre abertura, movimentos,
   fechamento e eventual replay de pagamento; replay não pode contornar
   autenticação, autorização nem isolamento de tenant;
2. ordem de bloqueios, corrida entre pagamento/fundo/sangria e fechamento, e
   garantias no PostgreSQL contra movimento após fechamento, inclusive acesso
   direto à persistência;
3. atomicidade do pagamento da OS, fechamento, auditoria e rollback;
4. policies RLS/FKs compostas, privilégios mínimos e verificação de tenant;
5. cálculo esperado/contado/diferença, fundo inicial, quatro contagens
   obrigatórias e imutabilidade do ledger;
6. consulta autorizada ao histórico dos caixas fechados.

A migration não deve ser aplicada fora de um banco descartável de teste nesta
etapa. A S04-12 não pode registrar pagamentos antes de sua própria integração e
validação.

## Evidências de teste exigidas

Antes de concluir a S04-11, a suíte de persistência em PostgreSQL real deverá
demonstrar:

- múltiplos caixas abertos simultaneamente na mesma filial;
- rejeição de abertura/fechamento por perfil não autorizado;
- isolamento entre empresas e filiais, inclusive em replay de idempotência;
- repetição idempotente, conflito de chave com conteúdo diferente e recuperação
  autorizada do resultado original;
- corrida entre fechamento e movimentos, com resultado integral antes ou
  rejeição integral depois do fechamento;
- rejeição de novos movimentos após fechamento também na persistência;
- rollback integral de caixa/movimentos/fechamento quando auditoria falhar;
- gravação das quatro contagens, cálculo das diferenças com sinal e rejeição de
  fechamento parcial;
- imutabilidade de movimentos e consulta autorizada ao histórico fechado.


## Integração posterior S04-12 / #94

A S04-12 implementa CaixaPagamentoOsParticipant em PrismaCaixaTransaction e o
compõe no adaptador da OS, na mesma conexão/transação autorizada. As referências
acima à indisponibilidade de PAGAMENTO_OS descrevem a entrega histórica S04-11.
Após as duas migrations de 13/11/2026, o comando é habilitado exclusivamente pelo
fluxo da OS, com autorização vigente, teto do saldo, idempotência e auditoria
atômica. Consulte ../ordens-servico/CONTRATOS.md para o contrato HTTP e a decisão
financeira autorizada. Não se disponibiliza pagamento avulso pelo caixa.

## MVP-10 — privacidade no histórico administrativo

O detalhe administrativo do caixa projeta os motivos dos movimentos com
minimização de dados pessoais incidentais e segredos reconhecíveis. Os motivos
persistidos permanecem intactos, assim como valores e responsáveis autorizados.
OPERACIONAL continua sem acesso ao histórico administrativo; a consulta resumida
de caixas abertos não amplia essa permissão. Não há nova funcionalidade de caixa,
exportação ou consulta genérica de auditoria. Regex é proteção adicional, sem
garantia absoluta de detecção em texto arbitrário.

## Pagamentos de vendas · MVP-18 (#87)

O participante `registrarPagamentoVenda` só integra a transação de conclusão de [Vendas](../vendas/CONTRATOS.md). O caixa aberto da abertura da venda é bloqueado pela mesma função usada no fechamento. Não há rota avulsa. Cada entrada de líquido positivo gera uma chave filha e um movimento imutável `PAGAMENTO_VENDA`, com `vendaId`, `ordemServicoId` nulo, meio e líquido. O vínculo composto confere venda, empresa, filial, caixa, movimento, meio e valor. O commit exige a referência inversa e o recibo da chave. O caixa não recebe troco como sangria.

O saldo disponível para sangria e o esperado em dinheiro somam fundo, recebimentos de OS e líquido das vendas em espécie, descontando sangrias e estornos em dinheiro. Os demais meios somam recebimentos e deduzem estornos do respectivo meio. O cálculo do participante e a conferência SQL de fechamento usam a mesma regra. Os tipos distinguem receitas de serviço e venda dos movimentos de fundo. O fechamento anterior permanece imutável.

## Estornos de vendas · MVP-19 (#88)

Somente os comandos de cancelamento pós-conclusão e devolução de [Vendas](../vendas/CONTRATOS.md) chamam `registrarEstornoVenda`. O administrador indica um caixa aberto da filial, inclusive se for diferente do original ou o total for zero. Cada parcela positiva gera uma chave filha por pagamento, recibo e movimento imutável `ESTORNO_VENDA`, datado pelo banco após o lock. O comando HTTP bloqueia os produtos vendidos e os recursos de estoque aplicáveis antes do caixa. Na escrita SQL direta, a operação bloqueia os produtos por UUID antes do caixa. A chave e o movimento de estorno exigem uma operação de pós-venda em andamento para o mesmo caixa e ator. O lock do caixa também serializa fechamento, fundo e sangria.

- O meio vem do pagamento original. A soma das parcelas por pagamento respeita o líquido após troco. Pagamento totalmente devolvido em troco fica sem movimento e sem crédito estornável. A confirmação manual de PIX, débito e crédito registra a declaração do administrador. A conciliação com a instituição é externa.
- `estornos_venda` relaciona a operação de Vendas, pagamento, movimento original e movimento de estorno. FKs compostas e verificações imediatas e diferidas conferem filial, venda, ator, caixa de destino, meio, valor, recibos e auditoria. A chave de caixa usa o hash do comando pai. Nenhum endpoint separado de estorno.
- O detalhe administrativo do caixa expõe `vendaId` e, no estorno, `estorno.{operacaoId,pagamentoId,movimentoOriginalId}`. Detalhe e lista administrativa paginada mostram `vendasLiquidas` em reais com sinal, somando apenas pagamentos de venda e deduzindo estornos lançados naquele caixa. A seleção operacional de caixas abertos continua reduzida. O modelo de extrato do frontend separa venda, estorno, OS, reforço e sangria.
- Dinheiro exige saldo suficiente. Um PIX estornado de R$ 12,35 sem entradas no caixa produz esperado PIX de `-12.35`. Contagem de `0.00` produz diferença de `12.35`. O saldo físico e o fechamento do caixa original permanecem inalterados nesse exemplo. Valores do ledger são sempre positivos, com sinal aplicado pelo tipo. Falha reverte também estoque, venda e auditoria.
