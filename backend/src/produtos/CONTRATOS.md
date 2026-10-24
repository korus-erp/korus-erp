# Catálogo de produtos por filial — Issue #52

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
