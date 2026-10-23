# Catálogo de produtos por filial — Issue #52

Autenticação usa a sessão existente; mutações mantêm a proteção de Origin.
Rotas-base: `/empresas/:empresaId/filiais/:filialId/produtos`. Erros seguem
`{ statusCode, code, message, requestId }`.

## Operações

- `GET /`: lista paginada, somente produtos não excluídos.
- `GET /:id`: consulta um produto não excluído.
- `POST /`: cria produto na filial autorizada; nome, `categoriaId` e
  `precoVenda` são obrigatórios.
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
