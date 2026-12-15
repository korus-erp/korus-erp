# MVP-17 · Ajustes comerciais e aprovação administrativa

Issue [#86](https://github.com/korus-erp/korus-erp/issues/86) · 14/12/2026 · branch `feat/mvp-17-ajustes-aprovacoes` · base `f246a14023adbe5f5b0d049f4f1fc90c7208bfef`.

## Resultado

**Implementada com ressalvas de ambiente.** O build completo passou em cópia temporária e o cliente gerado foi comparado arquivo a arquivo. Na árvore de trabalho, o Prettier apresentou erro intermitente de abertura de arquivos gerados no Windows. A formatação e a compilação passaram separadamente.

O backend calcula e autoriza um ajuste por carrinho. A entrega cobre os ajustes e aprovações do Domínio 08 do Documento 02 v1.8 e DC-03/DC-05 do Documento 03 v1.11. O [contrato HTTP](../../backend/src/vendas/CONTRATOS.md) contém corpos JSON de exemplo, respostas, regras de acesso, paginação e semântica de repetição. A integração termina na elegibilidade comercial. Não foram implementados interface, pagamentos, conclusão, baixa, custos, rateio ou devoluções.

## Critérios de aceite atendidos e evidências

| Critério | Implementação | Evidência |
|---|---|---|
| RF-122, RN-166, RNF-094 | Um desconto ou acréscimo fixo ou percentual. Limites de 0 a 100% por empresa e filial. A API rejeita valores calculados no cliente. | Testes do motor decimal, limites de 0 e 100%, arredondamento, valores extremos, total zero, excesso fixo e redução de subtotal com rollback. |
| RF-129, RN-167, CA-65 | Excesso bloqueia a elegibilidade até aprovação administrativa explícita. O perfil administrativo também precisa solicitar. | HTTP real, autorização por proprietário e perfil, autoaprovação, revisão durante espera, rejeição seguida de flexibilização da política. |
| RN-168 | Versão comercial, SHA-256, fotografia e identidade da política efetiva. Somente unidades com reserva ativa entram na fotografia. | Troca de UUIDs reservados, retorno à quantidade anterior, alteração da política herdada, manutenção da sobrescrita, prazo e cliente. |
| RF-130, RNF-088, CA-74 | Fila por filial com ordenação estável. A decisão e a invalidação são auditadas junto com os efeitos na venda. | Aprovação, rejeição, cancelamento, expiração, filtros antes da paginação, falha induzida de auditoria e repetição sem duplicação. |
| VND-08 e VND-09 | Guardas, serviço, executor autorizado, validação da sessão, origem e projeções. | Operacional, administrador, Super Admin, filial inativa, empresa bloqueada, sessão revogada, isolamento de empresa e filial, recusa de rota consolidada de escrita. |

## Persistência e consistência

A [migration incremental](../../backend/prisma/migrations/20261214010000_comercial_venda/migration.sql) cria duas tabelas com RLS habilitado e forçado. `politicas_comerciais_venda` mantém revisões imutáveis para o runtime, inclusive unicidade da versão com filial nula. `aprovacoes_comerciais_venda` usa FKs compostas, fotografia JSONB, decisão preservada por trigger e índice parcial único para os estados PENDENTE e APROVADA em conjunto. O runtime não tem leitura direta dos textos livres. A view `justificativas_fila_comercial` confere administrador, contexto válido, empresa e filial antes da projeção. A venda legada começa na versão comercial zero, sem ajuste e sem decisão. A migration atualiza a policy de edição, o check dos recibos e a função técnica de expiração. O proprietário continua sendo o migrador que cria as tabelas. Não há novo grant de DML para o papel técnico, que só executa a função de expiração com caminho de busca fixo.

Cada cálculo usa inteiros de precisão arbitrária, com teto de armazenamento `NUMERIC(30,2)` e percentuais `NUMERIC(5,2)`. O motor aplica HALF_UP na conversão monetária e compara o percentual informado diretamente. A alteração de política torna obsoleta a aprovação atingida sem escrever em outras filiais. O detalhe, a listagem e a fila refletem a invalidação lógica. Uma escrita válida da filial materializa o histórico e a auditoria. O bloqueio por rejeição sobrevive a mudanças de limites.

A autorização é revalidada antes do replay. Um lock por chave e empresa coordena os recibos das três famílias. A função de colisão responde somente se há incompatibilidade. A venda é bloqueada antes da política compartilhada e dos recursos de estoque. A edição da política usa lock exclusivo e dispensa locks nas vendas. O relógio do PostgreSQL é consultado depois das esperas. O contrato interno `validarElegibilidadeComercial` recebe a venda dentro do callback autorizado, preserva os locks e entrega totais, ajuste, versão comercial, política e aprovação aplicável. O contrato de consumo de reservas permanece separado.

As disputas usam requisições HTTP independentes contra o pool real, incluindo pedidos concorrentes, duas decisões iguais ou opostas, revisão, cancelamento, expiração e alteração de política. O ensaio de replay repete o comando depois de confirmado, inclusive após mudanças posteriores. Não houve injeção de falha de rede. A prova incremental usa um banco shadow descartável com venda e caixa confirmados antes da migration, seguido da instalação limpa em outro banco.

## Verificações

Comandos em `backend/`, salvo indicação em contrário. Resultados da última execução de cada verificação.

| Comando | Classificação | Evidência |
|---|---|---|
| `npm.cmd run prisma:validate` | Aprovada | Schema válido. |
| `npm.cmd run prisma:generate` | Aprovada em cópia temporária | Executada pelo prebuild. Na árvore principal o Prisma gerou o cliente e o Prettier precisou de repetição separada. |
| `npm.cmd run typecheck` | Aprovada | Sem erros. |
| `npm.cmd run lint` | Aprovada | Aviso preexistente em `src/caixa/caixa.service.spec.ts:106`, já registrado no relatório da MVP-16. |
| `npm.cmd test -- --maxWorkers=2` | Aprovada | 629 passaram, 3 ignorados, 60 arquivos. |
| `npm.cmd run test:e2e -- --maxWorkers=1` | Aprovada | 32 passaram, 4 arquivos. |
| `npm.cmd run test:persistence:isolated -- --vendas-migration-proof --test-file=vendas.persistence` | Aprovada | 36 de 36 em Vendas, com a prova incremental. |
| `npm.cmd run test:persistence:isolated -- --vendas-migration-proof` | Aprovada | 68 migrations, 24 arquivos, 576 aprovados e 1 ignorado. Inclui os casos de Vendas. |
| `npm.cmd run build` | Aprovada em cópia temporária | Na árvore principal, inconclusiva por limitação do ambiente na etapa de formatação. `prettier --check "src/generated/prisma/**/*.ts"` e `npm.cmd --ignore-scripts run build` aprovados separadamente. |
| `node postman/validate-collection.cjs` na raiz | Aprovada | 26 controllers, 123 rotas, 140 requisições, 9 exemplos e 45 variáveis. Validação estática. |
| `git diff --check` na raiz | Aprovada | Nenhum erro de whitespace. |

A regressão usou PostgreSQL 18 descartável em tmpfs para reduzir a ocupação de C:. A sobreposição temporária do Compose é externa ao projeto. Nenhum banco compartilhado foi utilizado.

A cópia de build continha fontes, schema e configurações do backend e usou as dependências já presentes. Não foram copiados arquivos de ambiente. O script oficial de build passou incluindo a geração do Prisma. Os hashes SHA-256 dos arquivos gerados coincidiram com os da árvore de trabalho durante a verificação. Em seguida, nove arquivos sem mudança de conteúdo recuperaram as terminações CRLF originais. A cópia foi removida. A validação da coleção cobriu o inventário estático. O HTTP foi exercitado via Fastify e PostgreSQL, sem uso de Newman.

## Estado da árvore de trabalho

Há 46 arquivos rastreados modificados e 8 novos da entrega, sem alterações preparadas para commit. O diff dos rastreados soma 4.592 inserções e 131 remoções. O volume de código gerado inclui dois modelos Prisma novos. Permanecem fora do escopo `frontend/.21st/DESIGN.md`, `frontend/.vercelignore`, `frontend/src/features/session/AUTH-LOGIN-STATUS.md` e `korus-issues.json`.

<details>
<summary>Inventário dos 54 arquivos da entrega</summary>

- `backend/prisma/` — `schema.prisma`.
- `backend/src/common/errors/` — `http-error-response.ts`, `revisar-ajuste.ts` (novo).
- `backend/src/generated/prisma/` — `browser.ts`, `client.ts`, `models.ts`.
- `backend/src/generated/prisma/internal/` — `class.ts`, `prismaNamespace.ts`, `prismaNamespaceBrowser.ts`.
- `backend/src/generated/prisma/models/` — `Empresa.ts`, `Filial.ts`, `Usuario.ts`, `Venda.ts`, `AprovacaoComercialVenda.ts` (novo), `PoliticaComercialVenda.ts` (novo).
- `backend/src/vendas/` — `CONTRATOS.md`, `prisma-vendas.repository.ts`, `venda.ts`, `vendas.controller.ts`, `vendas.repository.ts`, `vendas.service.ts`, `calculo-comercial.spec.ts` (novo), `calculo-comercial.ts` (novo), `prisma-comercial.ts` (novo).
- `backend/test/` — `administradores.persistence.e2e-spec.ts`, `audit.persistence.e2e-spec.ts`, `auth.persistence.e2e-spec.ts`, `authorization.persistence.e2e-spec.ts`, `bootstrap-super-admin.persistence.e2e-spec.ts`, `caixa.persistence.e2e-spec.ts`, `catalogo-bff.persistence.e2e-spec.mjs`, `categorias.persistence.e2e-spec.ts`, `dev-seed.persistence.e2e-spec.ts`, `empresa-dashboard.persistence.e2e-spec.ts`, `empresas-administrativas.persistence.e2e-spec.ts`, `empresas.persistence.e2e-spec.ts`, `estoque.persistence.e2e-spec.ts`, `identidades.persistence.e2e-spec.ts`, `operacionais.persistence.e2e-spec.ts`, `ordens-servico.persistence.e2e-spec.ts`, `produtos.persistence.e2e-spec.ts`, `rls.persistence.e2e-spec.ts`, `super-admin-dashboard.persistence.e2e-spec.ts`, `tenant-transactions.persistence.e2e-spec.ts`, `unidades-fisicas.persistence.e2e-spec.ts`, `vendas-migration-proof.mjs`, `vendas.persistence.e2e-spec.ts`.
- `postman/` — `COBERTURA.md`, `Korus.Environment-Template.postman_environment.json`, `Korus.Local.postman_environment.json`, `Korus.postman_collection.json`, `validate-collection.cjs`.
- `backend/prisma/migrations/20261214010000_comercial_venda/` — `migration.sql` (novo).
- `docs/testes/` — `mvp-17-validacao-final.md` (novo).

</details>

## Divisão sugerida de commits

1. Persistência e isolamento em `backend/prisma/`, cliente regenerado em `backend/src/generated/prisma/`, prova em `backend/test/vendas-migration-proof.mjs` e listas explícitas de limpeza das 22 suítes afetadas em `backend/test/`.
2. Domínio e validações em `calculo-comercial.ts`, `calculo-comercial.spec.ts`, `venda.ts` e tratamento público de conflito em `backend/src/common/errors/{revisar-ajuste,http-error-response}.ts`.
3. Serviços e transações em `backend/src/vendas/{prisma-comercial,prisma-vendas.repository,vendas.repository,vendas.service,vendas.controller}.ts` com os cenários de `backend/test/vendas.persistence.e2e-spec.ts`.
4. Contratos em `backend/src/vendas/CONTRATOS.md`, coleção, dois ambientes, validador e cobertura em `postman/`, além deste relatório.

Não houve commit, push, PR, merge ou deploy. Os quatro arquivos locais anteriores continuam fora da entrega. Para reproduzir, use o papel de expiração provisionado pelo runner isolado, execute os comandos acima e revise o diff antes de selecionar os arquivos da issue.
