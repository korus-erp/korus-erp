# MVP-10 — relatório de implementação local

Data: 12/12/2026. Decisões AUD-01–06 aprovadas funcionalmente por Matheus Pereira
da Silva (@omaatheus) em 11/12/2026, conforme a autorização recebida. Sem aprovação
jurídica, revisão cruzada de Pedro Hayashida ou homologação de produção presumidas.

## Workspace e base

- Inicial: `feat/issue-71-login-rate-limit`, HEAD
  `03d9f20a5fc0e0710893e182f780a87bd0699b30`, sem mudanças rastreadas, conflitos,
  merge ou rebase em andamento; quatro arquivos não rastreados preexistentes.
- `git fetch origin` executado. Origin: `https://github.com/korus-erp/korus-erp.git`.
- Base autorizada: `origin/developer`, commit
  `31eff00ce25a613184f4155a160c24bf48b32725`, merge do PR #120. Verificada a
  ancestralidade de `03d9f20` e a presença da implementação do rate limit.
- Branch `feat/mvp-10-audit-privacy` criada diretamente dessa base, sem colisão
  com os quatro arquivos autorizados. Posteriormente surgiram alterações concorrentes de vendas em schema.prisma e
  modelos Prisma. Elas foram preservadas. Para obter diff e testes exclusivos,
  foi criado e anexado a este chat o worktree de validação em
  `C:/Users/Pichau/.codex/worktrees/mvp-10-validation/korus-erp`, detached na mesma
  base, recebendo somente os 27 arquivos desta entrega. As dependências existentes
  são reutilizadas por junctions; não houve instalação de pacotes.
- Final: mesma branch e HEAD/base; alterações locais para revisão. Nenhum commit,
  push, merge de funcionalidades, rebase, stash, PR, deploy ou encerramento de issue.
- Preservados, fora do diff: `frontend/.21st/DESIGN.md`, `frontend/.vercelignore`,
  `frontend/src/features/session/AUTH-LOGIN-STATUS.md` e `korus-issues.json`.
- Esta entrega não alterou frontend, `.github/`, README, schema Prisma, migrations
  anteriores, políticas do rate limiter ou implementações de negócio alheias.
  Artefatos Prisma produzidos nas primeiras tentativas de build foram retirados
  do diff antes das alterações concorrentes. Depois de detectada a concorrência,
  schema e modelos de vendas no workspace original não foram modificados ou
  removidos por esta tarefa. O diff exclusivo é o do worktree de validação.

## Normas consolidadas

Documento 02 verificado em v1.6 e atualizado para v1.7 com adendo AUD-01–06;
RN-217 conserva seu ID e registra a substituição da solicitação histórica de
retenção indefinida. Documento 03 verificado em v1.9 e atualizado para v1.10,
complementando §9 e DC-08. P-01/DC-08 distinguem decisão funcional aprovada,
implementação/testes locais, validação jurídica/de privacidade pendente e
condicionante aberta de produção. Os manuais AGENTS e os contratos dos históricos
afetados refletem exclusivamente essas adequações.

Retenção funcional: 5 anos para auditoria de negócio, 12 meses para
segurança/autenticação e 30 dias para logs técnicos. Obrigações legais específicas
exigem classificação própria; anexos de OS continuam dependentes de deliberação.
Sem expurgo automático de auditoria ou alteração de sua história nesta entrega.

## Achados revalidados e correções

| Achado | Resultado e adequação |
| --- | --- |
| CRIAR_OPERACIONAL e EDITAR_OPERACIONAL reutilizavam `korus_operacional_json` com nome/e-mail completos | Confirmado. Auditoria agora contém estado/habilitação e, na edição, `nomeAlterado`/`emailAlterado`. Ator, entidade, empresa e filial continuam nas colunas próprias. A função de retorno cadastral completo permanece intacta. |
| Exclusão de segredos aninhados já existia, mas sem minimização adicional de campos pessoais | Confirmado. Redator preservado e ampliado para PII/IMEI e campos sensíveis de pagamento, inclusive identificadores tipados em objetos e arrays. |
| Textos livres podiam reproduzir PII/segredos incidentais | Confirmado por inspeção dos produtores. Proteção adicional compartilhada no TypeScript e equivalente SQL para justificativas de bloqueios; campos selecionados explicitamente continuam sendo a primeira defesa. IDs/UUIDs não são tratados como telefones. |
| Mudança do próprio nome duplicava os valores pessoais na auditoria SQL | Confirmado na revisão transversal. Passa a registrar `nomeAlterado: true`, preservando a operação e a identificação do ator. Troca do próprio e-mail já usava valores mascarados, mantidos. |
| Histórico de bloqueios podia projetar justificativa antiga sem minimização | Confirmado. Proteção aplicada na leitura, sem reescrever eventos legados; filtros de escopo continuam anteriores à contagem e paginação. |
| Custódia de OS já persistia o responsável, mas omitia sua identificação no histórico | Confirmado. Projeção inclui `responsavelUsuarioId`, sem ampliar leitura cadastral de usuários. Observações da custódia e motivos/observações de correções de peças são minimizados na leitura; registros originais permanecem intactos. |
| Históricos de estoque/locais/caixa projetavam textos livres originais | Confirmado. Justificativas/observações de estoque e locais, e motivos do detalhe administrativo de caixa, recebem proteção de leitura. Valores, custos autorizados, responsáveis e registros de negócio são preservados. |
| Estornos/conferências de peças copiavam a linha de persistência | Confirmado. Mapeamentos selecionam explicitamente os campos contratados, sem propagar relações ou futuras colunas. |
| TESTAR_SMTP gravaria `destinatarioMascarado` | Não confirmado nesta base. Ações reais são SOLICITAR_TESTE_SMTP e CONCLUIR_TESTE_SMTP; os dois payloads contêm somente `versao`. Teste reforçado com igualdade exata; transporte, limites e convites não foram alterados. |
| IMEI completo seria necessário na auditoria de OS/unidades | Não confirmado. Produtores pertinentes já usam quantidades/IDs, sem duplicar IMEI. Mantidos; defesa transversal e testes reforçados. |
| A fundação de auditoria precisaria ser reconstruída | Não confirmado. Fábrica transacional, executores, RLS, permissões e arquitetura existentes foram preservados. |

## Migration incremental

`backend/prisma/migrations/20261212010000_audit_privacy/migration.sql`:

- Cria `korus_auditoria_texto(TEXT)`, função pura, sem leitura de dados, sem EXECUTE
  para PUBLIC/korus_runtime.
- Substitui somente as implementações de criar/editar operacionais, alterar estado,
  projetar histórico de bloqueios e alterar o próprio nome.
- Mantém contexto autorizado, validações, ordem de locks, invalidação de convites,
  revogação de sessões, retorno cadastral e auditoria na mesma transação.
- CREATE OR REPLACE preserva proprietário e grants das funções existentes.
- Não concede SELECT genérico nem UPDATE/DELETE/TRUNCATE em auditoria; não muda RLS.
- Não altera eventos existentes. As 65 migrations, incluindo esta, foram aplicadas
  pelo runner em PostgreSQL 18 descartável com roles de migração/runtime separadas.

## Testes e verificações

A rodada final foi executada no worktree isolado descrito acima, sobre a base
aprovada e somente o diff da MVP-10. A suíte do workspace original também passou
com 538 testes de persistência e 1 skip antes do isolamento; esse resultado não
substitui a validação independente porque alterações concorrentes continuaram
surgindo. Além do schema/modelos, foram observadas mudanças externas no import
Cpf da OS e em TRUNCATEs das fixtures de auditoria, autenticação, caixa, estoque,
operacionais e OS. Essas mudanças foram preservadas no workspace original e não
copiadas para o diff exclusivo. Também surgiram externamente a migration
`20261212020000_vendas`, o módulo de vendas, alteração de `app.module.ts` e
`common/cpf.ts`. Nenhuma dessas alterações foi implementada, revisada como entrega
ou revertida por esta tarefa.

| Verificação | Classificação | Resultado |
| --- | --- | --- |
| `npm test` no backend | **Aprovada** | 57 arquivos, 569 testes aprovados e 3 ignorados. |
| `npm run test:e2e` | **Aprovada** | 4 arquivos, 32 testes, incluindo HTTP e SMTP sobre TCP local. |
| `npm run test:persistence:isolated` — versão final | **Aprovada** | 23 arquivos, 538 testes aprovados e 1 ignorado; 65 migrations aplicadas em PostgreSQL 18 descartável. Contêiner/volume removidos com sucesso. |
| `npm run lint` | **Aprovada** | Sem erro; aviso preexistente `unbound-method` em caixa.service.spec.ts:106. |
| `npm run typecheck` | **Aprovada** | TypeScript sem erros. |
| `npm run build` com lifecycle padrão | **Aprovada** | Build completo no worktree isolado, incluindo prisma:generate, formatação e compilação Nest. |
| `npm run build --ignore-scripts` | **Aprovada** | Compilação Nest, sem repetir o prebuild Prisma. |
| `git diff --check` e revisão de escopo | **Aprovada** | Diff exclusivo do worktree: 27 arquivos da tarefa, sem erros de whitespace, segredos ou alterações de vendas incluídas. Novos arquivos também verificados. |
| Browser smoke de catálogo/R2 real e dois ensaios exclusivos de Linux | **Não executada** | Skips existentes; nenhuma integração real com R2 é atestada. |
| Frontend lint/typecheck/build/test e validação visual | **Não executada** | Nenhum código ou contrato de frontend foi alterado; BFFs entram na suíte de persistência. |
| Produção, homologação e dados reais | **Não executada** | Nenhum banco real foi consultado ou modificado. |

Tentativas anteriores: o sandbox inicialmente bloqueou Docker/localhost (EACCES);
reexecuções autorizadas fora desse limite permitiram os testes reais. A primeira
regressão de persistência foi **reprovada** (9 falhas): duas expectativas antigas
precisavam acompanhar a minimização/identificação do ator e a regex de telefone
podia atingir UUIDs. Ambas as causas foram corrigidas, com regressão específica
para UUID, seguida de suíte completa aprovada antes da última ampliação dos
históricos. Um erro de nulabilidade de motivo no typecheck também foi corrigido
antes da execução final. No workspace original, duas tentativas de prebuild
falharam com erros UNKNOWN na escrita de arquivos gerados. Após identificar
concorrência no schema/modelos, a validação foi isolada; o build completo passou
nesse worktree, sem alteração dos scripts. Não se omitem essas falhas nem se usa mock para alegar
persistência/SMTP/RLS reais.

Os três skips unitários existentes correspondem ao R2 opt-in e a dois ensaios de
memória do worker exclusivos de Linux; o skip de persistência é o browser smoke
opt-in (`KORUS_BROWSER_SMOKE`). O runner cria e remove somente seu projeto Docker
aleatório e respectivos contêiner/volume. Os testes de SMTP de persistência usam
transporte controlado; a suíte e2e comprova separadamente o transporte TCP local,
sem envio para destinatários externos.

### Cobertura dos doze critérios obrigatórios

| Critério | Evidência local |
| --- | --- |
| 1. Segredos aninhados | Redator unitário e persistência de auditoria; objeto/array/credenciais. |
| 2. Minimização de PII | Campos pessoais omitidos e texto reconhecível protegido; teste real de gravação. |
| 3. Sem e-mail completo em criação/edição de operacionais | Testes HTTP/SQL MVP-10 inspecionam novos eventos com a role da fixture. |
| 4. Contratos legítimos de usuários | Criar/editar/consultar continuam retornando nome/e-mail completos; invalidação de convite mantida. |
| 5. Sem IMEI completo | Redator e eventos de recepção/unidades; identificadores operacionais originais preservados. |
| 6. SMTP sem destinatário/credencial | Payload exatamente `{ versao: 2 }` em solicitação e conclusão; regressão existente. |
| 7. Projeções autorizadas e minimizadas | Bloqueios, custódia de OS, peças, estoque, locais e caixa; originais intactos. |
| 8. Empresas e filiais isoladas | Suítes RLS, autorização, transações, OS, estoque e operacionais. |
| 9. Segregação comercial | Fixture acrescenta eventos COMERCIAL/ADMINISTRATIVO com mesmo alvo/ação; não entram na página nem no total operacional. |
| 10. Imutabilidade runtime | FORCE/ENABLE RLS e negação de SELECT/UPDATE/DELETE/TRUNCATE de auditoria. |
| 11. Rollback conjunto | Falha forçada da auditoria reverte criação, edição, bloqueio, revogação, transferência e demais mutações testadas. |
| 12. Regressão | Suítes completas unitária, HTTP e PostgreSQL descartável. |

## Matriz final AUD-01–AUD-06

| Decisão | Aderência nesta entrega | Pendência preservada |
| --- | --- | --- |
| AUD-01 | Prazos consolidados, sem expurgo automático ou mudança do rate limiter. | Validar juridicamente e preparar procedimento autorizado de término de tratamento, backups e exceções. Infraestrutura deve garantir retenção temporal. |
| AUD-02 | Contextos/perfis existentes preservados; histórico operacional próprio e caixa administrativo segregados; eventos comerciais excluídos antes de contagem. | Telas #99/#100 adiadas; regras também são condições de aceite de vendas/PDV. |
| AUD-03 | Minimização na gravação TS/SQL e nas projeções pertinentes; IDs/indicadores preferidos; custos autorizados e cadastros preservados. | Texto arbitrário pode conter PII/segredo não reconhecível; continuar seleção explícita por produtor e revisão humana. |
| AUD-04 | OS/históricos existentes preservam autoria e escopo; consulta por colega da mesma filial testada, sem conceder comandos. | Vendas/PDV deverão excluir snapshot de custo, PII completa e JSON bruto para OPERACIONAL. |
| AUD-05 | Papéis e desenvolvimento sintético documentados; nenhum módulo LGPD ou acesso de produção. | Bases legais, contratos, política de privacidade, procedimentos dos titulares/acesso técnico e validação jurídica antes da produção. |
| AUD-06 | Auditoria transacional e append-only preservada; RLS e privilégios verificados; sem exportação/expurgo e sem tratamento destrutivo legado. | Qualquer eliminação/anonimização futura exige autorização própria, inclusive para backups/exceções legais. |

## Encaminhamentos, riscos e condicionantes

- Vendas/PDV (#84/#89): AUD-02/03/04/06 são condições documentadas de implementação
  e aceite, sem antecipar vendas, descontos, devoluções ou funcionalidades de caixa.
  Encaminhamento registrado localmente nos Documentos 02/03; nenhuma issue externa
  foi alterada ou mensagem enviada.
- Infraestrutura: projetar retenção real de 30 dias para logs técnicos, separando
  registros de acesso sujeitos a obrigações legais e conferindo a topologia efetiva.
  Rotação por tamanho/quantidade de arquivos Docker não comprova retenção temporal.
- Eventos gravados pelas versões anteriores podem conter e-mail/nome ou PII em
  texto livre. É risco deduzido dos produtores históricos, sem confirmação de
  existência/quantidade em produção. Não houve leitura de produção, backfill,
  UPDATE/DELETE, expurgo ou anonimização. Tratar apenas por procedimento específico
  autorizado, após avaliação jurídica/de privacidade, incluindo backups e exceções.
- Regex/listas de exclusão não identificam todo nome, endereço ou segredo em campo
  arbitrário; projeções explícitas são o controle principal. A minimização pode
  substituir trechos numéricos de texto livre; UUIDs, valores comerciais e campos
  operacionais autorizados têm regressões de preservação.
- Os prazos e papéis de tratamento são aprovações funcionais. Permanecem abertas
  validação jurídica, bases legais, política de privacidade, responsabilidades
  contratuais e revisão técnica/cruzada. Testes locais não autorizam produção.

## Arquivos e resumo do diff

- `AGENTS.md`
- `backend/AGENTS.md`
- `backend/prisma/migrations/20261212010000_audit_privacy/migration.sql`
- `backend/src/audit/audit-text.spec.ts`
- `backend/src/audit/audit-text.ts`
- `backend/src/audit/redact-audit-changes.spec.ts`
- `backend/src/audit/redact-audit-changes.ts`
- `backend/src/caixa/CONTRATOS.md`
- `backend/src/caixa/caixa.service.ts`
- `backend/src/estoque/CONTRATOS.md`
- `backend/src/estoque/prisma-estoque.repository.ts`
- `backend/src/locais/CONTRATOS.md`
- `backend/src/locais/locais.service.ts`
- `backend/src/ordens-servico/CONTRATOS.md`
- `backend/src/ordens-servico/ordens-servico.repository.ts`
- `backend/src/ordens-servico/ordens-servico.service.ts`
- `backend/src/ordens-servico/prisma-ordens-servico.repository.ts`
- `backend/test/audit.persistence.e2e-spec.ts`
- `backend/test/auth.persistence.e2e-spec.ts`
- `backend/test/caixa.persistence.e2e-spec.ts`
- `backend/test/estoque.persistence.e2e-spec.ts`
- `backend/test/operacionais.persistence.e2e-spec.ts`
- `backend/test/ordens-servico.persistence.e2e-spec.ts`
- `backend/test/smtp-configuration.persistence.e2e-spec.ts`
- `docs/arquitetura/03-arquitetura-tecnica-v1.4.md`
- `docs/requisitos/02-catalogo-de-requisitos.md`
- `docs/testes/mvp-10-auditoria-privacidade.md`

27 arquivos da MVP-10: 23 rastreados alterados e 4 novos (migration, redator de
texto e seu teste, relatório). São 17 arquivos TypeScript, 9 Markdown e 1 SQL.
No diff rastreado exclusivo: 501 inserções e 29 remoções, antes de contar os novos
arquivos. Nenhuma dependência, endpoint, tabela, tela ou exportação foi criada;
a migration substitui funções específicas e cria apenas uma função pura de texto.
O diff do workspace original inclui trabalho concorrente de vendas e não deve
ser usado como pacote exclusivo da MVP-10.

## Ações do desenvolvedor

1. Revisar a migration incremental, os mapeamentos, os testes e os adendos no
   worktree isolado. A branch indicada permanece no workspace original; antes de
   compor uma futura entrega Git, separar o trabalho concorrente de vendas sem
   descartar arquivos ou aplicar o diff global como se fosse somente a MVP-10.
2. Usar o worktree isolado para revisar o diff exclusivo e repetir as verificações
   necessárias. Não restaurar/descartar o schema ou modelos de vendas presentes no
   workspace original, nem incluir essas mudanças concorrentes na MVP-10. Nenhuma instalação/atualização de dependências faz parte desta entrega.
3. Quando autorizado para um banco de desenvolvimento, aplicar a migration usando
   o fluxo existente `npm run prisma:migrate:deploy` e conferir com
   `npm run prisma:migrate:status`, com credenciais próprias do ambiente. Não resetar
   bancos existentes nem transformar a validação local em autorização de produção.
4. Obter validações jurídica/de privacidade e a revisão técnica responsável antes
   das decisões de produção e de qualquer tratamento de registros históricos.
