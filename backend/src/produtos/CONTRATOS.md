# Catálogo de produtos por filial — Issue #52

O [contrato do PDV](../vendas/CONTRATOS.md#consultas-do-pdv) detalha a projeção de `GET /produtos?paraVenda=true` da #84 com nome e código de barras exato. A consulta padrão preserva os filtros e campos abaixo.

## CSV — Issue #59, decisões da solicitação em 25/10/2026

- `GET /exportar`: todos os produtos não excluídos da filial autorizada, com ID
  interno e nome de categoria, independente dos filtros da listagem.
- `POST /importacao/previa`: `{ csv, modo, mapa? }`; modo `DEFINIDO` ou `LIVRE`.
  No livre, mapa associa campo do cadastro ao cabeçalho do arquivo. Sem mapa,
  retorna `MAPEAR` com cabeçalhos, sem gravação.
- `POST /importacao/confirmar`: mesmo conteúdo com `revisao` obtida na prévia.
  Recalcula o estado sob bloqueio. Alteração concorrente exige nova prévia.
- Processamento retorna HTTP 201 com `estado`: `MAPEAR`, `PREVIA`, `REJEITADA`,
  `IMPORTADA` ou `JA_IMPORTADA`. Rejeição contém `erros: [{ linha, motivo }]`;
  linha 0 é o arquivo, linha 1 é o cabeçalho. Prévia informa ações, valores
  preenchidos e categorias novas. Erros técnicos e de acesso usam o envelope
  HTTP já existente, com motivos públicos fixos.

CSV em UTF-8 (BOM opcional), vírgula ou ponto e vírgula, até 1.000.000 bytes e
500 registros. Suporta aspas escapadas e campos multilinha. Rejeita arquivo
vazio, aspas malformadas, cabeçalhos vazios/repetidos, mais de 100 colunas e
quantidades de colunas divergentes. No definido, cabeçalhos são os campos abaixo;
no livre, colunas não associadas são ignoradas e cada coluna só pode ser usada
uma vez.

Campos: `id`, `nome`, `categoria`, `precoVenda`, `precoCusto`, `controleEstoque`,
`marca`, `modelo`, `cor`, `armazenamento`, `condicao`, `bateria`, `garantia`,
`codigoBarras`. Preços aceitam ponto/vírgula decimal sem milhar e seguem os
limites do cadastro. Novos produtos exigem nome, categoria, venda e controle
(`QUANTIDADE`/`UNIDADES`); controle permanece imutável ao atualizar. Condição é
`NOVO`/`SEMINOVO`. Não importa unidades físicas/IMEIs nem movimenta estoque.

ID vazio cria; preenchido atualiza somente produto não excluído da filial.
IDs inválidos, repetidos ou indisponíveis rejeitam o conjunto com motivo neutro.
Nome/código de barras não identificam atualização; linhas sem ID são cadastros
independentes. Células vazias e colunas ausentes preservam valores existentes.
Categoria usa nome completo, sem distinção de caixa, com trim; ambiguidade
rejeita. Categoria ausente é criada por administrador. Operacional só usa
categorias existentes, preservando as permissões vigentes.

Produtos, categorias novas, auditoria e recibo são gravados na mesma transação
autenticada/RLS. Erro rejeita o arquivo inteiro; falha técnica causa rollback.
Categorias/importações compartilham advisory lock transacional por empresa e
produtos são bloqueados em ordem de ID. Recibo guarda apenas SHA-256 do CSV e
mapeamento canônico, por empresa/filial. Repetir o mesmo arquivo/mapeamento após
sucesso retorna `JA_IMPORTADA`, inclusive sob concorrência ou recuperação de
timeout. Arquivo corrigido tem outra identidade e exige nova prévia. O conteúdo
e nome do arquivo não são persistidos no recibo, auditoria ou logs.

Exportação prefixa apóstrofo nos textos iniciados por `=`, `+`, `-`, `@`,
inclusive após espaços, e escapa apóstrofo inicial para reimportação reversível.
Prévia e importação nunca executam HTML/fórmulas. Relatório de rejeição é exibido
na tela. Exportação usa uma consulta do conjunto de produtos para não omitir ou
repetir IDs por deslocamento de páginas durante edições concorrentes.

Uso: selecione a filial; exporte o catálogo para editar produtos existentes ou
baixe o modelo para criar. Abra **Cadastrar em lote**, escolha a aba, envie o
CSV, associe colunas no modelo livre, gere a prévia e confirme. Divida catálogos
com mais de 500 produtos em arquivos de até 500 registros antes de importar.

Autenticação usa a sessão existente; mutações mantêm a proteção de Origin.
Rotas-base: `/empresas/:empresaId/filiais/:filialId/produtos`. Erros seguem
`{ statusCode, code, message, requestId }`.

## Operações

- `GET /`: lista paginada, somente produtos não excluídos.
- `GET /:id`: consulta um produto não excluído.
- `POST /`: cria produto na filial autorizada; nome, `categoriaId` e
  `precoVenda` e `controleEstoque` são obrigatórios.
- `PATCH /:id`: altera somente os campos enviados; `{}` é rejeitado. Campos
  opcionais podem ser enviados como `null` para limpar o valor.
- `DELETE /:id`: marca exclusão lógica e retorna `{ id, excluidoEm }`.
  Produtos excluídos deixam de aparecer nas consultas comuns; referências e
  eventos de auditoria permanecem.

Campos: `nome`, `categoriaId`, `precoVenda`, `precoCusto`, `marca`, `modelo`,
`cor`, `armazenamento`, `condicao` (`NOVO` ou `SEMINOVO`), `bateria`, `garantia` e
`codigoBarras`. Bateria e garantia são textos opcionais de até 100 caracteres.
Demais textos opcionais precisam ser não vazios quando informados. Código de
barras é informado pelo cliente; não é gerado pelo sistema.

Adendo #62, confirmado por Pedro em 23/10/2026: `controleEstoque` é a escolha explícita `QUANTIDADE` ou `UNIDADES` no cadastro e integra a resposta e auditoria. O modo é imutável nesta entrega; PATCH que o informe é rejeitado. A migration classifica produtos existentes como `UNIDADES` se houver unidades cadastradas e como `QUANTIDADE` nos demais casos, com auditoria técnica. Produtos `UNIDADES` aguardam a composição/reconciliação da #55 antes de aceitar movimentações; produtos `QUANTIDADE` não aceitam cadastro de unidades. Essa classificação não confirma correspondência entre unidades, saldos e locais.

Preços são enviados e retornados como strings decimais, sem ponto flutuante:
até duas casas decimais e máximo de `999999999.99`. O banco usa `NUMERIC(11,2)`.
Custo aceita `null` ou omissão. Nenhum cálculo de lucro, margem ou comissão é
realizado.

Listagens aceitam `busca`, `categoriaId`, `condicao`, `pagina` (padrão 1,
máximo 100000) e `limite` (padrão 20, máximo 100). Busca literal, sem
diferenciar maiúsculas, considera nome, marca, modelo, cor, armazenamento e
código de barras. Resposta: `{ itens, total, pagina, limite }`, ordenada por
nome e ID. O contrato inclui os campos acima e timestamps ISO 8601.

## Autorização e persistência

Administrador pode operar em filial ativa indicada na URL; operacional fica
restrito à filial vinculada. Ambos podem cadastrar/editar/excluir logicamente
produtos e consultar o próprio catálogo. Super Admin não acessa dados
operacionais. Empresa e filial vêm do contexto autenticado; a categoria precisa
pertencer à empresa da sessão. FK compostas impedem vínculos cruzados. RLS e
autorização são revalidadas na mesma transação/conexão.

Mutação e auditoria são atômicas. Exclusão lógica bloqueia a linha do produto
antes de atualizá-la. As verificações de saldo de estoque e unidades físicas
pendentes serão compostas pela Issue #55; esta entrega não afirma essas
restrições integradas.

## Proteção de exclusão — #55

Exclusão lógica exige saldos disponível/reservado/em trânsito zerados e nenhuma unidade presente ou ainda pendente de conferência. A operação disputa o mesmo lock de produto de entradas/cadastros; conflito retorna 409. Ausência confirmada preserva UUIDs, IMEIs e histórico. Consulte [Integração e reconciliação](../estoque/RECONCILIACAO.md).
