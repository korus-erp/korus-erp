# Orçamentos comerciais · A01–A09 e B01–B06 (#160–#174)

Em **Orçamentos → Lista → Novo orçamento** ou **Abrir**, selecione produtos, ajuste quantidades, confira o frete e as observações e escolha **Salvar rascunho**. A lista mantém a página ao voltar. Há confirmação de saída com alterações e revisão em conflito. Salvar persiste o rascunho. Emitir confirma a proposta comercial. A01 não exige cliente nem caixa. As demais jornadas do [adendo ORC](../../../docs/requisitos/02-catalogo-de-requisitos.md#adendo-orc--orçamentos-comerciais-bloco-a) têm tickets próprios.

## Transporte e projeções

Base `/empresas/:empresaId/filiais/:filialId/orcamentos`, prefixada por `/api/empresa` no BFF. Administrador na filial ativa e Operacional vinculado, com ORCAMENTOS e CATALOGO na sessão. Revalidar também em repetição. Mesma origem, Origin em POST/PATCH, respostas privadas sem cache. Erros `{statusCode, code, message, requestId}` com 400 de validação, 401 de sessão, 403 de autorização (inclusive MODULE_DISABLED), 404 fora do escopo e 409 de concorrência ou chave divergente.

| Método e sufixo | Entrada | Saída |
| --- | --- | --- |
| GET | pagina, limite | 200 página de resumos, criação e ID decrescentes |
| GET /:id | UUID | 200 rascunho com conferência de preços, janela de validade, situação do catálogo e saldo livre opcional por linha ou versão comercial imutável |
| POST /:id/emitir | comando de emissão | 201 versão comercial, inclusive na repetição idêntica |
| POST /produtos | { busca?, produtoIds?, pagina?, limite? } | 200 página de { produtoId, nome, precoUnitario, referencia, saldoLivre? } do catálogo vigente, filtrável por nome e por até 100 UUIDs |
| POST | comando | 201 detalhe |
| PATCH /:id | comando completo com versaoEsperada | 200 detalhe |

Página `{ itens, total, pagina, limite }` a partir de 1, tamanho 20 por padrão, até 100. Resumo `{ id, numero, vendedor, criadoEm, estado: "RASCUNHO", versao, total }` com nome do vendedor original e instante ISO. Detalhe acrescenta `{ subtotal, frete, observacoes, itens: [{ produtoId, nome, precoUnitario, quantidade, total }] }`. Valores em reais, strings com duas casas.

Comando `{ chaveIdempotencia, itens: [{ produtoId, quantidade, referencia?, escolhaPreco? }], frete?, observacoes?, versaoEsperada?, justificativaPreco? }`. Chave UUID por autor e filial, reutilizada para repetir o mesmo comando. Versão técnica inteira exigida só no PATCH. A referência do seletor detecta mudança entre a seleção e a inclusão persistida. O catálogo fornece o nome e o valor dos produtos novos. Repetições somam quantidades até 2.147.483.647 por produto, de 1 a 200 produtos distintos. Frete padrão zero, decimal não negativo até 999999999.99, HALF_UP ao centavo. Observações opcionais em NFC com quebras LF e até 2.000 caracteres.

O primeiro salvamento atribui ORC-000001 em diante por empresa. A identidade, filial e vendedor permanecem fixos. Cada salvamento acrescenta uma edição técnica com autor, itens e totais exatos e auditoria atômica, sem criar versão comercial. O recibo da operação é a própria edição. Não há efeitos em PDV, estoque, reservas, entrega ou caixa.

## Cliente opcional

O comando de criação e edição aceita também `clienteId`. Um UUID vincula ou substitui o cliente da empresa, inclusive de outra filial. O servidor exige CLIENTES na sessão e rejeita IDs externos com 404. Omitir o campo conserva o vínculo anterior ou cria sem cliente. Enviar `null` remove explicitamente. A versão esperada e a chave de idempotência também protegem essa escolha.

Lista e detalhe incluem `clienteVinculado` e `cliente`. Com acesso e vínculo, a projeção atual contém somente `{ id, nome, documento }`, com nome opcional e documento mascarado. Sem acesso, o servidor mantém o ID na edição e devolve somente `clienteVinculado` e `cliente: null` para a identificação. O rascunho vinculado pode ser salvo, mas exige recuperar o acesso ou remover o vínculo antes de emitir.

**Identificar cliente** e **Trocar cliente** usam [POST de seleção de Clientes](../clientes/CONTRATOS.md) com CPF ou CNPJ no corpo. Se a busca não encontrar o documento, **Cadastrar cliente** abre o formulário empresarial. Salvar o cadastro seleciona o cliente. Apenas **Salvar rascunho** persiste a escolha na proposta.

## Preços históricos (#163)

O GET do detalhe acrescenta `conferenciaPrecos: { podeAutorizarExcecao, itens: [{ produtoId, capturadoEm, preservarAte, exigeExcecao, vigente }] }`. Datas são instantes ISO. `vigente` contém `{ precoUnitario, referencia }` ou é `null` para produto excluído. POST e PATCH retornam o conteúdo da edição gravada, inclusive ao repetir a chave.

No PATCH, envie a referência do GET para comparar linhas mantidas. Uma linha com preço alterado e referência válida usa por padrão o preço vigente. Envie `escolhaPreco: "ANTERIOR"` para preservar a captura ou `"VIGENTE"` para capturar novamente o preço do catálogo. `escolhaPreco` exige referência e os campos `escolhaPreco` e `justificativaPreco` são exclusivos do PATCH. O servidor aceita apenas escolhas e referências e resolve os valores na transação autorizada. Preço alterado sem referência e referência divergente recebem 409. Para revisar itens ainda não salvos, consulte `POST /produtos` por ID. Uma linha persistida de rascunho com produto excluído continua visível para remoção ou substituição explícita.

Preservar mantém o instante de origem da captura. O prazo do rascunho termina sete dias corridos após esse instante, inclusive no instante limite. Depois, o Administrador precisa informar `justificativaPreco` de 1 a 500 caracteres para salvar a escolha. A auditoria registra autor, produto, preço, instante da captura, prazo anterior e justificativa na mesma transação. Salvar a exceção preserva o preço no rascunho e mantém o prazo original para a nova conferência.

`resolverPreco` recebe a captura anterior, o catálogo relido e o perfil autorizado. Emissão e revisão usam a mesma política com a validade formal já calculada no fim do dia em Brasília. Use `EMISSAO` para a primeira autorização formal de uma captura. Use `REVISAO` para preservar uma captura de versão comercial, informando o prazo autorizado nela. Estender esse prazo ou preservar após seu vencimento exige justificativa administrativa. Adotar o vigente inicia outra captura. O chamador que emite deve gravar o prazo e a captura devolvidos junto com a versão comercial e a auditoria. A validação comercial rejeita produto excluído com orientação de remoção ou substituição.

## Emissão explícita (#164)

No rascunho, GET inclui `janelaValidade: { minima, sugerida, maxima }` em AAAA-MM-DD, calculada em Brasília para hoje, +7 e +90 dias. Confirme no detalhe após salvar os dados cadastrais, produtos, quantidades, frete e observações. A data só é registrada ao emitir. O servidor valida novamente os limites inclusivos. A lista e o detalhe calculam EMITIDO ou EXPIRADO a cada leitura, até o último milissegundo da validade em Brasília. Rascunhos não vencem.

Envie `{ chaveIdempotencia, versaoEsperada, validade, itens: [{ produtoId, referencia, escolhaPreco? }], justificativaPreco? }`. Informe uma referência vigente por produto da edição salva. A escolha padrão é VIGENTE. ANTERIOR segue a regra de sete dias do rascunho e a exceção administrativa com justificativa. A autorização registrada cobre toda a validade comercial. Produto excluído exige remoção ou substituição. Cliente vinculado exige CLIENTES até a emissão, salvo remoção explícita anterior. Mudanças concorrentes e alterações após emissão retornam 409. Uma repetição idêntica autorizada retorna a mesma versão.

O POST e o GET após emissão retornam `{ id, numero, versao, versaoComercial, estado, emitidoEm, validadeAte, empresa, filial, cnpj, endereco, contato, vendedor, responsavel, clienteVinculado, cliente, itens, subtotal, frete, total, observacoes, condicoes }`. A versão técnica identifica a edição de origem. A primeira versão comercial é 1. Os instantes são ISO. Cada linha contém nome, atributos comerciais, quantidade, precoUnitario e total. Lista e detalhe preservam nome e documento mascarado do cliente, sem ID cadastral, inclusive sem CLIENTES. Não há saldo, custos, autorizações internas ou efeitos de venda. Se a apresentação falhar, reabra o orçamento pela lista. A exportação usa a mesma versão.

## Revisão e histórico (#165)

No detalhe de uma emissão, **Iniciar revisão** cria a edição a partir da última versão comercial. **Retomar revisão** recupera o trabalho da equipe. Salve alterações de quantidade, frete, cliente e observações e reabra para emitir. A lista apresenta uma linha por orçamento com os valores da última emissão, `versaoComercial`, `validadeAte` e `revisaoAtiva` quando já houve emissão. O detalhe da emissão inclui `versao` da edição de origem, `versaoAtual` para novos comandos e `revisaoAtiva`. O contrato transacional `documento(id)` informa se há revisão em elaboração para consumidores autorizados.

| Método e sufixo | Entrada | Saída |
| --- | --- | --- |
| POST /:id/revisar | chaveIdempotencia e versaoEsperada | 201 com versao da edição aberta |
| GET /:id/revisao | UUID | 200 detalhe editável com revisaoAtiva, 404 se ausente |
| POST /:id/descartar | chaveIdempotencia, versaoEsperada, confirmado igual a true e justificativa de 1 a 500 caracteres | 201 com versao técnica após descarte |
| GET /:id/versoes/:comercial | UUID e inteiro positivo | 200 documento da versão solicitada com situação atual ou 404 |

A revisão usa PATCH e POST /:id/emitir com a versão técnica da edição ativa. Na conferência, `precoDaProposta: true` indica que `precoAnterior` e `preservarAte` vêm da última emissão, inclusive depois de salvar com o preço vigente. Escolher o vigente inicia outra captura. Preservar o preço anterior mantém o prazo de origem mesmo ao emitir com validade mais curta. Após o vencimento ou para estender o prazo, exige-se Administrador com justificativa de preço. A emissão revalida produtos, referências e prazos. Produtos excluídos exigem remoção ou substituição antes de emitir.

Cada comando de revisão usa a mesma trava transacional do orçamento e a mesma proteção de repetição. As edições são incrementais. A última edição posterior à última emissão indica revisão aberta, salvo quando contém a justificativa de descarte. O descarte registra autor, motivo e instante na edição e audita a transição sem copiar texto livre para o evento. A emissão acrescenta a versão comercial seguinte junto com seus itens e auditoria. Toda versão comercial com sucessora passa a ser exibida como SUBSTITUIDA. **Versão anterior**, **Próxima versão** e **Versão atual** permitem consultar o histórico com a identificação mascarada original, inclusive sem CLIENTES.

No smoke abaixo, o colega emite e abre uma revisão. O vendedor original a descarta, abre outra e emite a versão 2. O histórico mostra a primeira versão substituída.

## Cancelamento definitivo (#166)

Somente o vendedor original ainda autorizado ou o Administrador na filial ativa pode cancelar RASCUNHO ou EMITIDO. O detalhe indica `podeCancelar`. Na proposta com revisão aberta, cancele no detalhe da emissão atual. A ação encerra também a revisão. No rascunho, salve ou descarte alterações locais antes de cancelar.

Envie `POST /:id/cancelar` com `chaveIdempotencia` UUID, `confirmado: true`, `justificativa` de 1 a 500 caracteres e o par de versões observado. Use `versaoEsperada` igual a `versao` do rascunho ou `versaoAtual` do documento e `comercialEsperada` igual a null no rascunho ou à última `versaoComercial`. Emitir conserva a versão técnica. Conferir o par sob a trava comum evita cancelar uma nova emissão por engano. Sucesso e repetição idêntica autorizada retornam 201 com `{ estado: "CANCELADO", versao }`. Versões divergentes, nova tentativa após o encerramento e chave reutilizada com conteúdo distinto retornam 409.

A edição técnica final conserva autor, instante, motivo e conteúdo. A política de inserção de itens exige que os itens de encerramento sejam gravados na mesma transação. O novo identificador de transação fica nulo em edições anteriores à migração. O evento CANCELAR_ORCAMENTO registra a transição sem texto livre. A lista, o detalhe e cada versão comercial passam a exibir CANCELADO. Uma versão histórica com sucessora mantém `substituida: true` para reimpressão. O rascunho cancelado retorna os dados salvos sem conferência de preços, saldo ou janela de emissão. Durante a tentativa ativa ou após a conclusão, o cancelamento do orçamento é bloqueado.

No smoke abaixo, o colega emite sem poder cancelar. O vendedor original confirma o cancelamento da segunda emissão e consulta a primeira no histórico. Na suíte Fastify, filtre por `Orçamentos cancela` para conferir autorização por ID, rejeição de edição, corrida com emissão, repetição e rollback.

## Disponibilidade informativa

A busca inclui todo produto vigente da filial, inclusive com saldo zero. O detalhe do rascunho informa `catalogoVigente` por linha e preserva a captura de produtos excluídos logicamente. A busca e o detalhe incluem `saldoLivre` somente para produtos vigentes quando a fotografia da sessão autoriza ESTOQUE. O Estoque calcula o saldo próprio livre nos locais ativos da filial e desconta reservas ativas. Trânsito e terceiros ficam fora da contagem. Em produtos individualizados, a consulta usa unidades conferidas e observa a reconciliação. `0` indica ausência de saldo livre. `null` indica que a composição não permite afirmar um saldo confiável.

O editor compara a quantidade digitada com o último saldo consultado. Uma busca atualiza as linhas cujos produtos aparecem na página de resultados. Reabrir o rascunho atualiza todas as linhas. O saldo é uma projeção exclusiva da busca e do detalhe autorizados. A consulta é independente de VENDAS_CAIXA.

## Pesquisa e consulta consolidada (#167)

O GET da lista aceita somente paginação. Use POST `/pesquisar` para combinar filtros opcionais, com Origin e o mesmo resultado paginado. O BFF usa os mesmos sufixos e mantém os critérios em memória ao voltar do detalhe. Dados pessoais ficam no corpo do POST.

| Campo | Critério |
| --- | --- |
| numero | Número exato em texto, como 1 ou ORC-000001 |
| nome, vendedor | Trecho literal do nome exibido, sem distinguir maiúsculas de minúsculas |
| documento | CPF ou CNPJ exato, normalizado pelo contrato de Clientes |
| estado | RASCUNHO, EMITIDO, EM_CONVERSAO, CONVERTIDO, EXPIRADO ou CANCELADO |
| criacao, validade | Dia em Brasília, AAAA-MM-DD |
| filialId | UUID opcional somente no consolidado |
| pagina, limite | Mesmos limites do GET |

Nome do cliente e documento exigem CLIENTES na sessão. A busca considera a edição da última emissão, mesmo com revisão aberta, ou a edição atual do rascunho. A listagem conta cada orçamento uma vez, com o mesmo escopo e critérios da página, inclusive em páginas vazias.

Em **Todas as filiais**, o Administrador usa a base `/empresas/:empresaId/orcamentos` para GET da lista, POST de pesquisa, GET /:id e GET /:id/versoes/:comercial. O servidor restringe a consulta às filiais ativas da própria empresa. A lista inclui o nome da filial em `filial`. O detalhe retorna `podeCancelar: false`. Rascunhos nesse contexto omitem a conferência de preços, o saldo e a janela de emissão. Selecione a filial de origem para alterar a proposta.

## Prévia, impressão e PDF (#168)

Na edição de uma proposta salva, **Visualizar prévia** mostra RASCUNHO com os preços selecionados, quantidades e totais da conferência atual. Salve alterações nos itens, vínculo, frete e observações antes de abrir a prévia. Ela consulta a identidade publicada e não emite, inicia validade nem disponibiliza arquivo oficial.

Após a emissão, escolha **Visualizar e imprimir PDF** e use a impressão do leitor em A4. **Baixar PDF** salva a mesma versão comercial e permite abrir o documento em um leitor externo. Se falhar, repita a ação na mesma versão, inclusive pelo histórico.

Nas bases da filial e consolidada, o BFF e a API oferecem GET `/:id/versoes/:comercial/pdf`. A autorização e a fotografia são as de GET da versão. A resposta 200 é `application/pdf`, com `Cache-Control: private, no-store` e `Content-Disposition: inline; filename="ORC-000123-v2.pdf"`. Versões inexistentes retornam 404. O servidor gera o arquivo em memória e consulta a publicação vigente da sessão após autorizar o documento. Ausência de logo preserva o tema com logo Korus. Publicação indisponível ou inválida e falha na leitura da imagem restauram a marca Korus integralmente. A geração não altera a proposta. A fonte Helvetica do pdf-lib cobre português brasileiro. Linhas fora do repertório WinAnsi usam o renderizador de texto do Sharp e preservam o original em ActualText. Os glifos disponíveis dependem das fontes do ambiente.

## Demonstração sintética

O cenário cria duas propostas com os mesmos valores e observações. Na primeira, o vendedor cota seis cadeiras com quatro livres. Na segunda, também cadastra um cliente durante a edição. O colega confere o saldo parcial e o documento mascarado.

Em `backend/`, com Docker e Chromium disponíveis, execute `npm run test:persistence:isolated -- --orcamentos-browser-smoke`. O runner usa PostgreSQL descartável, Fastify e uma cópia temporária do frontend. O Super Admin habilita Orçamentos e um vendedor salva 1 × R$ 2.499,90 e 6 × R$ 649,95 com R$ 150,00 de frete. Outro vendedor da filial abre a proposta de R$ 6.549,60 em desktop e celular. O runner verifica que o saldo permanece em quatro, repete a consulta em uma sessão sem Estoque e informa o diretório das capturas. Para as provas HTTP de saldo, concorrência, isolamento e rollback, execute `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts`.

O cenário A04 sobe o preço do notebook para R$ 2.600,00 e reduz o da cadeira para R$ 600,00. O colega preserva o preço do notebook e adota a redução da cadeira, totalizando R$ 6.249,90 com o frete. Depois de vencer a captura, o Operacional vê a opção indisponível e o Administrador salva a exceção justificada.

O Administrador pesquisa ORC-000002 em Todas as filiais, abre o histórico da proposta cancelada e retorna à pesquisa em 1440 e 390 px. O teste de interação cobre a volta à página 2 com o filtro por documento preservado.

O smoke registra a prévia em desktop e celular e salva os arquivos primeira-impressao.pdf e reimpressao.pdf da versão 1 de ORC-000002, antes e depois de publicar Casa da Serra. Confira o total de R$ 6.350,00 nos dois documentos.

## B01 · Conferência sem efeitos

Na base da filial, `POST /:id/conferir` recebe `{versaoEsperada, comercialEsperada}` (inteiros positivos, correspondem a `versaoAtual` e `versaoComercial` do documento). Exigir também VENDAS_CAIXA e ESTOQUE na fotografia da sessão. Em uma transação autorizada somente leitura com fotografia consistente, consultar emissão, vínculos, catálogo, caixas abertos e disponibilidade do PDV. Sem consolidado ou acesso público. A ação **Converter em venda** aparece no detalhe vigente emitido, sem revisão e com frete zero.

A segunda leitura no mesmo endpoint inclui as escolhas explícitas. Exemplo para seis cadeiras e uma unidade física:

```json
{
  "versaoEsperada": 1,
  "comercialEsperada": 1,
  "caixaId": "00000000-0000-4000-8000-000000000001",
  "distribuicao": [
    {"produtoId":"00000000-0000-4000-8000-000000000002","localId":"00000000-0000-4000-8000-000000000003","quantidade":2},
    {"produtoId":"00000000-0000-4000-8000-000000000002","localId":"00000000-0000-4000-8000-000000000004","quantidade":4},
    {"produtoId":"00000000-0000-4000-8000-000000000005","localId":"00000000-0000-4000-8000-000000000003","quantidade":1,"unidades":["00000000-0000-4000-8000-000000000006"]}
  ]
}
```

Uma linha por produto e local, quantidade inteira positiva. A soma de cada produto deve coincidir com a emissão. Em UNIDADES exigir tantos UUIDs distintos, reconciliados e livres quanto a quantidade. Em QUANTIDADE omitir unidades ou enviar lista vazia. Recusar preços, totais, ator e demais campos estranhos com 400. Emissão inexistente no escopo retorna 404. Versão técnica desatualizada retorna 409. Aplicam-se os demais erros e controles de transporte acima.

**Resposta 200 privada sem cache.** Número, versão técnica atual, versão comercial, validade, frete e total. Em `itens`, produtoId, nome, quantidade, precoUnitario e total de origem, precoAtual ou null, divergente, controle, disponivel e locais com localId, descricao, disponivel e unidades. Em `caixas`, id e abertaEm. `situacaoCliente` vale SEM_VINCULO, VINCULADO, SEM_ACESSO ou INDISPONIVEL. Só VINCULADO projeta `cliente` com id, nome e documento mascarado. Nos dois últimos casos orientar revisão ou continuidade sem identificação. Valores monetários em strings com duas casas.

`impedimentos` inclui o estado diferente de EMITIDO (inclusive SUBSTITUIDA, EXPIRADO e CANCELADO), REVISAO, FRETE, PRODUTO, CAIXA, SALDO e/ou DISTRIBUICAO. Somente a seleção completa sem impedimentos resulta em `apta: true`. A leitura não fixa disponibilidade, preço contemporâneo ou autorização para outra operação. O impedimento CONVERSAO indica que o vínculo já bloqueia uma tentativa nova. A validação aceita exclusivamente EMITIDO.

## B02 e B06 · Confirmação pelo PDV

O AppModule e o BFF da filial aceitam `POST /:id/converter` com sessão, Origin e as mesmas capacidades da conferência. A confirmação usa o corpo da segunda leitura, mais `chaveIdempotencia` UUID e `confirmado: true`. O cliente da emissão é obtido pelo vínculo autorizado da empresa. Em SEM_ACESSO ou INDISPONIVEL, exigir ciência explícita para prosseguir sem identificação (`prosseguirSemCliente: true`). Se o vínculo ou sua disponibilidade mudar, reconferir antes de confirmar. Não reconstruir documento pela máscara. O iniciador autorizado é o vendedor da venda. Manter separados vendedor original e autor da conclusão.

Revalidar após bloqueios conforme Documento 03 §17.7, serializar origem e chave, persistir comparação do catálogo e vincular as linhas físicas à versão e ao produto de origem. A primeira reserva fixa o prazo. Criar venda EM_ANDAMENTO, reservas, tentativa, auditoria e recibo juntos. Retornar 201 com `{vendaId, estado: "EM_ANDAMENTO"}` para abrir o carrinho pelo contrato de Vendas. Repetição idêntica autorizada recupera o mesmo resultado. Conflito, impedimento superveniente ou chave divergente retorna 409 sem efeitos parciais. Em caso de saldo insuficiente na proposta elegível, a mensagem informa posição do item, quantidade solicitada e disponibilidade autorizada. A sessão é revalidada após aguardar as travas, inclusive na repetição. Pagamento, baixa, movimentos de caixa e CONVERTIDO ficam para a conclusão.

A tentativa em `conversoes_orcamento` registra a venda, a versão comercial, o conversor e a chave por autor e filial. A chave compartilha a trava dos demais comandos de Orçamentos. A versão conserva o vínculo com o orçamento e o vendedor original. A venda identifica o iniciador e mantém o autor da conclusão vazio. Cada linha de `origens_itens_venda` liga um item físico ao produto da emissão e guarda o preço do catálogo observado sob bloqueio. A comparação comercial usa essa referência fixa.

A confirmação bloqueia a chave e o orçamento. Após validar a seleção, bloqueia produtos, locais, saldos, unidades e caixa antes da nova conferência. Vendas cria o carrinho com o cliente autorizado por ID ou sem identificação. Estoque ajusta as reservas pelo prazo da primeira inclusão. Orçamentos grava a tentativa, os vínculos e o evento CONVERTER_ORCAMENTO na mesma transação. O índice parcial impede outra tentativa ativa ou concluída para a origem.

Em `backend/`, execute `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts --test-name=B02`. A prova abre no PDV uma unidade de R$ 2.499,90 e seis cadeiras de R$ 649,95 distribuídas entre salão e depósito. O preço atual da cadeira é R$ 700,00. O subtotal permanece R$ 6.399,60. A repetição recupera a mesma venda. A suíte também força falhas na última reserva, na auditoria e no commit e verifica que a mesma chave pode ser reutilizada após rollback.

## Ciclo de conversão (#171)

O detalhe e a reimpressão mostram a situação da versão consultada. A lista e o filtro usam a versão atual. Enquanto houver tentativa ATIVA, o orçamento fica EM_CONVERSAO, mesmo que a validade comercial termine. Cancelar o orçamento, iniciar revisão ou abrir outra venda retorna 409. Uma revisão em elaboração também impede a confirmação até emissão ou descarte.

A transição da venda encerra a tentativa na mesma transação do estoque, caixa e auditoria de Vendas. Expiração técnica ou cancelamento antes da conclusão deixa a tentativa ENCERRADA e a proposta EMITIDO ou EXPIRADO conforme a validade original. Repetir a chave recupera a abertura anterior. Uma nova tentativa exige outra chave e proposta elegível. A conclusão dentro do prazo da reserva fixa a tentativa CONCLUIDA e o orçamento CONVERTIDO, inclusive após cancelamento posterior ou devolução.

Quando há tentativas para a versão, o detalhe inclui `tentativas` em ordem cronológica com `criadaEm` e `estado`. A consulta da filial com VENDAS_CAIXA acrescenta `vendaId` e, após o encerramento da tentativa, `situacaoVenda` segundo o contrato de Vendas. O consolidado omite esses dois campos. O PDF não expõe tentativas nem dados do PDV. Sem ORCAMENTOS na sessão, o PDV continua com suas próprias permissões e o vínculo interno acompanha a venda.

Para reproduzir em `backend/`, execute `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts --test-name=B03`. A prova expira o primeiro carrinho, cria outro, simula a passagem da data comercial na versão persistida, conclui por R$ 6.399,60 e devolve uma cadeira por R$ 649,95. Verifica duas tentativas e uma única conversão.

## Jornada integrada (#174)

Na filial, use **Converter em venda**, escolha caixa e locais, confira a distribuição e confirme a reserva. **Recuperar venda** repete a chave e as escolhas após resposta incerta. Se sair da tela, abra a proposta novamente e verifique as tentativas antes de iniciar outra operação. A tentativa ativa inclui `podeRetomar: true` somente para conversor ou Administrador com acesso a Vendas na filial. O detalhe da venda mostra vendedor e histórico com o responsável pela conclusão. A proposta mantém o vendedor original.

**Abrir carrinho no PDV** carrega a venda por ID no PDV existente. Os comandos do PDV continuam sujeitos ao contrato de Vendas. Frete positivo permanece como estimativa da proposta, sem inclusão financeira na venda. O PDF da versão convertida permanece em Orçamentos.

Em `backend/`, execute `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts --test-name=B0` para B01–B06 e `npm run test:persistence:isolated -- --orcamentos-browser-smoke` para a jornada com Chromium, Next.js, Fastify e PostgreSQL descartável. O cenário usa uma proposta de R$ 750,00 com frete de R$ 150,00 e outra de R$ 600,00 para retirada. A segunda recebe R$ 200,00 em PIX e R$ 450,00 em dinheiro, com R$ 50,00 de troco. A devolução integral destina o produto à inspeção e registra os dois estornos.

### Validação local da jornada de Orçamentos da #143

Use o runner acima com Docker e Chromium e defina `KORUS_BROWSER_OUTPUT_DIR` para escolher a pasta de evidências. Ele grava as capturas e PDFs em uma subpasta própria. Use somente dados sintéticos. PIX, recebimento externo e estorno representam registros manuais de teste.

| Verificação | Evidência esperada |
| --- | --- |
| Emissão de ORC-000002 | Cliente mascarado, observações, produtos, frete e total de R$ 6.350,00 em `primeira-impressao.pdf` e `reimpressao.pdf`, antes e depois da publicação da marca. |
| Frete em ORC-000003 | `b06-frete.png` conserva a estimativa e o total e orienta a emissão sem frete para retirada. Sem conversão. |
| Retirada em ORC-000004 | `b06-conferencia-mobile.png`, cancelamento da primeira reserva em `b06-cancelada.png`, nova tentativa e retomada pelo conversor no histórico. |
| Venda e devolução | Conferir pagamentos, troco e comprovantes nas capturas `b06-pagamentos.png`, `b06-comprovante.png` e `b06-estorno.png`. Abrir `b06-convertido.pdf` e verificar ORÇAMENTO CONVERTIDO. Conferir a devolução integral com o vínculo preservado em `b06-historico.png`. |

A suíte HTTP B01–B06 usa PostgreSQL para verificar duas empresas, filiais diferentes, vários locais e UUIDs, módulos desativados, expiração, rollback, disputa pela reserva e conclusão concorrente. A venda com adicional passa por aprovação, invalidação e nova decisão antes da baixa. A repetição deve produzir uma conclusão e dois pagamentos líquidos no caixa. No frontend, `npm run test:interaction -- conferencia-conversao pdv-financeiro` simula perda de resposta na abertura e na conclusão e compara os comandos enviados. Um conflito de estoque exige nova conferência e preserva a seleção em falha transitória. Uma negativa de acesso remove os dados da conferência.
