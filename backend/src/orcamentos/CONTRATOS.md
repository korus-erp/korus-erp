# Orçamentos comerciais · A01–A03 (#160–#162)

Em **Orçamentos → Lista → Novo orçamento** ou **Abrir**, selecione produtos, ajuste quantidades, confira o frete e as observações e escolha **Salvar rascunho**. A lista mantém a página ao voltar. Há confirmação de saída com alterações e revisão em conflito. Somente salvar persiste. A01 não exige cliente nem caixa. As demais jornadas do [adendo ORC](../../../docs/requisitos/02-catalogo-de-requisitos.md#adendo-orc--orçamentos-comerciais-bloco-a) têm tickets próprios.

## Transporte e projeções

Base `/empresas/:empresaId/filiais/:filialId/orcamentos`, prefixada por `/api/empresa` no BFF. Administrador na filial ativa e Operacional vinculado, com ORCAMENTOS e CATALOGO na sessão. Revalidar também em repetição. Mesma origem, Origin em POST/PATCH, respostas privadas sem cache. Erros `{statusCode, code, message, requestId}` com 400 de validação, 401 de sessão, 403 de autorização (inclusive MODULE_DISABLED), 404 fora do escopo e 409 de concorrência ou chave divergente.

| Método e sufixo | Entrada | Saída |
| --- | --- | --- |
| GET | pagina, limite | 200 página de resumos, criação e ID decrescentes |
| GET /:id | UUID | 200 detalhe com situação atual do catálogo e saldo livre opcional por linha |
| POST /produtos | { busca?, pagina?, limite? } | 200 página de { produtoId, nome, precoUnitario, referencia, saldoLivre? } do catálogo vigente por nome |
| POST | comando | 201 detalhe |
| PATCH /:id | comando completo com versaoEsperada | 200 detalhe |

Página `{ itens, total, pagina, limite }` a partir de 1, tamanho 20 por padrão, até 100. Resumo `{ id, numero, vendedor, criadoEm, estado: "RASCUNHO", versao, total }` com nome do vendedor original e instante ISO. Detalhe acrescenta `{ subtotal, frete, observacoes, itens: [{ produtoId, nome, precoUnitario, quantidade, total }] }`. Valores em reais, strings com duas casas.

Comando `{ chaveIdempotencia, itens: [{ produtoId, quantidade, referencia? }], frete?, observacoes?, versaoEsperada? }`. Chave UUID por autor e filial, reutilizada para repetir o mesmo comando. Versão técnica inteira exigida só no PATCH. A referência do seletor detecta mudança entre a seleção e a inclusão persistida, exigindo revisar em caso de divergência. O servidor lê o catálogo para novas linhas e preserva nome, preço e instante das mantidas. Sem preço, custo, local, unidade física ou ajuste na entrada. Repetições somam quantidades até 2.147.483.647 por produto, de 1 a 200 produtos distintos. Frete padrão zero, decimal não negativo até 999999999.99, HALF_UP ao centavo. Observações opcionais em NFC com quebras LF e até 2.000 caracteres.

O primeiro salvamento atribui ORC-000001 em diante por empresa. A identidade, filial e vendedor permanecem fixos. Cada salvamento acrescenta uma edição técnica com autor, itens e totais exatos e auditoria atômica, sem criar versão comercial. O recibo da operação é a própria edição. Não há efeitos em PDV, estoque, reservas, entrega ou caixa.

## Cliente opcional

O comando de criação e edição aceita também `clienteId`. Um UUID vincula ou substitui o cliente da empresa, inclusive de outra filial. O servidor exige CLIENTES na sessão e rejeita IDs externos com 404. Omitir o campo conserva o vínculo anterior ou cria sem cliente. Enviar `null` remove explicitamente. A versão esperada e a chave de idempotência também protegem essa escolha.

Lista e detalhe incluem `clienteVinculado` e `cliente`. Com acesso e vínculo, a projeção atual contém somente `{ id, nome, documento }`, com nome opcional e documento mascarado. Sem acesso, o servidor mantém o ID na edição e devolve somente `clienteVinculado` e `cliente: null` para a identificação. O rascunho vinculado pode ser salvo, mas exige recuperar o acesso ou remover o vínculo antes de emitir.

**Identificar cliente** e **Trocar cliente** usam [POST de seleção de Clientes](../clientes/CONTRATOS.md) com CPF ou CNPJ no corpo. Se a busca não encontrar o documento, **Cadastrar cliente** abre o formulário empresarial. Salvar o cadastro seleciona o cliente. Apenas **Salvar rascunho** persiste a escolha na proposta.

## Disponibilidade informativa

A busca inclui todo produto vigente da filial, inclusive com saldo zero. O detalhe do rascunho informa `catalogoVigente` por linha e preserva a captura de produtos excluídos logicamente. A busca e o detalhe incluem `saldoLivre` somente para produtos vigentes quando a fotografia da sessão autoriza ESTOQUE. O Estoque calcula o saldo próprio livre nos locais ativos da filial e desconta reservas ativas. Trânsito e terceiros ficam fora da contagem. Em produtos individualizados, a consulta usa unidades conferidas e observa a reconciliação. `0` indica ausência de saldo livre. `null` indica que a composição não permite afirmar um saldo confiável.

O editor compara a quantidade digitada com o último saldo consultado. Uma busca atualiza as linhas cujos produtos aparecem na página de resultados. Reabrir o rascunho atualiza todas as linhas. O saldo é uma projeção exclusiva da busca e do detalhe autorizados. A consulta é independente de VENDAS_CAIXA.

## Demonstração sintética

O cenário cria duas propostas com os mesmos valores e observações. Na primeira, o vendedor cota seis cadeiras com quatro livres. Na segunda, também cadastra um cliente durante a edição. O colega confere o saldo parcial e o documento mascarado.

Em `backend/`, com Docker e Chromium disponíveis, execute `npm run test:persistence:isolated -- --orcamentos-browser-smoke`. O runner usa PostgreSQL descartável, Fastify e uma cópia temporária do frontend. O Super Admin habilita Orçamentos e um vendedor salva 1 × R$ 2.499,90 e 6 × R$ 649,95 com R$ 150,00 de frete. Outro vendedor da filial abre a proposta de R$ 6.549,60 em desktop e celular. O runner verifica que o saldo permanece em quatro, repete a consulta em uma sessão sem Estoque e informa o diretório das capturas. Para as provas HTTP de saldo, concorrência, isolamento e rollback, execute `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts`.
