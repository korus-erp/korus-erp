# Vendas da filial · MVP-15 a MVP-19 (#84–88)

A #69 está encerrada. A decisão de 16/12/2026 alterou VND-04 do Documento 02: cliente é opcional inclusive na conclusão, e CPF ou CNPJ válido pode identificá-lo. VND-01 define sete estados e trata reserva como vínculo do item. A #84 e o recorte #111 adiam o consolidado administrativo de VND-08/09. A seleção do caixa usa a consulta existente `GET /empresas/:empresaId/filiais/:filialId/caixas?estado=ABERTO`.

## Identificação opcional do cliente

- A venda pode permanecer sem `clienteId` em todas as etapas e ser concluída assim. Não criar cliente fictício ou documento sentinela.
- Um único campo no mesmo fluxo de identificação aceita CPF ou CNPJ. Documento preenchido exige formato e dígitos verificadores válidos. CNPJ alfanumérico segue a validação já adotada para empresas e filiais. Nome/razão social e telefone são opcionais.
- O cadastro identificado é reutilizado por empresa, tipo e número normalizado do documento. Busca e exibição devem preservar isolamento e autorização; a regra da OS continua própria.
- Antes da conclusão, o ator autorizado pode corrigir ou remover o vínculo, com versão esperada, idempotência e auditoria. A conclusão não falha por ausência de cliente, mas valida o documento quando há vínculo.
- O cadastro exige exatamente um documento. A migração torna o CPF anulável e acrescenta CNPJ, preservando IDs, CPFs e vínculos existentes. Cada documento é único dentro de sua empresa.

## HTTP

Base `/empresas/:empresaId/filiais/:filialId/vendas`. Sessão opaca, guards de empresa, filial e perfil, Origin nas mutações e nos POSTs de consulta. Respostas de vendas (sucesso e erro) com `Cache-Control: no-store`. Administrador e operacional consultam a filial ativa. O operacional só altera o próprio carrinho. O administrador também pode alterar e cancelar carrinhos de outros vendedores da filial ativa. Super Admin recebe 403.

| Operação | Entrada | Resposta |
|---|---|---|
| POST na base | JSON com `caixaId`, `chaveIdempotencia` | 201 com `{ venda, repetida }` |
| GET na base | `estado`, `inicio`, `fim`, `inicioEm`, `fimAntesDe`, `clienteId`, `vendedorId`, `vendedorNome`, paginação | 200 com página de cabeçalhos, criação e UUID em ordem decrescente |
| GET `/:vendaId` | UUID | 200 com cabeçalho, `cliente`, `itens`, `subtotal` e `comercial` |
| GET `/:vendaId/comprovante` | UUID de venda concluída | 200 com dados da venda e `identificacaoComprovante`, própria do documento |
| PUT `/:vendaId/cliente` | JSON com `documento` (CPF ou CNPJ) ou `cpf` legado, `nome?`, `telefone?`, `versaoEsperada`, `chaveIdempotencia`. Para desvincular, envie `documento: null` apenas com chave e versão. | 200 com `{ venda, repetida }` |
| POST `/clientes/busca` | JSON com `documento` (CPF ou CNPJ) ou `cpf` legado | 200 com `{ cliente }`, nulo quando ausente |
| GET `/:vendaId/historico` | paginação | 200 com eventos em ordem crescente de versão |
| POST `/:vendaId/itens` | `produtoId`, `localId`, `quantidade`, `unidadesIds` quando individualizado, chave e versão | 201 com `{ venda, carrinho, repetida }` |
| PATCH `/:vendaId/itens/:itemId` | quantidade final, seleção final para UNIDADES, chave e versão | 200 com o mesmo formato do POST de itens |
| DELETE `/:vendaId/itens/:itemId` | headers `Idempotency-Key` (UUID) e `X-Versao-Esperada` (inteiro positivo), sem corpo | 200 com o carrinho após liberação |
| POST `/:vendaId/conclusao` | chave, versão e `pagamentos[]` | 200 com `{ venda, carrinho, repetida }` |
| POST `/:vendaId/cancelamento` antes da conclusão | chave, versão e `justificativa` opcional, texto não vazio | 200 com `{ venda, repetida }` |
| GET `/politica` | administrador | 200 com `{ empresa, filial, prazoReservaMinutos, comercial }` |
| PUT `/politica` | administrador, `escopo` EMPRESA ou FILIAL, prazo ou par de limites, chave e versão do escopo | 200 com `{ minutos, versao, repetida }` ou revisão comercial com `repetida` |

Em venda vinculada a uma proposta, o detalhe e os recibos de item distinguem `origem: "ORCAMENTO"` e `origem: "ADICIONAL"`. O campo é calculado no servidor e omitido em vendas comuns. Cada linha física da proposta é protegida, inclusive quando o produto está distribuído entre locais. PATCH e DELETE de origem retornam 409 mesmo para o Administrador. Para mudar a composição, cancele o atendimento e revise a proposta.

O POST cria um adicional com preço de catálogo na inclusão, mesmo para o mesmo produto e local. A reserva própria mantém o vencimento da venda. O vendedor responsável ou o Administrador podem editar e remover adicionais enquanto a venda permitir, com invalidação de aprovações por alteração material. A confirmação de conversão continua restrita aos testes de B02. Para reproduzir a prova B04 em `backend/`, execute `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts --test-name=B04`.

Nas mutações JSON, chave e versão correspondem a `chaveIdempotencia` e `versaoEsperada`. Quantidade inteira positiva até 2147483647. Cada POST inclui uma linha. PATCH preserva produto, local, nome e preço da inclusão. Para mudar de local, remova a linha e inclua outra. O UUID identifica a unidade mesmo com múltiplos IMEIs. A seleção não aceita repetições e precisa conter tantos UUIDs quanto a quantidade. Produto QUANTIDADE omite o campo. Falta de saldo livre na origem, unidade já comprometida e prazo vencido dão 409.

`carrinho` contém `itemId` afetado, `itens` ainda presentes e `subtotal` em reais com duas casas. A lista de `reservas` em cada linha traz `id`, `quantidade`, `unidadeId`, `origemId`, `estado`, `criadaEm`, `expiraEm` e `resolvidaEm`. `unidadesIds` indica o conjunto ativo ou efetivamente consumido na conclusão. Após resolução, os vínculos históricos permanecem nas reservas. A remoção é lógica. O comando preserva a resposta em `chaves_vendas.resultado` sem custos. A repetição autorizada devolve a fotografia original com `repetida: true`, inclusive após encerramento. Consulte o detalhe antes de continuar a edição.

Cada escopo de política tem `{ minutos, versao }`, com empresa inicialmente em 15 minutos e versão 0. Filial sem revisão aparece como nula e herda a empresa. Para a primeira revisão da filial use versão 0. Revisões aceitam inteiros de 5 a 120 e exigem a versão do escopo selecionado. A primeira reserva bem-sucedida fixa o prazo após os bloqueios. Alterações, inclusive esvaziar o carrinho ou rever a política, preservam o prazo. Cancelamento pré-conclusão libera as reservas sem movimentação física ou financeira. A justificativa opcional participa da idempotência, sem gravar texto livre na auditoria.

- IDs e chaves são UUIDs. Versão inteira positiva, inicial 1. A abertura registra vendedor da sessão, estado `EM_ANDAMENTO`, caixa aberto, `clienteId` e `expiraEm` inicialmente nulos. O resultado de comando expõe `id`, `vendedorId`, `caixaId`, `clienteId`, `estado`, `versao`, `criadaEm`, `expiraEm`, reconstituído no replay a partir do snapshot mínimo persistido em `chaves_vendas` (`estado`, `versao`, `cliente_id`, `expira_em`) sem depender do estado posterior da venda e sempre revalidando a autorização vigente. O cabeçalho de leitura acrescenta `concluidaEm`. Datas de resposta ISO 8601.
- CPF com 11 dígitos ou máscara convencional, e CNPJ numérico ou alfanumérico, ambos validados pelos dígitos verificadores. Use somente um de `documento` e `cpf` no corpo. As duas formas de enviar CPF produzem o mesmo comando normalizado. Nome ou razão social até 120 caracteres após aparar. Telefone com DDD, 10 ou 11 dígitos, admite espaços, parênteses, ponto e hífen. Vínculos subsequentes com o mesmo documento só completam nome e telefone ainda nulos. Retirar o vínculo afeta somente a venda em andamento. A auditoria de `VINCULAR_CLIENTE` registra a mudança de IDs e os indicadores de cadastro quando aplicáveis. A projeção pública inclui ID, nome, `cpf` ou `cnpj` e telefone, com CPF e CNPJ completos e telefone mascarado até os dois últimos dígitos. Para filtrar por documento, obtenha o ID por POST e use `clienteId`.
- Páginas `{ itens, total, pagina, limite }` com `pagina` de 1 a 100000 e `limite` de 1 a 100, padrões 1 e 20. O filtro `inicio`/`fim` usa dias inclusivos UTC no formato `AAAA-MM-DD`. Como alternativa, `inicioEm` (inclusivo) e `fimAntesDe` (exclusivo) aceitam instantes no formato `AAAA-MM-DDTHH:mm:ss.sssZ`. O PDV converte as datas do calendário local nesses instantes. Cada limite é opcional. Os dois formatos de filtro não podem ser combinados. Histórico projeta `acao`, `versao`, `atorUsuarioId`, `ocorridoEm` do registro imutável de comandos, sem chaves ou hashes. A expiração acrescenta `EXPIRAR_VENDA` com `atorUsuarioId` nulo e instante persistido em `expirada_em`.
- Carrinhos nascem com `itens: []`. A leitura usa `id`, `produtoId`, `localId`, `controleEstoque`, `nomeProduto`, `quantidade`, `precoUnitario`, `unidadesIds` e, exclusivamente para administrador, `precoCusto` ou nulo. Preços decimais em strings com duas casas e HALF_UP. A #85 captura nome e preço ao reservar. A #87 consolida o histórico e captura o custo opcional ao concluir.
- Envelope de erro `{ statusCode, code, message, requestId }`. Entrada inválida ou campo extra 400, sessão inválida 401, acesso negado 403, venda ausente no escopo 404, caixa ausente ou fechado, versão, estado ou chave incompatível 409, falha interna 500. O backend registra a rota parametrizada. Configurar proxies e consumidores para omitir query strings de IMEI, corpos, cookies e respostas nos logs.

## Ajustes e aprovações · MVP-17 (#86)

O GET de política acrescenta `comercial: { empresa, filial, efetiva }`. Cada revisão tem `id`, `versao`, `limiteDescontoPercentual` e `limiteAcrescimoPercentual`. Na ausência de revisão, a empresa usa ID nulo, versão 0 e limites de 0,00%. Filial nula indica herança. No PUT, informe a versão do escopo que será gravado, inicialmente zero. O comando de prazo mantém seu formato. O comando comercial substitui os dois limites e devolve a revisão com `repetida`. Combinar as duas configurações no mesmo corpo dá 400.

Exemplo de PUT `/politica` por administrador com filial ativa

```json
{"escopo":"EMPRESA","limiteDescontoPercentual":"10.00","limiteAcrescimoPercentual":"5.00","versaoEsperada":0,"chaveIdempotencia":"0294093a-2565-4051-a74f-aeb2604ac812"}
```

As mutações seguintes usam a versão geral da venda e retornam `{ venda, carrinho, repetida }`. O operacional atua no próprio carrinho. Administradores podem gerenciar os carrinhos da filial. A decisão exige perfil administrativo mesmo quando o solicitante é o próprio administrador.

| Método e rota | Campos além da versão e da chave | Resultado |
|---|---|---|
| PUT `/:vendaId/ajuste-comercial` | `tipo` DESCONTO ou ACRESCIMO, `modalidade` FIXO ou PERCENTUAL e `valor`. Para retirar, envie apenas `tipo: "SEM_AJUSTE"` | 200 com cálculo comercial |
| POST `/:vendaId/aprovacoes` | `justificativa` obrigatória | 201 com `carrinho.aprovacaoId` e venda em AGUARDANDO_APROVACAO_DESCONTO |
| GET `/aprovacoes` | Consulta administrativa sem chave. Filtros `estado`, `pagina` e `limite` | 200 com página da filial, ordenada por solicitação e UUID crescentes |
| POST `/:vendaId/aprovacoes/:id/decisao` | `decisao` APROVAR ou REJEITAR, `justificativa` obrigatória na rejeição e opcional na aprovação | 200 com resultado, indicador de autoaprovação e venda em EM_ANDAMENTO |

Exemplos de ajuste, solicitação e decisão em sequência. Substitua os IDs da rota e as versões pelos valores da operação.

```json
{"tipo":"DESCONTO","modalidade":"PERCENTUAL","valor":"15.00","versaoEsperada":2,"chaveIdempotencia":"393cd91a-f689-443a-8e51-c3653fea302b"}
```

```json
{"justificativa":"Condição negociada com a loja","versaoEsperada":3,"chaveIdempotencia":"fea5a16a-a0a8-4474-ad73-94b23652e484"}
```

```json
{"decisao":"APROVAR","versaoEsperada":4,"chaveIdempotencia":"c186eec9-33b2-4bd1-baad-c33a3b6b3757"}
```

Justificativas têm de 1 a 500 caracteres sem controles. A fila usa PENDENTE por padrão e aceita APROVADA, REJEITADA ou INVALIDADA. Cada linha inclui venda, versão na solicitação, versão atual para a decisão, solicitante, justificativa, fotografia, política atual, decisão e dados de invalidação física quando existentes. O runtime lê as justificativas pela view `justificativas_fila_comercial`, restrita ao administrador autenticado da empresa e filial selecionadas. A leitura direta dessas colunas é vedada. A auditoria e os recibos de replay omitem o texto livre.

`GET /:vendaId` inclui `comercial`. Comandos de item incluem `carrinho.comercial`. Nos comandos comerciais, o próprio `carrinho` contém o cálculo. O histórico acrescenta `comercial` aos eventos de ajuste, solicitação e decisão. O histórico e a repetição preservam a resposta da época. Consulte o detalhe para a situação atual.

- Valores decimais de entrada são strings não negativas com até duas casas. A saída usa duas. O cálculo opera em centavos e centésimos de percentual com inteiros de precisão arbitrária, limitado a 28 dígitos inteiros no resultado monetário. O limite fixo usa HALF_UP e o percentual é comparado antes do arredondamento. Acima de 100% é inválido. Valor fixo acima do subtotal gera 409, inclusive se uma edição de item reduzir o subtotal.
- `exigeAprovacao` indica excesso sobre o limite ou ajuste adicional com divergência de preço na conversão (#173). Quando algum preço da proposta difere do catálogo capturado na conversão, para mais ou para menos, a projeção comercial e a fotografia da fila incluem `divergenciaPrecoOrcamento: true`. A diferença sozinha não requer aprovação. Qualquer desconto ou acréscimo adicional exige decisão explícita mesmo dentro do limite, que continua visível. O ajuste incide sobre todas as linhas, inclusive adicionais. Alterações posteriores do catálogo não mudam a comparação. A conversão permanece restrita à aplicação de testes até B06. `elegivelComercialmente` considera também a reserva, a decisão e a validade da fotografia. Não atesta caixa, pagamento, cadastro ou consumo. A rejeição continua bloqueando o ajuste até revisão explícita ou nova aprovação válida. Na espera, a revisão substitui o ajuste e encerra a solicitação. Itens ficam bloqueados. Cancelamento e expiração invalidam pendências e aprovações sem alterar a decisão registrada.
- A fotografia usa UUIDs ordenados dos itens ativos e das unidades com reserva ATIVA, preços históricos, quantidades, escopo, valores, versão comercial e apenas a política efetiva. O servidor compara sua estrutura e SHA-256. O vínculo de cliente e a política de prazo não participam do cálculo. Cada revisão explícita do ajuste e alteração material dos itens avança a versão comercial. Nenhuma delas renova o prazo.
- Mudança da política efetiva invalida logicamente os registros anteriores na leitura e antes da paginação da fila. O GET não grava. Uma decisão obsoleta recebe 409. A próxima edição autorizada bem-sucedida materializa a invalidação com auditoria. O administrador não precisa escrever nas demais filiais. A versão da empresa não interfere na fotografia de uma filial com sobrescrita.
- Após autorização, a chave é serializada por empresa entre vendas e políticas. O lock da venda precede o lock compartilhado da política comercial e, quando aplicável, os locks de estoque. A revisão comercial usa lock exclusivo por empresa e dispensa lock de vendas. O relógio do banco é conferido depois das esperas. A abertura mantém a ordem da MVP-16.
- `VendasTransaction.validarElegibilidadeComercial(vendaId)` usa a mesma transação autorizada de escrita. Bloqueia a venda e a política, recalcula e retorna versão comercial, subtotal, ajuste, valor monetário, total líquido, política e ID da aprovação válida quando exigida. Falhas de estado, vigência ou autorização comercial impedem o prosseguimento. O consumidor deve preservar a transação, usar `prepararConsumo` e revalidar a vigência após outros locks. O comando de conclusão da #87 usa a mesma avaliação sob lock de política.

## Conclusão · MVP-18 (#87)

`POST /empresas/:empresaId/filiais/:filialId/vendas/:vendaId/conclusao` exige sessão, Origin, filial ativa e caixa original aberto. O vendedor ou administrador da filial pode concluir com ou sem cliente vinculado. Se houver vínculo, o documento deve ser válido. A conclusão exige itens totalmente reservados, prazo vigente, versão esperada e ajuste autorizado. O autor da conclusão fica separado do vendedor. Uma rejeição comercial exige revisão ou nova aprovação válida.

Exemplo para total de R$ 3.000,00

```json
{
  "versaoEsperada": 6,
  "chaveIdempotencia": "41b7f1b0-776a-45e0-88be-71a43f91b812",
  "pagamentos": [
    {"meio":"CARTAO_DEBITO","valor":"2200.00","confirmadoManualmente":true},
    {"meio":"DINHEIRO","valorRecebido":"1000.00"}
  ]
}
```

Outra composição para o mesmo total, em uma nova operação com chave própria

```json
[
  {"meio":"PIX","valor":"1000.00","confirmadoManualmente":true},
  {"meio":"CARTAO_CREDITO","valor":"1200.00","confirmadoManualmente":true,"parcelas":3},
  {"meio":"CARTAO_CREDITO","valor":"800.00","confirmadoManualmente":true,"parcelas":2}
]
```

Cada lançamento vale de `0.01` a `999999999.99`, string decimal com até duas casas. O limite é 50 lançamentos. Crédito exige de 1 a 99 parcelas inteiras informativas e o valor **total** daquele lançamento. Só crédito admite parcelas. PIX, débito e crédito exigem confirmação manual verdadeira. Dinheiro recebe apenas `meio` e `valorRecebido`. Campos extras, totais enviados, troco, dados do cartão, CVV e credenciais são inválidos. Para total zero autorizado, informe `pagamentos: []`. O caixa deve estar aberto também nesse caso.

A soma eletrônica não pode exceder o líquido da venda. O dinheiro cobre a diferença na ordem recebida. O excedente é troco, calculado também por entrada como `recebido - liquido`. No primeiro exemplo, a resposta registra `dinheiroRecebido: "1000.00"`, `troco: "200.00"` e dois movimentos de `2200.00` e `800.00`. Uma entrada totalmente devolvida permanece no histórico com `liquido: "0.00"` e `movimentoId: null`.

O sucesso retorna HTTP 200 com o cabeçalho `venda` em `CONCLUIDA`, versão incrementada, `repetida: false` e `carrinho` com os seguintes campos.

| Campo | Valor |
| --- | --- |
| `concluidaPor`, `concluidaEm` | UUID do ator e instante ISO 8601 |
| `comercial` | Cálculo da MVP-17 no instante da decisão, com política, versão, ajuste, aprovação aplicável e total líquido |
| `dinheiroRecebido`, `troco` | Strings decimais com duas casas, agregados em NUMERIC(13,2) |
| `pagamentos[]` | `id`, `ordem` a partir de 1, `meio`, `recebido`, `liquido`, `confirmadoManualmente`, `parcelas` ou nulo e `movimentoId` ou nulo |
| `rateios[]` | `itemId`, `ajusteRateado`, `liquido`, `unidades[]` com UUID em `unidadeId` e `liquido` |

O evento `CONCLUIR_VENDA` em `GET /:vendaId/historico` inclui o recibo em `conclusao`. O detalhe usa a política histórica e informa `elegivelComercialmente: false` após a conclusão. O recibo preserva a avaliação feita ao concluir. Somente o administrador vê o custo cadastral histórico no detalhe. O custo ausente aparece como nulo para esse perfil. Recibos e auditoria omitem custos, CPF e IMEIs.

O servidor confere a chave por empresa antes da versão. Mesma filial, autor autorizado, venda, versão enviada e conteúdo normalizado na mesma ordem retornam a fotografia original com `repetida: true`, inclusive após o prazo e o fechamento. Alterar a ordem das entradas muda o comando. O envelope HTTP da seção inicial vale também aqui. Dados inválidos ou acima da capacidade individual geram 400. Falta de sessão, autorização e venda no escopo geram 401, 403 e 404 respectivamente. Conflitos de chave, estado, versão, cadastro ausente, política, prazo, caixa, cobertura ou saldo geram 409. Falhas internas geram 500 e revertem a transação.

**Cobrança externa.** O rollback interno não estorna PIX ou cartão confirmado manualmente. Diante de resposta incerta, repita a mesma chave e o mesmo conteúdo antes de qualquer nova cobrança. Se a cobrança externa ocorreu e a venda não foi concluída, o estabelecimento deve reconciliá-la manualmente.

**Persistência e evolução.** A transação autorizada coordena estoque, caixa, rateios, custo, venda, recibo e auditoria. Decimais de totais e rateios conservam a precisão de até 28 dígitos inteiros. O cálculo usa centavos BigInt, HALF_UP e corrige diferenças pelo maior erro de arredondamento no sentido do resíduo. Desempata por criação e ID do item, depois por UUID da unidade. Para QUANTIDADE, quantidade e líquido da linha preservam a base proporcional sem expandir bilhões de unidades. Para UNIDADES, cada vínculo vendido guarda seu líquido. A #88 usa esses valores originais no pós-venda descrito abaixo.

## Consultas do PDV

Na mesma base de filial, substituir `vendas` pelo recurso da tabela. Usar GET com `paraVenda=true`. Omissão ou `false` mantém o contrato administrativo. `codigoBarras` exige o modo de venda. Paginação após a seleção de elegíveis.

| Recurso | Filtros adicionais | Campos por item |
|---|---|---|
| `produtos` | `busca` por trecho literal do nome sem distinguir caixa, `codigoBarras` exato, preservando zeros | id, nome, controleEstoque, codigoBarras, precoVenda |
| `unidades-fisicas` | `produtoId` | id, produtoId, localAtualId, imeis |
| `locais/saldos` | `produtoId`, `localId` | produtoId, localId, produto, local, quantidade física, disponivel, reservado |
| `estoque/saldos` | `produtoId`, `localId`, `classificacao` | produtoId, produto (id, nome, codigoBarras), classificacao, fisico, disponivel, reservado, emTransito, atualizadoEm nulo, localId e local quando filtrado por local |

Para IMEI exato, enviar `POST /unidades-fisicas/busca` com origem autorizada e corpo JSON com `imei` e, opcionalmente, `produtoId`, `pagina` e `limite` como strings. A rota aplica disponibilidade para venda e retorna a mesma página, com HTTP 200 e `Cache-Control: no-store`.

O PDV pode consultar o mesmo termo como código de barras, IMEI e nome. Para um termo de 15 dígitos, as consultas de produto também usam JSON em `POST /produtos/busca`, com os filtros `codigoBarras`, `busca`, `pagina` e `limite` como strings. O GET em modo de venda rejeita esses termos para evitar o envio de IMEI pela URL.

Em produtos, categoria e condição são filtros administrativos. Ordenação por nome e ID, por UUID nas unidades e por nome, produto e local nos saldos locais. Somente produtos vigentes com saldo livre próprio na loja e local ativo. O filtro de unidades aplica RC-01, confere localização e classificação. UUID identifica a unidade com zero ou vários IMEIs. Cada local oferece o físico menos as reservas ativas. A busca omite locais esgotados e UUIDs reservados. Um produto parcialmente livre continua visível. A soma da filial inclui o físico e o reservado dos locais esgotados. O trânsito fica separado.

## Transações e evolução

`AppModule → VendasModule → AuthorizationModule / AuditModule`. O adaptador Prisma compõe `PrismaCaixaTransaction.bloquearCaixaAberto` e a auditoria com a mesma conexão do executor autorizado. Leituras usam snapshot consistente. A autorização é revalidada inclusive na repetição. A chave por empresa serializa tentativas por advisory lock transacional. O hash inclui comando normalizado, chave e conteúdo. O resultado é reconstituído com versão e vínculo originais antes de comparar a versão corrente. O histórico depende da preservação desses registros. A auditoria operacional acompanha a transação e falhas revertem todos os efeitos.

Ordem de locks utilizada após autorização e chave de venda:

- Abertura bloqueia a linha de caixa pela função compartilhada com fechamento e insere a venda. O fechamento usa a chave de caixa antes da mesma linha e dispensa lock de venda.
- Vínculo bloqueia a venda, verifica propriedade e versão e disputa a chave única do cliente por empresa e CPF. Cada comando registra resultado e auditoria antes do commit.
- O comando de item bloqueia a venda, o produto, o local e os saldos local e agregado. O produto também serializa a composição de unidades, as correções, a OS e a reconciliação. Cancelamento e expiração bloqueiam a venda, os produtos ordenados por UUID e os agregados correspondentes. Cada operação usa o relógio do PostgreSQL após os locks. A igualdade com o prazo já impede edição ou consumo.
- `VendasTransaction.prepararConsumo(id, versao)` bloqueia venda, produtos, locais e saldos, valida a cobertura e entrega as reservas ativas dentro da mesma transação. A #87 serializa a conclusão com o fechamento e gera chaves filhas para cada movimento. A #88 estende o ledger com estornos e admite esperado eletrônico negativo. PDV e histórico visual pertencem às #89 e #91.

## PostgreSQL 18 e DC-05

A migration `20261212020000_vendas` acrescenta seis tabelas com RLS forçado. Custos têm policy exclusiva de administrador. Na versão inicial o runtime só insere clientes, comandos e campos de abertura, atualiza vínculo/versão da venda e completa exclusivamente campos nulos (`nome`, `telefone`) em `clientes` sob trigger e privilégio de coluna. As novas unicidades em usuários e unidades físicas e os índices em vendas e produtos exigem locks de DDL e leitura das tabelas na implantação. Dimensionar a janela conforme o volume.

O bootstrap de volumes novos (`docker/postgres/init/10-korus-roles.sh`) provisiona o papel `korus_vendas_expiracao`. Em banco/cluster preexistente (desenvolvimento local com volume Docker já inicializado, homologação ou produção), provisionar o papel de forma idempotente **antes** de `prisma migrate deploy` / `prisma migrate dev` com credencial administrativa do cluster (`POSTGRES_USER`), pois `korus_migrator` permanece com `NOCREATEROLE`, usando `docker/postgres/provision-vendas-expiracao-role.sql` sem atribuir o papel a `korus_runtime` nem a `korus_migrator`:

Conferir previamente o contêiner, o volume, a porta publicada, o banco e o usuário efetivo. Os valores de inicialização do Docker e as credenciais persistidas no volume têm ciclos de atualização distintos. Em desenvolvimento, um acesso administrativo local já permitido pelas regras vigentes pode ser utilizado após confirmar a identidade do cluster. A conta de aplicação e o migrador conservam seus atributos restritos. Para uma tentativa já registrada como malsucedida, preservar backup completo e comprovar a restauração antes de regularizar o histórico. A decisão de usar `migrate resolve --rolled-back` exige comprovação de rollback integral ou reversão aprovada dos efeitos parciais, seguida de ensaio sobre a restauração do banco afetado.

```bash
# Banco principal preexistente (desenvolvimento local)
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < docker/postgres/provision-vendas-expiracao-role.sql

# Quando usar prisma migrate dev com shadow database preexistente
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "${KORUS_SHADOW_DB:-korus_shadow}"' < docker/postgres/provision-vendas-expiracao-role.sql
```

A migration `20261213010000_reservas_venda` acrescenta reservas e revisões de prazo com RLS forçado e autoriza escritas delimitadas de itens e vendas. Antes do DDL, bloqueia alterações nos saldos e verifica se o legado pode ser migrado sem ajustes. Falha de integridade interrompe a transação. Reservas ativas por unidade têm unicidade parcial. Em liberações parciais por quantidade, o saldo remanescente continua no registro original e o segmento liberado referencia sua origem.

O provisionamento acima cria o grupo sem login. Para executar o processador, fornecer `VENDAS_EXPIRACAO_DATABASE_URL` do mesmo banco a partir da configuração privada do backend. Usar login PostgreSQL exclusivo LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE com CONNECT e associação somente a `korus_vendas_expiracao`. Não compartilhar credenciais com a aplicação ou o migrador. A ausência de URL em produção impede a inicialização. Em desenvolvimento sem URL, há aviso e o processo periódico permanece desligado. O vencimento continua bloqueando os comandos do carrinho em aberto.

O serviço Nest verifica o papel, executa imediatamente e a cada 60 segundos sem sobrepor ciclos, até 32 vendas por ciclo e uma transação por venda. A conexão usa `SET LOCAL ROLE` e espera de lock de até três segundos. A função restrita `korus_expirar_proxima_venda()` não recebe IDs, seleciona por prazo e UUID com `SKIP LOCKED`, valida a tupla persistida sob locks compartilhados da empresa e filial, confere os bloqueios de estoque e devolve somente um booleano. O mesmo commit libera, muda estado e versão e audita SISTEMA com identificador `korus.vendas.expiracao`. Em erro, o ciclo termina, reverte a venda atual e tenta novamente no próximo ciclo. Vendas congeladas permanecem pendentes sem extensão. A função de validação da #84 continua limitada à tupla conhecida. O papel técnico não ganha leitura geral ou DML direto.

Em `backend/`, `npm run test:persistence:isolated -- --vendas-migration-proof` testa o upgrade no shadow com histórico confirmado e a instalação limpa em banco separado. O runner cria login técnico temporário no cluster descartável e a suíte confere o isolamento com SET ROLE.

## Pós-venda · MVP-19 (#88)

### Projeções de consulta · MVP-21 (#91)

A listagem inclui contagens por situação sobre o conjunto filtrado e vendedores com vendas na filial autorizada, independentemente dos filtros e da paginação. A listagem acrescenta `vendedor: { nome }`, `cliente` pela mesma projeção do detalhe e `totalLiquido` original (nulo antes da conclusão). O detalhe acrescenta `vendedor` e o histórico acrescenta `atorNome`. Para cada item, `localId` identifica a origem registrada na venda e `localDescricao` traz a descrição atual desse local. Os nomes vêm do cadastro atual e podem ser nulos quando indisponíveis; não são snapshots de identificação pessoal. `vendedorNome` filtra por trecho do nome, sem distinguir maiúsculas/minúsculas, com até 120 caracteres. A projeção SQL `korus_vendas_nomes_responsaveis()` exige contexto válido de administrador ou operacional e filial ativa, retorna somente IDs e nomes de responsáveis já vinculados às vendas/comandos dessa filial e não concede leitura geral de usuários. A nova migração deve ser aplicada antes de usar essas consultas.

O frontend oferece `/app/vendas` (PDV e histórico), preservando `/app/vendas/nova`, e `/app/vendas/:vendaId`. O comprovante fica em `/documentos/vendas/:vendaId?filialId=...`, fora do shell, com impressão em bobina de 80 mm. O documento preserva valores originais e identifica separadamente o pós-venda. Para vendas novas, `identificacaoComprovante` apresenta nome e CPF/CNPJ fixados na conclusão, com documento completo se `CLIENTES` estiver habilitado e mascarado se estiver desligado. Vendas antigas usam o cadastro atual quando `CLIENTES` está habilitado. Com o módulo desligado e sem fotografia, o comprovante é emitido sem identificação do cliente. A consulta de comprovante exige Vendas e Caixa, sessão autorizada na filial e venda concluída. O campo `origem` da identificação é `CONCLUSAO` ou `CADASTRO_ATUAL`. O comprovante é **SEM VALOR FISCAL**.

Use a base de filial acima, sessão autorizada, Origin e JSON nas mutações. Somente ADMINISTRADOR da filial ativa escreve, inclusive em replay. OPERACIONAL consulta sua filial sem custo. SUPER_ADMIN não acessa essas rotas. Todas as filiais continua restrito a leitura administrativa, sem rota consolidada nesta entrega.

| Rota relativa | Dados além de `versaoEsperada` e `chaveIdempotencia` | Resultado |
|---|---|---|
| POST `/:vendaId/cancelamento` após conclusão | `caixaId`, `justificativa`, `destinacoes[]`, `estornos[]` | 200, CANCELADA |
| POST `/:vendaId/devolucoes` | `caixaId`, `justificativa`, `itens[]`, `estornos[]` | 201, DEVOLVIDA_PARCIAL ou DEVOLVIDA_INTEGRAL |
| GET `/:vendaId/devolucoes` | apenas query `pagina`, `limite` | 200, página de devoluções da mais antiga à mais recente |
| POST `/:vendaId/devolucoes/:id/inspecoes` | `itens[]` pendentes da devolução identificada por `:id` | 201, mesmo estado |
| POST `/:vendaId/cancelamento/inspecoes` | `itens[]` pendentes do cancelamento | 201, CANCELADA |

O cancelamento de carrinho continua aceitando o corpo anterior e liberando reservas. Os campos de caixa, estornos ou destinações identificam o contrato pós-conclusão. Cancelar exige CONCLUIDA sem devolução, todos os itens e estorno integral. Devolver exige CONCLUIDA ou DEVOLVIDA_PARCIAL, com ao menos uma linha. O estado se torna integral quando todos os itens foram devolvidos, inclusive itens gratuitos. O prazo de reserva deixa de condicionar a operação depois da conclusão.

### Exemplo de devolução com pagamento misto

```json
{
  "chaveIdempotencia": "bc4cd300-2e01-4c90-a426-e175a946c175",
  "versaoEsperada": 4,
  "caixaId": "cf35e0ec-914c-442b-98ed-d94b88350fe6",
  "justificativa": "Retorno do item",
  "itens": [
    {
      "itemVendaId": "296f49b8-f67a-4273-bbee-b44f05094fb6",
      "quantidade": 1,
      "resultado": "PENDENTE_INSPECAO"
    }
  ],
  "estornos": [
    { "pagamentoOriginalId": "17ca6183-ef6f-48dc-8744-3f56557af3a2", "valor": "0.35" },
    { "pagamentoOriginalId": "42ae5c61-c737-4e69-b291-773ae5a7427d", "valor": "12.00", "confirmadoManualmente": true }
  ]
}
```

O exemplo supõe R$ 12,35 devolvíveis, com R$ 0,35 em dinheiro e R$ 12,00 eletrônicos. O cliente escolhe a alocação, uma parcela positiva por pagamento original, até 50. O servidor deriva o meio, exige confirmação manual somente nos eletrônicos e verifica o teto líquido de cada pagamento e a soma exata. Omitir a confirmação para dinheiro. Mesmo com líquido zero, informar o caixa aberto da filial e `estornos: []`. Veja [Caixa](../caixa/CONTRATOS.md).

Para QUANTIDADE, defina `C(q) = HALF_UP(liquidoEmCentavos × q / quantidadeVendida)`. A parcela é `C(acumulada + devolvida) − C(acumulada)`. A última parcela recebe todo o saldo restante. A soma independe do agrupamento e aceita parcelas nulas. Para UNIDADES, enviar `unidadesIds` com exatamente um UUID distinto por unidade selecionada. Vale o líquido individual da conclusão, com reserva consumida e baixa correspondente. Desconto, acréscimo, origem e custo permanecem históricos. Omitir `unidadesIds` em QUANTIDADE.

### Exemplo de resolução posterior

```json
{
  "chaveIdempotencia": "aeb02e73-e774-47fe-8f6a-c68f17884f89",
  "versaoEsperada": 5,
  "itens": [
    {
      "itemVendaId": "296f49b8-f67a-4273-bbee-b44f05094fb6",
      "quantidade": 1,
      "resultado": "APTO_REVENDA",
      "condicao": "Íntegro e conferido",
      "destinacao": "Revenda",
      "localId": "108741b6-f567-484b-9980-8884948198be"
    }
  ]
}
```

As mesmas linhas são válidas em `itens` na devolução e `destinacoes` no cancelamento. Para `NAO_APTO_REVENDA`, informe condição e destinação sem local. Para `PENDENTE_INSPECAO`, omita esses três campos. Só a primeira operação admite pendência. É possível fracionar a resolução de uma quantidade e separar resultados por linha. Cada unidade só pode ser resolvida uma vez por ciclo. Inspeção posterior não recebe caixa nem estornos. Justificativa, condição e destinação exigem texto aparado de 1 a 500 caracteres sem controles quando aplicáveis. Não envie identificadores pessoais ou credenciais em texto livre.

### Recibos, consultas e integração da #91

Cada mutação retorna `{ venda, posVenda, repetida }`. O cabeçalho preserva o caixa original. `posVenda` inclui `operacaoId`, `origemId`, `caixaId`, `ocorridoEm`, `total`, `itens`, `inspecoes` e `estornos`. A inspeção posterior aponta para a operação inicial, com caixa nulo, total zero e sem novas linhas financeiras. Guarde o UUID do comando para recuperar a resposta se houver perda de conexão. A repetição autorizada precede a checagem de versão, saldo e caixa. UUIDs são normalizados, unidades e parcelas ordenadas por ID e valores normalizados a duas casas. Preserve a ordem das linhas. Cada comando novo soma uma versão, inclusive inspeção em venda terminal. Antes de gravar o recibo, o PostgreSQL confere ator, escopo, estado e versão e compara o JSON com a projeção dos efeitos daquela operação. Campos extras e divergências são rejeitados. O replay usa o recibo gravado na versão original, inclusive após novos comandos ou fechamento do caixa.

- GET da venda concluída acrescenta `concluidaPor`, `dinheiroRecebido`, `troco`, `pagamentos` com `estornado` e `remanescente`, `rateios` por item com `ajusteRateado`, `liquido`, `unidades`, `devolvida`, `remanescente` e `valorDevolvido`, além de `posVenda[]`. O instante permanece em `concluidaEm`.
- A página de devoluções e o detalhe mostram operações originais, estornos, quantidades pendentes em `itens[].pendente` e resoluções com ator, versão, instante e entrada quando aplicável. O detalhe também inclui o cancelamento. O histórico paginado usa o recibo em `posVenda` na versão de cada evento. Relacione `itemPosVendaId` com a linha de retorno original. Os recibos omitem textos livres e custos. A auditoria da inspeção por item e da operação de venda inclui a destinação minimizada. Na consulta, o contexto operacional mantém os dados estruturados da resolução e recebe `null` para justificativa, condição e destinação. O PostgreSQL restringe a leitura desses textos ao administrador autorizado. O HTTP aplica minimização ao exibi-los. Consulte a venda novamente para obter os saldos atuais.
- Dados desconhecidos, soma calculada enviada pelo cliente ou confirmação incompatível recebem 400. Sessão inválida recebe 401, perfil indevido 403, venda ou operação ausente no escopo 404. Estado, saldo, vínculo físico, versão, chave, caixa fechado e reposição de produto excluído geram 409. Rejeição inesperada inclusive no commit retorna erro seguro e reverte a transação.

### Persistência e ordem de bloqueio

`AuthorizedTenantTransactionExecutor` revalida o contexto. Vendas bloqueia a chave principal e a venda. O histórico concluído dispensa política comercial e reservas ativas. Chaves filhas são derivadas da chave principal por participante e posição da entrada ou ID do pagamento, bloqueadas em ordem de UUID. O HTTP bloqueia os produtos vendidos em ordem de UUID, os pares local/produto, os saldos agregados e os UUIDs físicos antes do caixa. A escrita SQL direta bloqueia a venda e os mesmos produtos na mesma ordem antes de adquirir o caixa. Se o destino da reposição quantitativa estiver ocupado, o SQL direto retorna `55P03`. Reverta a transação e repita o comando completo. O motor de estoque e o participante financeiro reutilizam a conexão. A inspeção posterior dispensa o lock do caixa.

As tabelas de operações, linhas, inspeções e estornos usam RLS ENABLE/FORCE, FKs compostas e grants de leitura e inclusão. O schema Prisma mapeia as FKs. O SQL mantém `DEFERRABLE INITIALLY DEFERRED` na FK da chave da venda, atributo que o Prisma não representa. O runtime insere filhos apenas na versão em formação. O banco impede transição isolada, preserva as colunas da conclusão e confere limites, vínculos, entradas, recibos e auditoria no commit. A interface, o comprovante e o histórico consolidado ficam para a #91.
