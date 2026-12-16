# MVP-15 (#84) — revisão final e plano de commits

Revisão local em 12/12/2026 na branch `feat/mvp-10-audit-privacy`, HEAD `31eff00ce25a613184f4155a160c24bf48b32725`. Este relatório consolida a retomada da implementação por Codex após as contribuições informadas de Gemini e Claude Sonnet. Os arquivos de vendas ainda são majoritariamente não rastreados. A atribuição de autoria individual segue o relato do responsável e a comparação com o estado anterior, pois o Git ainda não registra commits dessas contribuições.

## Revisão individual dos nove achados

| Achado | Situação após revisão |
|---|---|
| 1. Inventário HTTP e Postman | Aprovado. As seis rotas de vendas estão presentes na collection, environments e COBERTURA. Validador estático executado com 26 controllers, 113 rotas únicas, 130 requisições, 9 exemplos e 42 variáveis. |
| 2. Papel técnico em banco preexistente | Aprovado com prova complementada nesta sessão. O SQL administrativo é idempotente, restringe atributos do papel, retira associação indevida com runtime/migrator e concede somente USAGE de schema. O migrador conserva NOCREATEROLE. O runner agora remove o papel exclusivamente no cluster descartável antes da prova e executa o provisionamento duas vezes sobre a versão anterior. |
| 3. RLS com contexto ausente/vazio | Aprovado. Policies usam current_setting com missing_ok e NULLIF antes da conversão UUID. Testes exercitam INSERT recusado e UPDATE sem linhas visíveis. |
| 4. Resultado original de comandos | Aprovado. ChaveVenda persiste estado, versão, cliente e prazo originais. Replay revalida autorização, confere ator e conteúdo normalizado e recupera os campos registrados antes de exigir versão corrente. Campos de cabeçalho usados na reconstrução são imutáveis pelo runtime. |
| 5. Complementação 5B | Aprovado. Somente nome e telefone nulos recebem dados. O adaptador bloqueia o cliente com FOR NO KEY UPDATE após disputa da unicidade por CPF. Trigger proíbe sobrescrever valores existentes e privilégios de coluna impedem alterar CPF e empresa. Auditoria grava IDs e indicadores booleanos. |
| 6. IMEIs autorizados | Aprovado. Projeção elegível inclui imeis ordenados e lista vazia na ausência. Identidade continua no UUID. Há filtros explícitos por empresa e filial e cobertura com zero, um e dois IMEIs. |
| 7. Normalização de gerados | Aprovado após regeneração e conferência. A comparação da árvore src com uma cópia limpa compilada coincide desconsiderando CRLF/LF. Arquivos gerados com diferenças materiais correspondem às entidades e relações de vendas. Alguns status de Git podem refletir normalização EOL sem hunk textual. |
| 8. Constraints e índice de vendedor | Aprovado. Checks nomeados de conclusão e comando constam na migration. O índice por empresa, filial, vendedor, data e UUID consta também no schema e é conferido no catálogo PostgreSQL. |
| 9. Cache-Control sensível | Corrigido nesta sessão. O filtro de exceções cobria erros dos controllers, mas a rejeição de Origin antecede o controller. O hook onRequest agora define no-store nas rotas de vendas antes da validação de Origin. O teste de 401/403/400/404/409 e rejeição CSRF exercita essa diferença. |

A migration `20261212020000_vendas` foi conferida sem histórico por `git log --all -- caminho`. Consulta somente de leitura ao `_prisma_migrations` do contêiner local persistente `ltd20262031-postgres-1` retornou zero aplicações concluídas dessa migration. Nesta retomada, o SQL da migration foi preservado. As aplicações novas ocorreram nos bancos descartáveis.

## Avaliação das contribuições do Claude

Preservados os onze cenários atuais de `backend/test/vendas.persistence.e2e-spec.ts`. Em relação aos sete cenários originais, os quatro blocos adicionais verificam replay com prazo e estado posteriores, complementação cadastral concorrente, ausência de contexto RLS e cache dos erros. Os cenários anteriores foram atualizados para a projeção de IMEIs, índices e constraints.

As alterações diretas de prazo e estado pelo migrador no teste de replay constituem preparação isolada para provar reconstrução de resposta. Esse teste não declara implementação de reserva, expiração ou cancelamento. A suíte mantém a criação comercial sem itens. A reconciliação dos produtos individualizados usa os contratos reais de estoque, sem inserir itens em vendas por atalho.

A concorrência de complementação aceita qualquer um dos nomes como vencedor e exige uma única alteração auditada. A recuperação idempotente é comparada ao objeto original inteiro. A análise de RLS inspeciona catálogo e exerce operações com a credencial real korus_runtime. A proteção de custo é verificada na policy e em projeções unitárias, sem alegar captura de custo na conclusão.

Complementações desta sessão:

- Header de cache no hook anterior à rejeição de Origin.
- Prova incremental com papel inicialmente ausente e provisionamento repetido.
- Rollback de complementação de cliente preexistente nulo quando auditoria falha, além do rollback de criação já coberto.
- Remoção de fallback vazio desnecessário em spread de auditoria, apontado pelo lint.
- Formatação dos arquivos tocados e normalização dos gerados após falhas de escrita do Prettier no ambiente Windows.

## Evidências desta retomada

Os resultados abaixo pertencem à árvore revisada nesta sessão. A sequência final de unitários sucedeu a correção de cache e o ajuste de auditoria. A sequência de persistência sucedeu a complementação dos testes.

| Verificação | Classificação | Evidência |
|---|---|---|
| node postman/validate-collection.cjs | Aprovada | 113 rotas, 130 requisições, 42 variáveis. Validação estática do inventário. |
| npm run lint | Aprovada com aviso | Sem erros. Um aviso unbound-method preexistente em caixa.service.spec.ts. |
| npm run typecheck | Aprovada | TypeScript sem diagnósticos. |
| npm test -- --maxWorkers=2 | Aprovada | 58 arquivos, 594 aprovados, 3 ignorados pela suíte. |
| npm run test:e2e | Aprovada | 4 arquivos, 32 testes HTTP/SMTP. Reexecutado após correção do hook. |
| npm run test:persistence:isolated -- --vendas-migration-proof | Aprovada na confirmação final | 24 arquivos, 549 aprovados e 1 ignorado pela suíte. Código de saída zero. Contêiner, volume e rede descartáveis removidos. |
| Persistência isolada de vendas, estoque e OS | Aprovada | Reexecuções por arquivo em bancos independentes. Vendas com 11 testes, estoque com 55 e OS com 152. Todos com critérios originais. |
| Instalação em banco vazio | Aprovada | 66 migrations aplicadas na execução isolada atual. |
| Migração incremental representativa | Aprovada | Versão anterior com usuário, filial, OS, proposta e auditoria confirmados. Papel ausente, provisionado administrativamente duas vezes, sem privilégios elevados. Histórico preservado. |
| npm run build na árvore compartilhada | Inconclusiva por limitação do ambiente | Geração Prisma concluiu, mas o Prettier retornou UNKNOWN ao regravar alguns arquivos no Windows. |
| npm run build em cópia limpa dos fontes atuais | Aprovada | Prebuild, geração Prisma, formatação e nest build concluídos com código zero. Dependências locais reutilizadas. Comparação de src sem diferenças de conteúdo. |
| git diff --check | Aprovada | Executado após recuperar formatação dos gerados. |

A primeira tentativa de persistência desta retomada falhou antes de iniciar o banco porque o Docker Desktop estava indisponível. A inicialização e uma tentativa de reinicialização sofreram timeout. Após recuperação do engine, a execução descartável foi repetida. Nenhum banco persistente foi migrado durante a retomada.

Uma execução completa subsequente terminou reprovada com 432 aprovados, um timeout de 5000 ms em RC-01 de estoque e encerramento inesperado de worker do Vitest. A repetição isolada dos módulos passou com os mesmos critérios, incluindo os 55 testes de estoque e os 152 de OS. Esse resultado motivou uma nova execução completa de confirmação. Nenhum limite de teste ou regra funcional foi relaxado.

A confirmação completa terminou aprovada com 549 testes e um ignorado em 24 arquivos, em 248 segundos. As ocorrências anteriores permanecem registradas como instabilidade da execução, sem atribuir causa definitiva ao timeout ou à interrupção do worker. Houve avisos de depreciação de consultas concorrentes do driver pg em testes existentes, sem falha na confirmação final.

## Critérios e limites comprovados

A fundação entrega início de venda, listagem paginada, detalhe, vínculo de cliente, busca exata por CPF via POST e histórico autorizado na filial. Valida CPF com dígitos verificadores, admite abertura sem cliente, deriva vendedor da sessão, exige caixa aberto e serializa abertura com fechamento. Operacional altera o próprio carrinho. Administrador pode gerenciar carrinho de outro vendedor. Super Admin recebe 403.

Há seis tabelas novas, FKs compostas, unicidade de CPF na empresa, RLS ENABLE/FORCE, grants de coluna e ausência de escrita runtime em itens e custo. Mutações persistem auditoria na mesma transação do comando. O histórico público omite hashes, chaves e dados pessoais. O cliente público usa CPF e telefone mascarados. Nome é projetado no contexto autorizado.

Os snapshots de itens estão preparados em NUMERIC(11,2), com projeções explícitas e HALF_UP. Captura por inclusão/reserva e consolidação na conclusão aguardam #85/#87. A proteção de leitura do custo está preparada, mas a fundação não comprova um fluxo de venda concluída. Preservação de snapshots após alteração de produto deve ser exercitada quando houver inclusão comercial real.

A capacidade técnica da DC-05 valida exclusivamente uma tupla conhecida de empresa/filial/venda. Papel NOLOGIN, NOBYPASSRLS, sem escrita comercial. O contexto fica local à transação. Estados operacionais da empresa e filial são revalidados. A #85 fornecerá origem confiável do trabalho, rotina periódica, locks de reservas, auditoria SISTEMA e efeitos de liberação. A consulta consolidada administrativa segue adiada no recorte #84/#111.

## Neutralidade e preparação arquitetural

VendasModule importa AuthorizationModule e AuditModule. Seu adaptador compõe o participante de caixa pela mesma TransactionClient. Saídas HTTP usam projeções explícitas. A identidade comercial é produto/UUID e as modalidades são QUANTIDADE e UNIDADES. O núcleo não tem import de OS, condicional por segmento ou dependência de IMEI. O validador de CPF compartilhado foi movido para common e continua atendendo a OS.

A busca usa os módulos e endpoints existentes de produtos, unidades e saldos. Os cenários incluem sofá, camiseta, acessório com código de barras, smartphone, unidade sem IMEI e produto com dois IMEIs. Todas as modalidades compartilham autorização e contratos. A presença de dois identificadores não duplica o UUID comercial.

A seção de transações no contrato de vendas formaliza os locks realmente usados. Abertura usa chave de venda e linha de caixa compartilhada com fechamento. Vínculo usa chave de venda, linha de venda e cliente. As leituras usam snapshot consistente. A #85 deve definir a ordem conjunta com produto, local, saldo e unidades respeitando estoque e OS. A #87 precisa adaptar ledger, chaves filhas para múltiplos pagamentos, estornos e apuração financeira.

Enquanto reservas locais ainda não existem, paraVenda=true exclui produtos cujo agregado reservado seja positivo. A #85 precisa fornecer disponibilidade por local/unidade sem perder a quantidade física. Essa limitação é explícita no contrato. Reservas, ajustes, pagamentos, conclusão, cancelamentos, devoluções, entregas, montagem e extensões multissegmento mantêm suas respectivas etapas autorizadas.

## Plano de commits para aprovação

Manter a branch atual. Cada commit funcional inclui seus testes e contratos. A ordem abaixo conserva a cronologia das migrations e mantém schema, código gerado e chamadas de aplicação no mesmo commit. O plano ainda não foi aplicado ao índice nem convertido em commits.

### 1. feat(audit): aplicar minimização e segregação dos históricos (#78)

Incluir os 27 arquivos da MVP-10 documentados em `docs/testes/mvp-10-auditoria-privacidade.md`, preservando somente os hunks dessa issue nos arquivos compartilhados:

- AGENTS.md, backend/AGENTS.md, adendos preexistentes dos Documentos 02 e 03 e relatório MVP-10.
- Migration 20261212010000_audit_privacy.
- audit-text.ts/spec e redact-audit-changes.ts/spec.
- CaixaService e contrato de caixa.
- Hunks de minimização em estoque/prisma-estoque.repository.ts, locais/locais.service.ts e contratos de estoque/locais.
- Contrato, repositórios e serviço de OS com projeção/minimização de custódia e histórico. O import do CPF ainda aponta para sua localização anterior neste commit.
- Testes acrescentados ou ajustados da MVP-10 em audit, auth, caixa, estoque, operacionais, OS e SMTP.

Os hunks que acrescentam tabelas de vendas aos TRUNCATE pertencem ao commit 2. Os imports e filtros paraVenda também pertencem ao commit 2. Dependência na base atual. O relatório MVP-10 preserva o registro histórico de sua própria execução, enquanto este relatório registra o resultado combinado da retomada.

### 2. feat(vendas): entregar fundação transacional e consultas do PDV (#84)

Depende do commit 1. Incluir conjuntamente:

- Migration 20261212020000_vendas e schema.prisma com todas as relações, enum, índices e campos de replay.
- Cliente Prisma gerado de vendas e relações afetadas, incluindo browser/client, commonInputTypes, enums, internal, models.ts e modelos Caixa, Empresa, Filial, LocalEstoque, Produto, UnidadeFisica, Usuario, ChaveVenda, Cliente, CustoItemVenda, ItemVenda, ItemVendaUnidade e Venda. Excluir arquivos com diferenças exclusivamente de EOL.
- Todo src/vendas, registro em app.module.ts e extração common/cpf.ts com remoção do arquivo antigo e atualização dos três consumidores/testes de OS.
- Filtros e adaptadores de produtos/unidades, disponibilidade-venda.ts, prisma-disponibilidade-venda.ts, extração da consulta RC-01 em prisma-composicao-unidades.ts e hunks de consulta em estoque/locais. Contratos locais com referência ao contrato de vendas.
- Hook auth-http.ts e alteração do application-exception.filter.ts para no-store.
- Testes de vendas, prova incremental, runner isolado e registro no vitest.config.persistence.ts.
- Em todas as suítes de persistência afetadas, somente os hunks de TRUNCATE que acrescentam as seis tabelas novas. Isso mantém coerência das FKs já no commit que as introduz.
- Provisionamento técnico em docker/postgres/init/10-korus-roles.sh e docker/postgres/provision-vendas-expiracao-role.sql, com instruções em deploy/production/README.md.
- Collection, dois environments e COBERTURA do Postman no mesmo commit que registra VendasController, mantendo o validador de inventário consistente.

As estruturas preparatórias de itens permanecem sem permissão de escrita comercial pelo runtime. A capacidade técnica permanece sem descoberta ou efeitos de expiração. A migration antecedente da MVP-10 será aplicada antes da de vendas pela ordem versionada.

### 3. docs(vendas): registrar validação final e prontidão da fundação (#84)

Depende dos commits 1 e 2. Incluir este relatório com a matriz dos nove achados, resultados reais, limites, riscos e plano aprovado de commits. Atualizar o registro dos commits somente após execução autorizada.

### Delimitação dos hunks compartilhados

| Arquivo | Commit 1 · #78 | Commit 2 · #84 |
|---|---|---|
| backend/src/estoque/prisma-estoque.repository.ts | Import audit-text e minimização em listarMovimentos | Import disponibilidade e ramo paraVenda em listarSaldos |
| backend/src/locais/locais.service.ts | Import audit-text e projeção redigida em listarMovimentos | Import filtroVenda, parâmetro saldos de buscaEstoque e chamada em listarSaldos |
| backend/src/ordens-servico/ordens-servico.service.ts | Projeção redigida da custódia e import audit-text | Troca do import Cpf para common/cpf.js |
| backend/src/estoque/CONTRATOS.md e backend/src/locais/CONTRATOS.md | Seção de privacidade da MVP-10 | Parágrafo inicial com referência ao contrato do PDV |
| backend/test/audit.persistence.e2e-spec.ts, auth.persistence.e2e-spec.ts, caixa.persistence.e2e-spec.ts, estoque.persistence.e2e-spec.ts, operacionais.persistence.e2e-spec.ts, ordens-servico.persistence.e2e-spec.ts e smtp-configuration.persistence.e2e-spec.ts | Cenários e ajustes de privacidade/histórico | Inclusão das tabelas de vendas em TRUNCATE, quando presente |
| Demais suítes existentes de persistência | Sem hunk funcional da #78 | Somente inclusão das tabelas de vendas em TRUNCATE |

A revisão de staging deve usar essa separação por finalidade, preservando cada lado dos hunks quando o Git os apresentar unidos. Os snapshots intermediários ainda não foram montados nem executados, pois os commits aguardam autorização. A validação atual abrange a árvore combinada.

### Exclusões e revisão antes dos commits

Excluir frontend/.21st/DESIGN.md, frontend/.vercelignore, frontend/src/features/session/AUTH-LOGIN-STATUS.md e korus-issues.json. Excluir diretórios temporários de validação, logs e artefatos locais de build. Arquivos LoginAdmissao, LoginLimite e LoginTelemetria e demais modelos sem alteração semântica devem ficar fora do conjunto.

Não usar git add global. Conferir staged diff por commit, especialmente os imports CPF, TRUNCATE e hunks de minimização/filtros nos arquivos compartilhados. Executar validações de cada snapshot autorizado antes de confirmar o commit. O plano reúne cada migration com schema, cliente, implementação e testes correspondentes para evitar snapshots intermediários inconsistentes.

## Riscos e parecer

O provisionamento do papel exige administração do cluster antes da migration em bases preexistentes. Os índices e novas unicidades adquirem locks de DDL e precisam de avaliação de janela conforme o volume. Dados pessoais exigem omissão de corpos e queries nos logs de infraestrutura. A validação jurídica e de privacidade da MVP-10 e a homologação de produção conservam suas pendências documentadas.

O build da árvore compartilhada teve uma limitação de gravação específica do ambiente. O build completo em cópia limpa e a comparação dos fontes permitem verificar compilação e reprodutibilidade do cliente atual, com a ressalva de que a causa dos erros UNKNOWN do Windows permanece ambiental.

Parecer favorável para revisão humana e organização dos commits da fundação MVP-15 no recorte aprovado, com as ressalvas ambientais do build na árvore compartilhada, a dependência administrativa de provisionamento do papel e os fluxos comerciais adiados documentados acima. Os critérios de inclusão/reserva e conclusão histórica pertencem às etapas seguintes. A aprovação de commits continua pendente do responsável.

## Ocorrência local e recuperação autorizada — 12/12/2026

Este adendo condiciona o parecer anterior à recuperação e homologação do banco local korus_dev. A investigação somente de leitura confirmou 65 migrations concluídas e a tentativa 20261212020000_vendas iniciada às 18:13:13.352, sem término ou marcação de rollback. O log do PostgreSQL registrou às 18:13:13.498 a ausência do papel korus_vendas_expiracao na criação da policy validar_expiracao. O SHA-256 registrado na tentativa coincide com o arquivo final, 906b6d10c3c957db100e804c958d8fa78b45126aa551c29158d80dc2d234a057.

A migration contém BEGIN/COMMIT explícitos. A inspeção dos catálogos encontrou ausência das seis tabelas novas, enum, funções, trigger, policies, grants, índices e novas unicidades em usuários e unidades físicas. Essas evidências sustentam rollback integral do bloco SQL, enquanto o registro de falha do Prisma permanece e bloqueia novas aplicações com P3009. A conclusão não depende de applied_steps_count. As 65 migrations anteriores correspondem aos arquivos atuais, considerando LF/CRLF em duas delas.

O responsável autorizou backup protegido, restauração em PostgreSQL 18 isolado, ensaio de provisionamento/resolve/deploy e recuperação do original somente após aprovação dos gates. O ensaio deverá restaurar o backup real com o registro malsucedido, complementando a prova incremental anterior baseada em fixtures e provisionamento prévio.

### Interrupção na conferência administrativa

Na primeira execução do procedimento autorizado, a conexão TCP a localhost:5432/korus_dev como korus_admin, usando a senha administrativa configurada no contêiner local, foi recusada com SQLSTATE 28P01. O procedimento foi interrompido na identificação da origem, antes de produzir o backup ou iniciar consultas de comparação nessa conexão. O frontend deste workspace foi pausado durante a estabilização. Um diretório privado de trabalho foi criado fora do repositório, com herança de ACL removida e acesso concedido ao usuário atual e SYSTEM. Credenciais e dados do banco não foram incluídos neste relatório.

| Etapa de recuperação | Situação nesta execução |
|---|---|
| Conferência da publicação do contêiner e banco alvo | Aprovada para localhost:5432/korus_dev |
| Autenticação administrativa para o procedimento | Reprovada, SQLSTATE 28P01 |
| Backup integral e verificação de integridade | Não executados |
| Restauração e ensaio sobre o backup real | Não executados |
| Provisionamento, migrate resolve e migrate deploy no original | Não executados |
| Preservação de dados e segurança após recuperação | Não verificada, recuperação ainda não executada |

A retomada exige reconferir o mecanismo de autenticação administrativa válido por configuração local protegida. A migration e os atributos do migrator/runtime foram preservados. O procedimento aprovado continua condicionado a backup completo, restauração comprovada, ensaio aprovado e reconfirmação do estado original sem alterações concorrentes. O provisionamento administrativo em bancos preexistentes já está descrito no contrato de vendas e em deploy/production/README.md.

O parecer atualizado é de homologação pendente. Nenhuma operação de recuperação foi aplicada ao banco original. Os três commits propostos continuam aguardando aprovação final.

## Recuperação efetiva e investigação de autenticação — 12/12/2026

Este registro posterior substitui a situação operacional da interrupção acima, preservada como histórico. A recuperação autorizada foi concluída no banco local às 19:19, horário de Brasília. Não houve intervenção em produção, alteração de migrations, reset, db push, remoção de histórico, criação de branch ou commit.

### Identidade e SQLSTATE 28P01

Confirmada a correspondência entre `ltd20262031-postgres-1`, o volume persistente `ltd20262031_postgres_data`, sua montagem em `/var/lib/postgresql` e a publicação `127.0.0.1:5432`. Contêiner e volume datam de 01/10/2026. A instância é PostgreSQL 18.6, banco `korus_dev`, schema `public`, identificador de cluster `7691529530098552875`. Esse identificador foi reconferido antes e depois da intervenção.

O Compose fornece parâmetros de inicialização por variáveis, e o script de bootstrap cria/configura papéis quando o volume é inicializado. Alterar a configuração do contêiner posteriormente não sincroniza as credenciais persistidas. Uma tentativa TCP por papel, usando exclusivamente a respectiva variável já existente no contêiner para administrador, migrador e runtime, retornou 28P01. Não houve enumeração ou adivinhação de senhas. Isso confirma incompatibilidade das credenciais configuradas no contêiner com a autenticação TCP persistida; não comprova quais valores foram usados na criação original nem quando ocorreu a divergência.

Encontrado mecanismo administrativo legítimo já existente: conexão por socket Unix dentro do contêiner, autorizada pelas regras locais vigentes, com identidade efetiva `korus_admin`. As regras consultadas já permitiam autenticação local e loopback por trust e exigiam SCRAM nas conexões externas. Não foram alteradas regras, senhas ou atributos de autenticação no original. O arquivo `.env` não foi aberto; as senhas fornecidas no chat não foram reproduzidas em comandos, relatórios ou logs. Os testes mencionados usaram as variáveis do contêiner, sem afirmar comparação com o conteúdo do `.env`.

As operações Prisma usaram a imagem local `korus-migrator:ci`, Prisma 7.10.1, em rede compartilhada com o contêiner alvo, mediante o loopback já autorizado e identidade `korus_migrator`. Uma configuração explícita privada apontou somente para schema e migrations atuais, sem carregar `.env`. A administração foi usada exclusivamente para backup, inspeção e provisionamento aprovado; o migrador executou resolve/deploy mantendo seus atributos restritos.

### Backup, recuperabilidade e gates

Backup custom completo por `pg_dump`, com 758343 bytes, e metadados de papéis por `pg_dumpall --roles-only --no-role-passwords`. O dump de papéis preserva atributos e associações, sem senhas ou hashes de autenticação. Credenciais não são recuperadas por esse arquivo; sua eventual configuração exige mecanismo protegido próprio do ambiente. Os arquivos e evidências ficaram fora do repositório, no diretório privado `C:\Users\Pichau\AppData\Local\Korus\backups\mvp15-recovery-20261212-214526`, com herança de ACL removida e acesso ao usuário atual e SYSTEM.

SHA-256 do backup: `47da5ea66c0c052a3b22029df9e1472a35601a0c2f96f8f3dfd0d384b65e88fd`. O hash foi reconferido antes da restauração e antes da intervenção no original. A listagem do arquivo foi validada e a restauração executada com `pg_restore --single-transaction --exit-on-error` em PostgreSQL 18 isolado, com rede e armazenamento próprios. A porta publicada foi restrita ao loopback. O volume original não foi reutilizado pelo ensaio.

Comparados hashes SHA-256 e contagens das 49 tabelas públicas, incluindo o histórico com 65 aplicações concluídas e uma tentativa malsucedida. A restauração reproduziu integralmente esses conteúdos. A comparação usou representação JSON ordenada das linhas, calculada no servidor em transação REPEATABLE READ READ ONLY; dados pessoais não foram impressos. O schema anterior também foi comparado: 49 tabelas, 492 colunas, 795 constraints, 176 índices, 134 policies, 88 triggers e 136 funções. A comparação excluiu apenas as adições previstas da migration. Privilégios padrão implícitos/explícitos e agrupamentos associativos equivalentes de AND/OR foram normalizados; não houve mudança de significado das expressões.

O ensaio sobre a restauração real executou o script administrativo aprovado duas vezes, `prisma migrate resolve --rolled-back 20261212020000_vendas` e `prisma migrate deploy`. As verificações de dados, histórico, segurança e integridade passaram. Essa prova complementa a prova incremental anterior: reproduziu precisamente o backup afetado e sua tentativa malsucedida, em vez de depender apenas de fixtures representativas.

Antes de intervir no original, reconfirmados: mesmo cluster, mesmo conteúdo anterior, mesmos checksums, ausência dos objetos novos e do papel técnico, ausência de transações preparadas, backup íntegro e ensaio/regressão aprovados. O frontend deste workspace foi pausado na estabilização. Não havia transação de cliente ativa; conexões ociosas do banco alvo foram encerradas e a conferência seguinte exigiu ausência de clientes reconectados. O estado original continuava compatível com o diagnóstico.

### Causa da migration e execução no original

A causa confirmada da falha SQL foi a ausência de `korus_vendas_expiracao` na criação de sua policy. O arquivo atual é exatamente a versão tentada, com SHA-256 `906b6d10c3c957db100e804c958d8fa78b45126aa551c29158d80dc2d234a057`. O BEGIN/COMMIT explícito e a ausência dos objetos, índices, unicidades, funções, policies e grants previstos sustentaram a conclusão de rollback integral, reconfirmada imediatamente antes da regularização. `applied_steps_count = 0` não foi usado como prova suficiente.

No original, executado o provisionamento administrativo restrito, seguido de resolve com `--rolled-back` e deploy pelo migrador. Resolve foi adequado porque a transação SQL havia sido integralmente desfeita e havia uma tentativa bloqueando o Prisma. O comando preservou a tentativa; não simulou aplicação bem-sucedida nem substituiu o deploy real.

| Verificação nesta recuperação | Classificação | Evidência |
|---|---|---|
| Backup e restauração do banco afetado | Aprovada | Hash íntegro; 49 tabelas e histórico reproduzidos; restauração sem erros. |
| Ensaio integral sobre a restauração | Aprovada | Provisionamento idempotente, resolve, deploy e verificações posteriores concluídos. |
| Regressão em banco artificial separado no cluster isolado | Aprovada | 24 arquivos, 549 testes aprovados, 1 ignorado pela suíte, código zero; 288,15 segundos. |
| Histórico no original | Aprovada | 66 aplicações concluídas; 67 registros ao incluir a tentativa anterior revertida; zero falhas não regularizadas. |
| Preservação da tentativa anterior | Aprovada | Mesmo ID e demais campos; somente rolled_back_at preenchido às 19:19:09.726. Nova aplicação concluída às 19:19:11.683. |
| Checksums e status Prisma | Aprovada | Correspondência dos arquivos, incluindo normalização LF/CRLF já identificada em duas migrations antigas; migrate status sem pendências. |
| Preservação dos dados anteriores | Aprovada | Mesmas contagens e hashes nas 48 tabelas de dados anteriores; 65 registros históricos concluídos intactos. |
| Integridade referencial | Aprovada com ressalva legada | 125 FKs examinadas por anti-join, zero órfãos; constraint NOT VALID preexistente preservada, conforme abaixo. |
| Schema anterior e índices após recuperação | Aprovada | Mesmas definições anteriores, ressalvadas as adições previstas; zero índices inválidos/não prontos. |
| RLS e papel técnico | Aprovada | Seis tabelas novas ENABLE/FORCE; 54 tabelas de dados protegidas no total; nenhum relaxamento do schema anterior. |
| Privilégios | Aprovada | Papel técnico NOLOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOINHERIT, NOREPLICATION, NOBYPASSRLS; USAGE sem CREATE no schema; SELECT somente da coluna vendas.id e funções restritas previstas; nenhuma associação de papel no original. Migrator/runtime mantidos. |
| Operações implementadas e isolamento | Aprovada na instância isolada | Suíte de vendas e demais módulos exercita abertura, consultas, cliente, replay, autorização/RLS e rollback de auditoria. Não atesta os fluxos adiados da MVP-16. |
| Contaminação do original por testes | Aprovada | Nenhum teste com dados artificiais executado no original; seis tabelas novas vazias após recuperação. |
| Autenticação TCP com a configuração existente no contêiner | Reprovada | 28P01; acesso local legítimo permitiu a recuperação, sem corrigir credenciais persistidas. |
| Retomada da aplicação pela conexão TCP local | Não executada | Frontend permanece pausado; compatibilização das credenciais continua fora desta intervenção. |

Uma primeira execução da regressão teve 548 aprovados, uma falha e um ignorado: o nome escolhido para o banco descartável não atendia ao guard de nome hexadecimal do teste de upgrade. A configuração privada do banco de testes foi corrigida e a suíte completa repetida em outro banco vazio. Nenhum teste, limite ou regra funcional foi relaxado.

A FK `os_custodia_proposta_fkey`, de `ordens_servico_custodia_terceiros` para `ordens_servico_propostas`, já estava NOT VALID no original e na restauração. Sua definição e situação foram preservadas. A verificação inicialmente estrita foi complementada por varredura efetiva de todas as FKs, respeitando colunas compostas e semântica de nulos: nenhum vínculo órfão. Não foi executado VALIDATE CONSTRAINT nem alterada essa decisão preexistente. A situação legada permanece registrada como risco, sem atribuí-la à migration de vendas.

Após aprovação, removidos somente contêiner, rede e volume descartáveis do ensaio, conferindo previamente que não compartilhavam armazenamento com a origem. O contêiner original permaneceu em execução com as mesmas montagens. Backup e evidências protegidos foram preservados. A verificação final do original foi repetida e aprovada após a limpeza. `git diff --check` foi executado sem erros; a migration conserva seu hash e a branch/HEAD permanecem iguais. Nesta recuperação, os arquivos do repositório alterados foram este relatório e o contrato de vendas; mudanças anteriores da implementação foram preservadas. Não foram criados ou alterados testes da aplicação.

### Pré-requisitos, riscos e prontidão

O procedimento administrativo está documentado no contrato de vendas e no pacote candidato de implantação. Em bases preexistentes, identificar instância/volume/banco e mecanismo administrativo válido, obter backup restaurável, provisionar o papel antes de migrar e manter migrator/runtime sem elevação. O bootstrap de volume vazio não atualiza automaticamente volumes existentes. Shadow preexistente também exige o provisionamento quando for usado; a recuperação atual não executou migrate dev nem validou o shadow local.

Em ocorrência de falha, interromper diante de identidade ou checksum divergente, efeitos parciais, atividade concorrente, backup/restauração/ensaio reprovados ou dados/segurança divergentes. Nunca usar resolve para encobrir SQL parcialmente aplicado. Dimensionar a janela dos locks de DDL conforme os dados de cada ambiente. Produção mantém sua homologação e seus mecanismos administrativos próprios, sem autorização derivada deste ensaio local.

Permanece a incompatibilidade da autenticação TCP com a configuração observada no contêiner. Para voltar a executar a aplicação por TCP, o responsável deve conferir as credenciais persistidas em mecanismo local protegido e configurar as URLs fora do chat, ou autorizar separadamente uma alteração controlada de credenciais. Nenhuma senha foi alterada para contornar essa pendência. Não foi aberto o `.env` nem afirmada sua correspondência com as variáveis do contêiner.

Parecer: recuperação da migration local aprovada e bloqueio P3009 resolvido. A fundação MVP-15 está tecnicamente apta à revisão final no recorte aprovado, com homologação humana ainda pendente e retomada da aplicação TCP condicionada à configuração legítima de acesso. Permanecem as ressalvas anteriores de build no Windows, privacidade/produção e funcionalidades adiadas. VND-01 a VND-09, DC-05, RLS, auditoria transacional e neutralidade comercial foram preservados. Os três commits continuam sem autorização final; nenhum commit foi realizado.

## Fechamento prévio à autorização dos commits

O responsável considerou resolvido o bloqueador da migration. Esta revisão acrescenta rastreabilidade da FK legada, orientação de retomada, roteiro manual e revisão do conjunto proposto de commits. Não executa homologação manual, inicialização dos serviços, alteração funcional ou intervenção na constraint.

### FK legada: origem e finalidade

`os_custodia_proposta_fkey` foi criada por [20261113060000_os_terceirizacao_autorizada](../../backend/prisma/migrations/20261113060000_os_terceirizacao_autorizada/migration.sql), linhas 7–13. Essa migration já integra o histórico Git no commit `a05fb4b`, de 13/11/2026. Em consulta somente de leitura ao banco local, sua aplicação consta concluída em **05/12/2026 às 11:14:05**, horário de Brasília, sem rollback. Portanto, antecede a tentativa e a recuperação da MVP-15 de 12/12/2026.

A chave composta liga `ordens_servico_custodia_terceiros(os_id, numero_versao)` a `ordens_servico_propostas(os_id, numero_versao)`. Sua finalidade é manter o evento de custódia vinculado à versão da proposta da mesma OS, com `ON UPDATE RESTRICT` e `ON DELETE RESTRICT`, preservando a referência histórica. A FK não verifica sozinha consentimento ou o escopo da terceirização: a mesma migration acrescenta `terceirizacao_id`, CHECK de vínculo e trigger que exige proposta vigente autorizada e terceirização prevista nas novas saídas.

O SQL de origem declara expressamente `NOT VALID` e mantém os campos legados nulos, sem fabricar vínculo ou consentimento e sem reescrever recibos. Sob a semântica MATCH SIMPLE, uma versão nula não exige correspondente na tabela referenciada. NOT VALID significa que a instalação não certificou todas as linhas anteriores; a FK continua verificando novas referências não nulas e alterações sujeitas à verificação. Não foi encontrada migration posterior com VALIDATE dessa FK. Catálogo atual: `convalidated = false`, com a mesma definição do backup anterior à MVP-15. A varredura da recuperação não encontrou órfãos. A condição é preexistente, não foi introduzida por vendas e não foi alterada nesta revisão.

### Retomada segura do ambiente pelo responsável

1. Conservar o contêiner/volume atuais e os arquivos locais protegidos. O PostgreSQL original respondeu à consulta de metadados desta revisão; não é necessário recriá-lo. Se estiver parado posteriormente, iniciar o contêiner existente pelo Docker Desktop, preservando sua montagem. Não executar down com remoção de volumes, bootstrap, seeds ou comandos de migrations para simplesmente iniciar a aplicação.
2. Em editor local protegido, conferir as configurações já adotadas sem imprimir ou exportar valores: `DATABASE_URL` deve usar `korus_runtime`, destino local e `korus_dev`; URLs de migration/shadow pertencem ao migrador e não devem substituir a conta runtime. Preservar segredos de sessão, SMTP, criptografia, BFF e armazenamento. A recuperação não validou a credencial TCP de execução nem o shadow. Se a credencial persistida legítima não estiver disponível, interromper a retomada e tratar sua recuperação/alteração por autorização própria; não usar o administrador ou o trust do contêiner para executar a aplicação.
3. Conferir portas e origens já utilizadas. O backend lê `PORT` e tem fallback **3000**; os relays do frontend usam `KORUS_BACKEND_URL` e têm fallback de desenvolvimento **http://127.0.0.1:3333**. Esses defaults não comprovam a configuração local. Frontend e backend precisam de portas distintas, `KORUS_BACKEND_URL` deve apontar para o backend efetivo e `AUTH_TRUSTED_ORIGINS` deve conter exatamente a origem do frontend/Postman, incluindo protocolo, host e porta. `localhost` e `127.0.0.1` não são intercambiáveis para origem/cookies. Manter os valores vigentes; não substituir segredos nem desativar Origin, cookies seguros ou RLS.
4. Em um terminal na pasta `backend`, executar **`npm run start:dev`**, usando as dependências e o cliente Prisma já presentes. O script não aplica migrations. Se ocorrer 28P01, parar e conferir a fonte protegida da configuração, sem copiar logs contendo URLs ou credenciais. Não repetir deploy/resolve para resolver autenticação. O loader atual preserva variáveis já definidas no processo: conferir também possíveis overrides do terminal, sem listar o ambiente inteiro.
5. Em outro terminal na pasta `frontend`, executar **`npm run dev`** na porta já adotada. Se for necessário explicitá-la, usar `npm run dev -- --port PORTA_FRONTEND_EXISTENTE`, substituindo esse marcador somente pela porta vigente. Os processos carregam a configuração pelo mecanismo normal da aplicação; esta revisão não abriu `.env` nem iniciou esses processos. Não reinstalar/atualizar dependências ou executar build para apenas retomar o ambiente.
6. Abrir a origem vigente do frontend, autenticar uma conta habilitada e conferir sessão, empresa e filial autorizada. Pelo Postman, login seguido de `GET /auth/session` com sessão válida deve retornar 200 e comprova acesso autenticado ao banco; um 401 sem sessão comprova somente a resposta da rota. Um novo login do mesmo usuário pode revogar a sessão anterior do navegador, conforme contrato existente. Conferir uma consulta já existente de catálogo/caixa e manter módulos anteriores acessíveis. Não há tela de PDV nova nesta entrega; os seis endpoints são homologados diretamente na API.

### Prontidão dos seis endpoints

Base: `/empresas/:empresaId/filiais/:filialId/vendas`. Controller registrado em VendasModule/AppModule, contratos e pasta **Vendas** da collection conferidos. Todos possuem evidência automatizada HTTP/PostgreSQL na suíte real já aprovada; isso não equivale a execução manual no ambiente local retomado.

| Endpoint | Requisição na pasta Vendas | Resultado esperado no caminho válido | Prontidão |
|---|---|---|---|
| POST na base | Iniciar venda | 201; vendedor da sessão, EM_ANDAMENTO, versão 1, cliente/prazo nulos | Apto à homologação |
| GET na base | Listar vendas | 200; página com filtros autorizados e total | Apto à homologação |
| GET /:vendaId | Consultar venda | 200; cabeçalho, cliente mascarado quando vinculado, itens inicialmente vazios | Apto à homologação |
| PUT /:vendaId/cliente | Vincular cliente à venda | 200; vínculo, incremento de versão e replay idempotente | Apto à homologação |
| POST /clientes/busca | Buscar cliente por CPF | 200; cliente do tenant mascarado ou nulo; CPF apenas no corpo | Apto à homologação |
| GET /:vendaId/historico | Consultar histórico da venda | 200; comandos em ordem de versão, sem chaves, hashes ou dados pessoais | Apto à homologação |

Condição comum: backend operacional com credencial runtime legítima, sessão e filial ativa autorizadas; mutações e busca por POST exigem Origin permitido. Todas as respostas de vendas, inclusive erros, devem trazer `Cache-Control: no-store`. A abertura exige caixa aberto. O acesso operacional é de Administrador/Operacional; Super Admin não acessa vendas. A homologação manual permanece **não executada**.

### Roteiro manual com os contratos e Postman existentes

Usar [contrato de vendas](../../backend/src/vendas/CONTRATOS.md), [instruções do Postman](../../postman/README.md), [collection](../../postman/Korus.postman_collection.json) e [environment template](../../postman/Korus.Environment-Template.postman_environment.json). Preparar um ambiente isolado para homologação, com empresas/filiais e contas artificiais habilitadas, dois operacionais da mesma filial, Administrador, Super Admin e uma segunda empresa/filial para testes de isolamento. **Não executar as mutações artificiais deste roteiro no banco original korus_dev**, em produção ou sobre o backup protegido; a instância do ensaio anterior já foi removida. A preparação de um novo ambiente e os testes manuais não foram executados nesta revisão.

1. Importar a collection atual e uma cópia local do template. Configurar `baseUrl` para a API de homologação e `origin` para uma origem já permitida. Informar e-mail/senha apenas no Vault ou variáveis locais sensíveis. O cookie fica no cookie jar nativo; não copiá-lo para headers/exportações. Não executar a collection inteira pelo Runner, pois inclui operações de outros módulos.
2. Em **Autenticação e sessões**, enviar **Entrar** e conferir `GET /auth/session`: 200, perfil, empresa e filial esperados. O login captura variáveis; para Administrador, filial pode ser nula: selecionar uma filial ativa autorizada e preencher `filialId` manualmente. Ao trocar de perfil/empresa, reconferir esses IDs e o cookie jar.
3. Pela requisição existente de caixas, consultar `GET /empresas/{{empresaId}}/filiais/{{filialId}}/caixas?estado=ABERTO`. Selecionar `caixaId` da mesma filial. Se o ambiente isolado ainda não tiver caixa, preparar um pela operação existente de abertura, respeitando seu contrato; não usar um caixa real de desenvolvimento.
4. Em **Iniciar venda**, marcar `novaOperacao=sim` e enviar o corpo existente (`caixaId`, `chaveIdempotencia`). Esperar 201, `repetida=false`, estado EM_ANDAMENTO e versão 1; o script captura `vendaId` e `vendaVersao`. Reenviar imediatamente a mesma requisição sem alterar corpo ou chave e sem marcar nova operação: mesmo ID/resultado, `repetida=true`, sem novo comando no histórico.
5. Em **Listar vendas** e **Consultar venda**, esperar 200 e identificar a venda criada; detalhe com `itens: []` e cliente nulo. Exercitar `estado=EM_ANDAMENTO`, `vendedorId`, `pagina=1`, `limite=1` e período válido em dias UTC (`AAAA-MM-DD`). Confirmar total e ordenação descritos no contrato. Não passar CPF na URL.
6. Em **Buscar cliente por CPF**, usar exclusivamente o CPF de teste já presente na collection, em ambiente artificial limpo. Antes do vínculo, esperar `{ cliente: null }` se ele ainda não tiver sido cadastrado no tenant. Em **Vincular cliente à venda**, usar `vendaVersao` atual, marcar nova operação e enviar o corpo existente: 200, clienteId e versão incrementada. Buscar novamente: 200, nome e CPF/telefone mascarados. Copiar somente o clienteId para testar esse filtro da listagem; a busca não captura esse ID automaticamente.
7. Validar replay do vínculo com cuidado: antes do primeiro PUT, guardar localmente a versão esperada e o corpo resolvido. O script de resposta atualiza `vendaVersao`, portanto reenviar o template sem congelar esse número mudaria o corpo. Para replay, manter **a mesma versaoEsperada original**, chave, nome, telefone e CPF na mesma requisição local; esperar 200, resultado original e `repetida=true`. Fazer isso antes de gerar outra chave. Depois restaurar o template e consultar o detalhe para recuperar a versão atual antes de nova mutação. Os scripts de replay também podem recolocar em `vendaVersao` uma versão histórica.
8. Em **Consultar histórico da venda**, esperar somente INICIAR_VENDA e VINCULAR_CLIENTE, versões crescentes; replays não acrescentam entradas. Conferir paginação, ator e horário, sem CPF, telefone, nome, hash ou chave. Em cliente já existente, tentar completar campos inicialmente nulos com nova chave/versão e confirmar preenchimento; campos já preenchidos não devem ser sobrescritos nem apagados por omissão/nulo. Usar outra venda artificial do mesmo tenant, se necessário, e sempre consultar a versão atual antes do comando.
9. Exercitar rejeições separadamente: CPF inválido/campo extra/UUID ou paginação inválidos → 400; chave já usada com conteúdo diferente ou versão antiga sob **nova chave** → 409; caixa fechado/ausente → 409 na abertura; venda com UUID válido inexistente → 404; GET sem cookie → 401; mutação ou busca POST sem Origin permitido → 403. Em negativas, os asserts de sucesso da requisição original podem falhar deliberadamente: registrar o status esperado e o envelope `{ statusCode, code, message, requestId }`, sem alterar os scripts versionados para aceitá-las.
10. Com o segundo Operacional, confirmar leitura autorizada da filial e PUT em carrinho alheio → 403; com Administrador autorizado, vínculo nesse carrinho → 200 usando versão atual e nova chave. Com Super Admin, acesso às vendas → 403. Com conta da empresa B e rota autorizada de B, consultar o ID da venda de A → 404; usar a rota de A com conta de B → 403. O mesmo CPF ainda não cadastrado em B deve resultar nulo nessa empresa. Nenhuma lista/histórico pode expor vendas de outra filial/empresa.
11. Em todos os casos, verificar no-store, ausência de dados sensíveis indevidos e persistência do estado após rejeição. Confirmar que estoque, reservas e movimentos financeiros não foram alterados pela abertura/vínculo. Não forçar falha de auditoria, estado de venda ou RLS com SQL manual: rollback de auditoria, concorrência e papel técnico têm evidência automatizada no ambiente isolado. Esses cenários não são certificados somente por observar o histórico HTTP.
12. Registrar cada cenário como aprovada/reprovada/não executada/inconclusiva, com data/hora, nome da requisição, perfil, alias do ambiente, status e requestId quando disponível. Não anexar cookies, senhas, dumps, dados pessoais ou corpos sensíveis. Encerrar sessões com logout; preservar evidências sanitizadas fora da collection. Finalizar a execução manual antes de declarar homologação funcional aprovada.

### Revisão dos três commits propostos

Mantidas a ordem e a divisão por finalidade já propostas. Não houve staging ou montagem de snapshots intermediários nesta revisão.

| Ordem e título proposto | Conteúdo e ajuste documental | Gate antes de executar |
|---|---|---|
| 1. feat(audit): aplicar minimização e segregação dos históricos (#78) | Conjunto #78 e hunks compartilhados já descritos neste relatório; relatório MVP-10 preservado. A recuperação de vendas não acrescenta arquivos a este commit. | Revisar somente hunks de auditoria; validar snapshot quando autorizado. |
| 2. feat(vendas): entregar fundação transacional e consultas do PDV (#84) | Implementação, migration/schema/gerados, testes, Postman e provisionamento já previstos. Incluir o contrato de vendas atualizado com identidade do destino, diferença entre inicialização e credenciais persistidas, backup/restauração e condições de resolve; instruções de provisionamento do pacote candidato de produção continuam aqui. | Preservar hash da migration, nenhum script privado de recuperação, nenhum privilégio adicional de runtime/migrator; validar snapshot autorizado. |
| 3. docs(vendas): registrar recuperação e roteiro de homologação final (#84) | Versão integral deste relatório, incluindo incidente, interrupção 28P01, recuperação efetiva, FK legada, orientação de retomada, roteiro, saneamento e parecer. Resultado manual permanece não executado até evidência do responsável. | Conferir coerência temporal e ausência de segredos; incorporar eventual resultado de homologação somente após sua execução. |

A migration de origem da FK legada não tem diff e não pertence a nenhum dos três commits. Não incluir backups, logs brutos, configuração privada, credenciais ou evidências com dados reais. Os scripts privados e a configuração usados na recuperação não são scripts de implantação do produto; o provisionamento administrativo versionável é exclusivamente o arquivo aprovado em `docker/postgres/`.

### Saneamento do conjunto proposto e verificações desta revisão

Inventariados arquivos alterados/não rastreados e índice Git, sem abrir `.env`. O índice está vazio. A base de revisão dos três commits contém 106 arquivos com conteúdo existente analisado, além da remoção já prevista de `backend/src/ordens-servico/cpf.ts`, antes da seleção final de hunks; não é uma autorização para adicionar todos. Mantidas fora do plano as quatro entradas alheias: `frontend/.21st/DESIGN.md`, `frontend/.vercelignore`, `frontend/src/features/session/AUTH-LOGIN-STATUS.md` e `korus-issues.json`. Os modelos gerados LoginAdmissao, LoginLimite e LoginTelemetria aparecem no status sem diff textual/numstat e continuam fora do conjunto funcional.

Não encontrados caminhos de dumps, backups, logs, temporários, chaves privadas, `.env`, diretórios de build ou arquivos privados de recuperação nessa base candidata. A inspeção de padrões de credenciais não encontrou chaves privadas, hashes de autenticação PostgreSQL ou access keys reais. As três construções de URLs com senha encontradas pertencem ao runner isolado e interpolam credenciais descartáveis de teste, sem valor persistido. Literais de credenciais em suítes são fixtures artificiais; nomes de campos em código gerado e referências de variáveis no bootstrap não são segredos do ambiente. Nos dois environments Postman, campos de senha/tokens/confirmações estão vazios. O backup e os arquivos privados continuam no diretório protegido fora do repositório.

Confirmação: **o conjunto proposto exclui artefatos e credenciais de recuperação**. Como nenhum commit está staged, a conferência do diff efetivamente selecionado continua obrigatória depois da autorização, usando seleção explícita de arquivos/hunks. Não usar git add global. A verificação atual não substitui a inspeção do staged diff que ainda não existe.

| Verificação nesta revisão documental | Classificação | Resultado |
|---|---|---|
| Origem e catálogo atual da FK | Aprovada | Migration anterior concluída em 05/12; convalidated=false e definição original preservados; somente leitura. |
| Controller, serviços, registro do módulo e contratos dos seis endpoints | Aprovada | Métodos/rotas/status e limites coerentes com a collection e os testes existentes. |
| node postman/validate-collection.cjs | Aprovada | 26 controllers, 113 rotas, 130 requisições, 9 exemplos e 42 variáveis. Validação estática; sem novas chamadas comerciais. |
| Inventário e inspeção de segredos/artefatos candidatos | Aprovada no conjunto proposto | Índice vazio; exclusões e fixtures identificadas; nenhum backup/segredo de recuperação destinado aos commits. |
| git diff --check e conferência do relatório não rastreado | Aprovada | Zero erros de whitespace no diff; relatório sem espaços finais ou marcadores de conflito. Migration de vendas com hash preservado, FK de origem sem diff, branch/HEAD sem alteração. |
| Nova execução de testes/build da aplicação | Não executada | Alteração exclusivamente documental; mantidas as evidências reais anteriores, sem afirmar nova execução. |
| Retomada dos processos e homologação manual | Não executada | Orientação fornecida; autenticação runtime e origem/portas exigem conferência local do responsável. |

### Parecer final para o responsável

**Atendidos:** bloqueador da migration resolvido e reconhecido pelo responsável; recuperação e integridade comprovadas; isolamento/RLS, auditoria transacional, privilégio mínimo e neutralidade preservados; seis endpoints preparados para homologação no recorte da #84; contratos, collection, pré-requisitos administrativos, roteiro e plano de commits disponíveis. O resultado automatizado de referência continua sendo 549 aprovados e um ignorado em 24 suítes de persistência, além das demais verificações anteriores discriminadas neste relatório.

**Limitações:** homologação manual ainda não executada; serviços não reiniciados nesta revisão; credencial TCP runtime ainda depende de conferência protegida; shadow local não validado; FK legada permanece NOT VALID, embora sem órfãos na varredura da recuperação; build na árvore compartilhada conserva a ressalva ambiental já registrada, com build em cópia limpa aprovado. Nenhuma dessas pendências autoriza alterar silenciosamente credenciais ou constraint. Produção e privacidade mantêm suas validações próprias.

**Adiado:** inclusão/remoção e reserva de itens, descoberta/job/efeitos de expiração e alterações automáticas de estoque ou estado na MVP-16 (#85); ajustes/aprovações (#86); pagamentos, conclusão e snapshots históricos completos (#87); cancelamentos/devoluções (#88); PDV visual (#89), histórico visual (#91) e consolidado administrativo no recorte posterior #111. A capacidade técnica DC-05 atual somente valida o alvo conhecido, sem executar esses comportamentos.

Parecer favorável à homologação funcional dos seis endpoints e à revisão do plano dos três commits, condicionado à retomada legítima do ambiente e à aprovação humana dos cenários. Não significa homologação manual já aprovada nem autorização para commits. Aguardar aprovação final do responsável; nenhuma branch, commit, push, merge, PR ou deploy foi realizado. Nesta revisão, somente este relatório foi alterado.
