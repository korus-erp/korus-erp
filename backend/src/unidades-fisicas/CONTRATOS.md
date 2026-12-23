# Unidades físicas e identificadores IMEI — Issue #53

O [contrato do PDV](../vendas/CONTRATOS.md#consultas-do-pdv) detalha a projeção operacional de `GET /unidades-fisicas?paraVenda=true` e de `POST /unidades-fisicas/busca`, ambos na filial autorizada. A busca por IMEI exato recebe `imei` no corpo JSON, aplica disponibilidade para venda e retorna HTTP 200 com `Cache-Control: no-store`. A unidade usa UUID e tem `imeis: string[]` ordenados (`[]` quando não possui IMEI).

## Decisão de validação e rastreabilidade

Em 23/10/2026, a equipe aprovou formalmente a complementação da DC-01 para a
Issue #53: IMEI como string de
exatamente 15 dígitos ASCII (`0–9`), preservação de zeros iniciais, remoção
somente de espaços externos por `trim()` e validação do dígito verificador por
Luhn. Não se removem separadores internos, não se completam zeros nem se
calculam/corrigem dígitos fornecidos. IMEISV não é aceito como IMEI.

A API normaliza; o banco aceita apenas a representação canônica e reforça
formato/Luhn em CHECK. Luhn não comprova autenticidade, propriedade ou situação
do aparelho. A unidade admite nenhum, um ou vários IMEIs distintos, sem limite
de dois. Omissão de `imeis` e `[]` representam ausência; `null` é rejeitado.
Repetições na mesma entrada após normalização retornam 400.

Esta decisão está registrada no adendo controlado do Documento 02 — Catálogo
de Requisitos, que resolve a P-08 no alcance da Issue #53, e na seção DC-01 do
Documento 03 — Arquitetura Técnica v1.4. O contrato concretiza RF-094, RF-103,
RN-112, RN-113, RN-125, RNF-061, RNF-062 e RNF-077 sem substituir a redação
desses requisitos e sem antecipar estados, saldos, movimentações ou
transferências.

## API

Base: `/empresas/:empresaId/filiais/:filialId/unidades-fisicas`.
Usa sessão opaca, guards de perfil/empresa/filial e Origin nas mutações.

- `POST /`: `{ produtoId: UUID, imeis?: string[] }`; retorna 201 com
  `{ id, empresaId, filialId, produtoId, imeis, createdAt }`.
- `GET /:id`: consulta autorizada, com o mesmo contrato; 404 para unidade não
  visível, sem distinguir outra empresa/filial de identificador inexistente.
- `GET /`: aceita `produtoId`, `pagina` (padrão 1, máximo 100000) e `limite`
  (padrão 20, máximo 100); retorna `{ itens, total, pagina, limite }`.
  Unidades ordenadas por UUID e IMEIs em ordem lexical. Datas em ISO 8601.

Campos desconhecidos são rejeitados. Não se recebem empresa/filial no corpo;
os vínculos autoritativos vêm do contexto autenticado validado. Administrador
escreve na filial ativa selecionada; operacional fica na filial vinculada.
Super Admin não acessa os dados operacionais. Consulta e contagem permanecem
no escopo autorizado. Não há busca global por IMEI, edição, exclusão ou
reassociação de unidades/identificadores nesta entrega.

## Persistência e segurança

Unidade possui UUID global estável e FK composta para produto da mesma empresa
e filial. Identificadores ficam em tabela separada com FK composta para a
unidade, e o próprio IMEI é a PK global. Não há reutilização de identificador
por outra unidade. As duas tabelas têm RLS habilitada e forçada, sem acesso
ordinário sem contexto válido e com runtime limitado a SELECT/INSERT.

O executor revalida contexto e configura RLS na mesma transação/conexão.
Cadastro bloqueia o produto antes de verificar sua disponibilidade, conforme
a ordem de bloqueio da exclusão lógica. Não cria unidade para produto excluído.
Unidades existentes continuam consultáveis no escopo autorizado para preservar
histórico mesmo se o produto for excluído logicamente.

`createMany(skipDuplicates: true)` depende da PK global, inclusive sob
concorrência. Quantidade inserida diferente da solicitada gera `CONFLICT` e
rollback de toda a operação. O erro HTTP 409 usa a mensagem pública fixa do
filtro existente, igual para colisões locais e entre tenants, sem IMEI,
unidade, empresa proprietária ou detalhe SQL. Nenhuma consulta privilegiada de
existência é necessária. Outras falhas SQL não são convertidas genericamente
em duplicidade.

Auditoria e cadastro são atômicos, inclusive quando a auditoria falha no commit.
O evento `CRIAR_UNIDADE_FISICA` identifica ator, unidade, empresa e filial; em
`depois` inclui somente produto e quantidade de IMEIs. O horário é gerado no
banco. IMEIs completos não são copiados para auditoria ou mensagens de erro.

## Composição com a Issue #55

Adendo #62 (23/10/2026): produto deve declarar `controleEstoque: UNIDADES` para cadastrar unidades. Identidade não representa entrada nem participação automática no estoque atual. Produtos `QUANTIDADE` rejeitam o cadastro; o modo é explícito na criação e imutável nesta entrega. A #55 deve compor localização/quantidades e a reconciliação RC-01 antes de liberar movimentações de produtos individualizados.

`UnidadesFisicasTransaction` é a porta do participante transacional.
`UnidadesFisicasService.registrarNaTransacao(tx, context, input)` valida a
entrada, valida/bloqueia o produto, registra unidade/identificadores e acrescenta
a auditoria. O método não abre nem confirma transação; deve ser chamado com o
participante e o contexto da mesma transação autorizada. Não capturar falhas
para confirmar alterações parciais.

Na infraestrutura, `PrismaUnidadesFisicasTransaction` recebe o
`Prisma.TransactionClient` já existente, empresa/filial desse contexto e a
fábrica de auditoria, conforme o padrão do monólito. O serviço é exportado pelo
módulo; domínio/aplicação não importam esse adaptador Prisma. O método `criar`
da API usa esse mesmo participante e caminho de registro.

Esta issue não implementa saldos, movimentos, estados de unidade ou
transferências. O bloqueio da exclusão de produto com unidade pendente e a
integração atômica com estoque pertencem à #55; não se presume qual unidade
está pendente. Transferências futuras deverão preservar o UUID e a
rastreabilidade, com migração coordenada das permissões e políticas necessárias.

## Verificações

Testes unitários validam normalização/formato/Luhn. A suíte
`test/unidades-fisicas.persistence.e2e-spec.ts`, incluída no script existente
`npm run test:persistence:isolated`, verifica API, PostgreSQL real, múltiplos
IMEIs, ausência opcional, concorrência, erro neutro, RLS, FK compostas,
privilégios runtime e rollback transacional com auditoria.

Para aplicar em desenvolvimento após revisão: em `backend/`, executar
`npm run prisma:generate`, `npm run prisma:migrate:deploy` e
`npm run prisma:migrate:status`, usando as credenciais separadas já configuradas.
Não executar reset. A execução desta tarefa aplica migrations apenas no banco
descartável de testes, sem atualizar o banco de desenvolvimento.

## Integração #55

Consultas de unidades acrescentam conferida, classificacaoAtual e localAtualId. Cadastro de identidade continua sem criar saldo/local. Somente a composição autorizada altera posição; identidades e IMEIs permanecem preservados. A reconciliação explícita distingue ausência de localização desconhecida. Consulte [Integração e reconciliação](../estoque/RECONCILIACAO.md).


## Disponibilidade na venda (#85)

Na listagem administrativa, `reservada: true` indica uma unidade comprometida.
A projeção `paraVenda=true` exclui esses UUIDs. IMEIs distintos de uma mesma
unidade consultam o mesmo UUID. A reserva preserva a classificação e o local
da unidade. Ver [consultas do PDV](../vendas/CONTRATOS.md#consultas-do-pdv).
