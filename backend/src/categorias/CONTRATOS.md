# Contexto de filial e categorias — Issue #51

Contrato para os consumidores das Issues #52 (produtos) e #54. Autenticação pelo
cookie de sessão existente; mutações mantêm a proteção de Origin do backend.
Erros seguem `{ statusCode, code, message, requestId }`.

## Filiais

- `GET /empresas/:empresaId/filiais`: administrador consulta `{ id, nome }[]`
  somente das filiais ativas da própria empresa.
- `GET /empresas/:empresaId/filiais/:filialId/contexto`: retorna o contexto
  autorizado `{ scope, access, usuarioId, perfil, empresaId, filialId, state }`.
  Administrador pode indicar outra filial ativa com o mesmo cookie; operacional
  só pode indicar a filial vinculada. A escolha é explícita em cada requisição,
  sem alterar o vínculo do usuário ou persistir seleção global na sessão.

## Categorias

Base: `/empresas/:empresaId/filiais/:filialId/categorias`.

- `GET /`: consulta paginada para administrador e operacional.
- `GET /:id`: consulta uma categoria da empresa, inclusive para validar seleção.
- `POST /`: administrador cria com `{ nome: string }`; resposta 201.
- `PATCH /:id`: administrador altera com `{ nome: string }`; resposta 200.
- `GET /empresas/:empresaId/categorias`: consulta consolidada somente de leitura
  para administrador. Não aceita mutações.

Listagens aceitam `busca` (trecho do nome, sem distinguir maiúsculas), `pagina`
(padrão 1, máximo 100000) e `limite` (padrão 20, máximo 100). Resposta:
`{ itens: Categoria[], total, pagina, limite }`, ordenada por nome e ID.
Categoria: `{ id, empresaId, nome, createdAt, updatedAt }`; datas em ISO 8601.
O nome é obrigatório e tem espaços nas extremidades removidos. Campos extras,
inclusive IDs de vínculo no corpo, são rejeitados. Não há categorias iniciais,
exclusão ou regra adicional de unicidade de nome nesta entrega.

A empresa autoritativa vem da sessão, confrontada com a URL. Filial inativa,
outro tenant e Super Admin são rejeitados. Operacional pode consultar/selecionar,
mas nunca criar/editar. Escritas exigem contexto de filial ativa; categorias são
compartilhadas por empresa e não possuem `filialId`.

## Persistência e integração

A migração `20261021010000_categorias_por_empresa` acrescenta `categorias` e uma
política de INSERT de auditoria limitada às ações de categoria. Não altera
migrações anteriores nem permissões de tabelas existentes. Aplicar via
`npm run prisma:migrate:deploy` em `backend/`, usando a credencial migrator;
regenerar o cliente com `npm run prisma:generate`.

Produtos devem usar FK composta `(categoria_id, empresa_id)` referenciando
`categorias(id, empresa_id)`, nunca somente confiar no ID recebido. A consulta e
a mutação do produto devem compartilhar a transação autorizada. O schema desta
issue disponibiliza essa chave composta; não cria tabela de produtos.

O runtime recebe SELECT/INSERT/UPDATE apenas em categorias, com RLS obrigatório;
INSERT/UPDATE exigem administrador e contexto READ_WRITE válido. Sem contexto
autenticado não há leitura nem escrita, inclusive no contexto interno da fundação.
Auditoria é OPERACIONAL, com ator autenticado e `filialId: null`, pois a entidade
pertence à empresa. Edição bloqueia a categoria antes de obter o estado anterior.
Mutação e evento usam a mesma conexão/transação; qualquer falha reverte ambos.
Não há novo endpoint de auditoria ou comunicação automática nas Issues dependentes.
