# APIs administrativas de empresas — Issue #34

Referências: Issue #34, decisão #29 e Documento 02 §§4.1–4.2. Todas as rotas
exigem sessão opaca válida com perfil `SUPER_ADMIN`. Mutações usam a proteção
de origem/CSRF existente. O ator vem da sessão, nunca do corpo da requisição.

## Bloqueio de contas — correções do PR #48

`POST /super-admin/usuarios/:id/bloquear` e `POST /super-admin/usuarios/:id/desbloquear`
exigem justificativa não vazia e sessão Super Admin. O autobloqueio é recusado
com 409 (`CONFLICT`), preservando conta, sessão e auditoria; diferenças de caixa
na representação do UUID não contornam essa regra.

A migration `20261011010000_order_admin_account_locks` acrescenta o contexto
administrativo de contas que trava ator e alvo em ordem de UUID antes de
revalidar o ator. Bloqueios cruzados são serializados: a operação que aguarda
é recusada por autorização se seu ator tiver sido bloqueado, sem erro interno
de deadlock. Mutação, revogação e auditoria continuam na mesma transação.

## Dashboard Super Admin

`GET /super-admin/dashboard` retorna contagens administrativas reais de Empresas
cadastradas, ativas e bloqueadas, usuários com `habilitada = true` e Filiais
ativas. Filiais aparecem somente como agregado; não são retornados cadastros
individuais nem dados operacionais.
`convitesPendentes` conta `SOLICITADO`, `PROCESSANDO` e `ENVIADO` ainda válido,
conforme decisão informada para a integração do PR #46. Contas em
`PENDENTE_ATIVACAO` sem convite não entram na contagem.

| Método e rota                     | Contrato                                           |
| --------------------------------- | -------------------------------------------------- |
| `POST /super-admin/empresas`      | Cadastro de empresa e primeira filial; retorna 201 |
| `GET /super-admin/empresas`       | Busca paginada; retorna 200                        |
| `GET /super-admin/empresas/:id`   | Cadastro administrativo; retorna 200 ou 404        |
| `PATCH /super-admin/empresas/:id` | Edição parcial autorizada; retorna 200             |

## Cadastro

```json
{
  "razaoSocial": "Empresa Exemplo Ltda",
  "nomeFantasia": "Loja Exemplo",
  "cnpj": "11222333000181",
  "primeiraFilial": {
    "nome": "Matriz",
    "cnpj": "11222333000181",
    "endereco": "Rua Exemplo, 100",
    "contato": "contato@example.test"
  },
  "administrador": {
    "nome": "Administrador Exemplo",
    "email": "admin@example.test"
  }
}
```

Os campos do exemplo são obrigatórios. O cadastro também aceita `segmento` opcional.
Strings são aparadas e CNPJ é normalizado
e validado pelo componente de domínio existente, incluindo dígitos verificadores
e formato alfanumérico. A primeira filial deve compartilhar o CNPJ da empresa
ou possuir CNPJ próprio com a mesma raiz. Empresa nasce `ATIVA`, filial nasce
ativa; cliente não escolhe IDs, estado, vínculos, horários nem ator. Campos
desconhecidos, inclusive dentro de `primeiraFilial`, são rejeitados com 400.
A Issue #35 acrescenta o campo obrigatório `administrador: { nome, email }` ao
onboarding. O cadastro cria o administrador pendente na mesma transação e
retorna também `administrador: { id, empresaId, estado }`. Consumidores do
contrato anterior devem enviar esse campo. Cadastro não envia convite automaticamente.
Veja [convites e ativação](../administradores/CONVITES.md).

## Respostas e consulta

Consulta e edição retornam exclusivamente `id`, `razaoSocial`,
`nomeFantasia`, `cnpj`, `segmento`, `status`, `createdAt` e `updatedAt`. Datas do contrato
HTTP usam ISO 8601; a apresentação em português deve formatá-las como
`DD/MM/AAAA`. Nenhuma resposta contém registro individual, identificador ou
cadastro de filial, credenciais ou dados operacionais. O cadastro retorna também
a projeção do primeiro administrador descrita acima; consulta e edição não retornam usuários.

A listagem aceita apenas `busca` (substring literal, sem distinção entre
maiúsculas/minúsculas, em razão social ou nome fantasia), `cnpj` (CNPJ completo
validado, comparação exata), `status` (`ATIVA` ou `BLOQUEADA`), `pagina`
(inteiro de 1 a 100000, padrão 1) e `limite` (inteiro de 1 a 100, padrão 20).
Retorna `{ itens, total, pagina, limite }`; `total` usa os mesmos filtros e
snapshot dos itens. Ordenação estável: criação decrescente, seguida por ID
decrescente. Página além do resultado retorna `itens: []` com o total filtrado.
Não existe seleção de empresa/filial operacional por parâmetro de consulta.

## Edição e integridade

PATCH aceita um ou mais de `razaoSocial`, `nomeFantasia`, `cnpj` e `segmento`.
Campos omitidos são preservados. Segmento é informativo, tem até 80 caracteres
e pode ser limpo com `null` ou texto vazio. Objeto vazio, nulos nos demais
campos e campos fora da matriz recebem 400.
Estado é somente leitura nestas APIs; bloqueio/desbloqueio pertence à Issue #36.
Empresas bloqueadas continuam consultáveis e editáveis pelo Super Admin.

Trocar o CNPJ da empresa atualiza atomicamente a filial que compartilha exatamente
o CNPJ anterior. Filiais com CNPJ próprio mantêm seus registros; havendo qualquer
uma delas, a raiz empresarial não pode mudar. Colisões de CNPJ da empresa ou de
filial recebem 409. Alteração e auditoria são confirmadas na mesma transação,
com antes/depois administrativo e sem reproduzir cadastro individual da filial.

As funções SQL administrativas possuem projeções/comandos fixos e `search_path`
restrito, seguindo o padrão existente de autenticação. A autorização é revalidada
no banco; a linha do usuário recebe lock compartilhado durante a transação. O contexto
`ADMINISTRATIVE` não passa nas políticas operacionais de tenant. Não são concedidas
novas permissões de leitura de filiais nem acesso irrestrito ao Prisma.
Veja [CREATE FUNCTION, PostgreSQL 18](https://www.postgresql.org/docs/18/sql-createfunction.html)
para as regras de segurança das funções `SECURITY DEFINER`.

## Configuração modular — Issue #138, checkpoint 2

`GET /super-admin/empresas/:id/modulos` e `PATCH /super-admin/empresas/:id/modulos`
retornam 200 com `{ empresaId, versao, modulos }`. A versão é uma string
decimal positiva. Cada módulo contém `codigo`, `rotulo`, `disponivel`,
`habilitado`, `dependencias`, `impedimentosAtivacao` e `impedimentosDesativacao`.
Um impedimento contém `tipo` e, quando se refere a outro módulo, seu `codigo`.
Os tipos são `INDISPONIVEL`, `DEPENDENCIA_DESABILITADA` e
`DEPENDENTE_HABILITADO`. A Fundação é obrigatória e fica fora da lista editável.

```json
{
  "versaoEsperada": "1",
  "alteracoes": [
    { "codigo": "ESTOQUE", "habilitado": false },
    { "codigo": "VENDAS_CAIXA", "habilitado": false }
  ]
}
```

O PATCH aplica apenas as alterações declaradas e valida a configuração completa.
A operação é válida mesmo com a empresa bloqueada. Uma versão defasada ou um
estado incompatível retorna 409. Após conflito, consultar a versão atual e
revisar a alteração. Valores iguais com versão atual retornam a configuração
vigente, sem incrementar a versão ou gravar evento. O payload atual usa versão
e alterações. Para compatibilidade, o backend ainda aceita `justificativa`
opcional em clientes anteriores. Quando fornecida, a justificativa aparada usa
1 a 500 caracteres e passa pela minimização de auditoria.

Preservar o envelope `{ statusCode, code, message, requestId }`. DTO inválido
retorna 400, sessão inválida 401, perfil ou origem indevidos 403, empresa ausente
404 e configuração persistida inconsistente 500. As respostas das duas rotas
usam `Cache-Control: no-store`. O evento `ALTERAR_MODULOS_EMPRESA` registra
versões e booleanos alterados, ator global e empresa no mesmo commit da mutação.

A migration `20261221010000_fundacao_modular` inicializa a configuração no
INSERT de empresa, na transação que cria a primeira filial e a auditoria.
O backfill preenche apenas empresas sem configuração, preservando a
disponibilidade anterior de OS para empresas existentes. Novas empresas
recebem OS desligada. Sessões e enforcement operacional entram em checkpoint
posterior. A prova incremental usa exclusivamente o banco sombra descartável.
Após a integração com a developer, a prova aplica White-label antes da fundação
modular e verifica a preservação de rascunho, publicação e mídia preexistentes.
As migrations mantêm os nomes e o conteúdo SQL versionado.

```text
npm run test:persistence:isolated -- --modulos-migration-proof
```

## Migração de instalações existentes

A migration `20261008010000_enforce_onboarding_cnpj_integrity` acrescenta
validação de colisão cruzada de CNPJ nas inserções de Empresa e Filial, incluindo
o cadastro interno da fundação. Os dois caminhos usam o mesmo lock transacional
por raiz de CNPJ. O compartilhamento exato entre Empresa e sua própria Filial
continua permitido; falhas revertem também a auditoria da operação. A validação
não concede acesso aos registros de outros tenants. Instalações com colisões
preexistentes devem corrigir os dados reais antes de aplicar essa migration.

A migration `20261007010000_empresas_cadastro_administrativo` exige razão social,
nome fantasia e CNPJ reais e não vazios. Também verifica dígitos do CNPJ,
raiz compatível com as filiais e ausência de colisão com filial de outra empresa.
Não contém backfill fictício, defaults
cadastrais ou exclusão de empresas. Em banco limpo, aplica diretamente.

Se houver empresas, o responsável deve preparar as colunas **antes** do deploy,
usando credencial de migração e o banco correto, em transação:

```sql
ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS razao_social TEXT,
  ADD COLUMN IF NOT EXISTS nome_fantasia TEXT,
  ADD COLUMN IF NOT EXISTS cnpj CHAR(14);
```

Preencher cada cadastro com dados reais conferidos, CNPJ normalizado/válido e
compatível com as filiais. Não deduzir razão social ou CNPJ a partir do nome de
uma filial. Antes de prosseguir, confirmar que esta consulta não retorna linhas:

```sql
SELECT id FROM public.empresas
WHERE razao_social IS NULL OR btrim(razao_social) = ''
   OR nome_fantasia IS NULL OR btrim(nome_fantasia) = '' OR cnpj IS NULL;
```

Depois executar `npm run prisma:migrate:deploy` e `npm run prisma:migrate:status`
em `backend/`. Se a migration já foi tentada sem preenchimento, sua transação
foi revertida; após preparar os dados, usar o Prisma instalado para
`migrate resolve --rolled-back 20261007010000_empresas_cadastro_administrativo`
antes de repetir o deploy. Não marcar a migration como aplicada sem executá-la.
Não usar reset, apagar volumes existentes ou modificar migrations anteriores.

## Verificações

`npm test`, `npm run test:e2e`, `npm run typecheck`, `npm run lint`,
`npm run build`, `npm run prisma:validate` e
`npm run test:persistence:isolated` são os scripts existentes relevantes.
A última rotina cria e remove somente seu PostgreSQL temporário e testa migrações,
sessões/cookies, autorização, respostas administrativas, concorrência, rollback
de filial/auditoria, CNPJ conjunto, contexto RLS e pré-condição de cadastros antigos.
