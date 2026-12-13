# Locais físicos de estoque — Issue #62

O [contrato do PDV](../vendas/CONTRATOS.md#consultas-do-pdv) detalha a projeção de `GET /locais/saldos?paraVenda=true` da #84 por local ativo. A consulta padrão preserva os filtros e campos abaixo.

Fonte funcional: Documento 02 revisão 1.2, LF-01/RC-01; arquitetura: Documento 03 revisão 1.5, DC-10. Esta entrega implementa a parte da #62 e preserva a composição de unidades/reconciliação para a #55 e os formulários gerais para a #57.

## API e contexto

Base: `/empresas/:empresaId/filiais/:filialId/locais`. Sessão opaca, guards de perfil/empresa/filial, revalidação na transação e proteção de Origin em mutações. Super Admin não acessa o módulo. Operacional consulta/movimenta apenas na filial vinculada; administrador gerencia na filial ativa selecionada. Empresa e filial não são recebidas no corpo.

- `GET /`: filtros `busca` literal por código/descrição, `ativo=true|false`, `pagina` (1–100000, padrão 1) e `limite` (1–100, padrão 20). Retorna `{ itens, total, pagina, limite }`, com `{ id, codigo, descricao, ativo, protegido }`, ordenados por código/ID.
- `POST /`: `{ codigo, descricao }`. Código normalizado em maiúsculas, único e imutável; descrição segue LF-01. Retorna 201 com o local. Conflito de código retorna 409, inclusive para local inativo. `NAO_ALOCADO` é reservado.
- `PATCH /:id`: `{ descricao?, ativo? }` não vazio. Somente administrador. Código, identidade, empresa, filial e proteção não são editáveis. Inativação exige saldo zero; local protegido não é editável.
- `GET /saldos`: filtros `produtoId`, `localId`, `pagina`, `limite`; itens `{ produtoId, localId, produto, local, quantidade, disponivel, reservado }`. `quantidade` continua física. `reservado` soma as reservas ativas e `disponivel` é o restante. A movimentação e sua correção exigem livre suficiente na origem e UUIDs livres. A inativação considera o físico inteiro, inclusive o reservado. Nomes são atuais; quantidade zero registrada pode aparecer.
- `GET /movimentos`: mesmos filtros; histórico imutável com produto, locais de origem/destino, quantidades/snapshots, responsável, horário e referência/justificativa de correção. Descrições dos locais são resolvidas na consulta, inclusive para inativos. Não retorna hash de conteúdo nem chave idempotente.
- `POST /movimentos`: `{ produtoId, origemLocalId, destinoLocalId, quantidade, chaveIdempotencia, observacao?, movimentoOriginalId?, justificativa? }`. Quantidade inteira positiva até 2147483647; origem e destino ativos, distintos e da mesma filial. Observação opcional até 1000 caracteres. Correção exige referência a movimento do mesmo produto/filial e justificativa de 1–500 pontos de código após trim. Retorna 201 com `{ movimento, repetido }`.

Movimento normal não exige justificativa. Correção é nova movimentação; não edita nem apaga a anterior. Saldo na origem é verificado independentemente do total da filial. Movimento entre locais não altera total, classificação ou custo.

## Persistência, implantação e autoria

Migration `20261024020000_locais_estoque`: locais, saldos por local e histórico entre locais; FKs compostas, RLS forçada e grants mínimos. Registro técnico de chaves garante unicidade por empresa entre movimentos gerais e movimentos entre locais, também entre filiais, sem consulta privilegiada pelo runtime.

Filiais existentes recebem “Não alocado”; saldos próprios na loja são alocados nele, sem nova entrada e sem modificar movimentos antigos. Backfill registra ator `SISTEMA` real (`korus.migration.62`). Nova filial recebe automaticamente o local protegido e seu evento técnico na mesma transação, por trigger de privilégio limitado à própria filial inserida. Não há API genérica privilegiada. Funções SECURITY DEFINER usam search_path fixo e não têm EXECUTE público/runtime.

Escrita de cadastro/estado e auditoria são atômicas. Movimentação usa chave idempotente → produto → locks transacionais dos locais ordenados por UUID → saldos → movimento/auditoria. Inativação disputa o mesmo lock de local. O registro da chave e todos os efeitos são revertidos em falha, inclusive auditoria no commit.

Mesma chave, conteúdo normalizado e ator reutilizam os snapshots originais, sem saldo ou evento adicional; conteúdo ou ator incompatível gera 409. As interfaces conservam a chave em tentativa de resultado incerto enquanto o conteúdo for o mesmo. UI não substitui as garantias do backend.

## Modo de controle e fronteira com #55

Decisão complementar confirmada por Pedro em 23/10/2026:

- Produto tem `controleEstoque: QUANTIDADE | UNIDADES`, obrigatório e explícito no cadastro HTTP, imutável nesta entrega.
- Migração classifica como `UNIDADES` os produtos que já têm unidade cadastrada e como `QUANTIDADE` os demais; a classificação é auditada e não equivale à reconciliação.
- Produtos `QUANTIDADE` utilizam o motor por quantidades e não aceitam cadastro de unidades pela API.
- Produtos `UNIDADES` não aceitam comandos que informam somente quantidade, tanto no motor geral como entre locais. Não se presume quais unidades estão em estoque. A #55 deve entregar a composição autorizada e RC-01 antes de liberar suas operações; não remover a proteção sem garantir identificação, localização e auditoria das unidades.
- O cadastro/consulta de identidade das unidades da #53 continua disponível para produtos `UNIDADES`; cadastrar identidade não cria saldo ou local.

O participante `PrismaLocaisTransaction` recebe a mesma `TransactionClient` autorizada; não inicia nem confirma transação própria. A #55 deve revisar a composição junto aos participantes de estoque/unidades, preservando ordem de locks e idempotência da operação inteira. A #62 não declara RC-01 implementado.

## Frontend e validação

`/app/locais`: seleção de filial ativa para administrador, contexto fixo para operacional, cadastro/edição, confirmação de estado, pesquisa, filtros, paginação, saldos, movimentações e correções. O BFF deriva empresa da sessão, restringe caminhos e métodos, verifica Origin e tamanho do corpo e não expõe detalhes internos. Seletores não escolhem “Não alocado” silenciosamente.

Pesquisas limitam as opções a 100 resultados, mas preservam os IDs e rótulos já selecionados; uma nova pesquisa de destino não remove a origem. Correções preservam produto e locais do movimento mesmo quando estão fora da pesquisa atual. O backend revalida disponibilidade, estado e autorização ao confirmar.

Testes: regras de fronteira em `src/locais/local.spec.ts`; integração em `test/estoque.persistence.e2e-spec.ts`, executada pelo script existente `npm run test:persistence:isolated`, incluindo prova de upgrade com dados legados em transação revertida no banco descartável; interação e BFF no frontend via `npm test`. O runner remove apenas seu próprio contêiner e volume temporários. Aplicar a migration em desenvolvimento continua sendo uma ação separada do desenvolvedor.

## Integração #55

O campo `responsavel` no histórico entre locais contém o nome atual do autor, inclusive administradores sem filial vinculada. A migration `20261025010000_nome_responsavel_movimento_local` adiciona uma projeção restrita ao movimento da empresa e filial autorizadas, sem ampliar SELECT em usuários. Quando o autor não está mais na empresa, retorna “Responsável indisponível”. UUIDs continuam nos identificadores de rastreabilidade, sem substituir o nome de apresentação.

Movimentos e correções de produtos UNIDADES passam a exigir unidadesIds explícitos e composição coerente após RC-01. A quantidade corresponde à seleção, que deve estar no local de origem. Histórico retorna unidadesIds. Consulte [Integração e reconciliação](../estoque/RECONCILIACAO.md).

## MVP-10 — privacidade no histórico

`GET /movimentos` minimiza dados pessoais incidentais e segredos reconhecíveis
nas justificativas e observações, preservando IDs, responsáveis, descrições dos
locais e snapshots quantitativos autorizados. Os movimentos persistidos não são
reescritos. O isolamento por empresa/filial e a auditoria transacional continuam
obrigatórios. Regex é defesa adicional, sem garantia absoluta para texto livre.
