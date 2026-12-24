# MVP-39 · Dossiê de Prontidão Técnica de Release

[Issue #109](https://github.com/korus-erp/korus-erp/issues/109) · Bloqueia: [Issue #110 (`MVP-40`)](https://github.com/korus-erp/korus-erp/issues/110)

**Data de consolidação:** 24/12/2026
**Branch de auditoria/entrega:** `chore/mvp-39-release-readiness`
**SHA base candidato (`developer` / `origin/developer`):** `2bfc37d65903cad0ac9071c573f5c8f736e4e7be` (`Merge pull request #155 from korus-erp/codex/108-mvp-38-seguranca-producao`)
**SHA de referência em `origin/main`:** `5bb485ee0c191b6644bbc86ea5512db0751380ff`
**Runtimes e ferramentas utilizados na bateria:**
- **Host local (bateria da Fase 3):** Node.js `v25.0.0` (`linux/x64`), npm `11.6.2`, Docker Engine `29.7.2`, Docker Compose `v5.5.1`, PostgreSQL `18` (`postgres:18`). Decisão explícita do responsável de executar a bateria local no runtime instalado no host (`v25.0.0`) e registrar a diferença em relação ao runtime dos containers/CI (`Node 24`).
- **Imagens Docker (`runtime` e `migrator`):** construídas localmente a partir de `docker.io/library/node:24-bookworm-slim` ([backend/Dockerfile](../../backend/Dockerfile)).
- **CI remoto (GitHub Actions):** Ubuntu `ubuntu-latest` + Node.js `24` (`actions/setup-node@v4`).

**Fontes normativas vigentes no SHA:**
- [Visão e Escopo](../requisitos/01-visao-e-escopo.md) (v1.0)
- [Catálogo de Requisitos](../requisitos/02-catalogo-de-requisitos.md) (v1.9 + adendo `MOD-01`)
- [Arquitetura Técnica](../arquitetura/03-arquitetura-tecnica-v1.4.md) (v1.13 — §§11, 12, 14, 15 e 17)
- [AGENTS.md](../../AGENTS.md) (§12), [backend/AGENTS.md](../../backend/AGENTS.md), [frontend/AGENTS.md](../../frontend/AGENTS.md) e [.github/AIP.md](../../.github/AIP.md)

---

## 1. Rastreabilidade por SHA e Estado das Dependências

### 1.1. Evolução entre a `MVP-37` (`c188314`) e o candidato `2bfc37d`

A regressão integrada da [MVP-37 (`#107`)](mvp-37-regressao-loja-unica-multitenant.md) foi homologada localmente sobre o commit `c188314cd9ac2383e0bbe5af8a09b51114bef1b8` (80 migrations, 26 controllers e 130 rotas). Entre `c188314` e o topo atual `2bfc37d65903cad0ac9071c573f5c8f736e4e7be`, foram integrados à `developer`:

| Merge / PR | Escopo técnico integrado ao SHA candidato | Impacto em migrations e contratos HTTP |
| --- | --- | --- |
| `f4f5f61` · PR `#136` | Regressão integrada de loja única e multi-tenant (`MVP-37` / `#107`), ajustes de timeout e inventário de garantia/financeiro de OS. | 80 migrations · 26 controllers / 130 rotas |
| `4e3bb38` · PR `#144` | Consolidação normativa da Fundação Modular `MOD-01` (`#137`) nos Documentos 01–03. | Documental |
| `8ff46d5` · PR `#146` | Especificação técnica do contrato de White-label (`#76`) no Documento 03 §17.5. | Documental |
| `a16b0c5` · PR `#145` | Override restrito `"prisma": { "mysql2": "3.25.0" }` em [backend/package.json](../../backend/package.json) para zerar `npm audit --omit=dev`. | Dependências de runtime |
| `8c2ef17` · PR `#147` | Persistência, storage privado R2 e API administrativa de White-label (`#101`). | `+1` migration (`white_label_administrativo`) · `+6` rotas |
| `5e68ddd` · PR `#148` | Fundação Modular `MOD-01` (`#138`): catálogo, fotografia modular na sessão, enforcement operacional e UI Super Admin ([evidência Checkpoint 5](issue-138-checkpoint-5.md)). | `+4` migrations (`fundacao_modular`, `fotografia_modular_sessao`, `enforcement_operacional_os`, `modulos_justificativa_opcional`) · `+2` rotas |
| `c87faf6` · PR `#149` | Aplicação do tema publicado nas superfícies autenticadas, comprovantes e proposta pública de OS (`#102`). | `+3` migrations (`white_label_publicado`, `white_label_leitura_proposta`, `white_label_modular_proposta`) · `+3` rotas |
| `7645f63` · PR `#150` | Cadastro comercial autônomo de Clientes e identificação no comprovante (`#139` / [ADR 0003](../adr/0003-cadastro-de-clientes-e-identificacao-no-comprovante.md)). | `+1` migration (`cadastro_clientes`) · `+9` rotas |
| `d9c0aa5` · PR `#153` | Remoção do workflow legado Stature Auditor (`#151`). | CI |
| `2bfc37d` · PR `#155` | Hardening de segurança, privacidade e preparação para produção (`MVP-38` / `#108`). | `+4` migrations (`20261223020000`–`20261223023000`) · `+5` rotas de busca JSON segura → **93 migrations · 30 controllers / 155 rotas** |

> **Observação sobre `WHITE_LABEL` no catálogo padrão:** embora os contratos e migrations de `#101` e `#102` estejam integrados no SHA `2bfc37d`, a tabela `public.modulos_catalogo` inicializada por [20261221010000_fundacao_modular/migration.sql](../../backend/prisma/migrations/20261221010000_fundacao_modular/migration.sql#L50) mantém `('WHITE_LABEL', disponivel = false, padrao_habilitado = false)` até a ativação formal prevista na `#140`. Com isso, o sistema opera de modo fechado (`403 MODULE_DISABLED` para mutações de rascunho/publicação) e aplica o fallback padrão da marca Korus (`GET /empresa/white-label/publicado` retorna `200` com publicação nula), comportamento verificado na Seção 3.2.

### 1.2. Situação das issues bloqueadoras da `MVP-39`

| Issue | Estado no GitHub | Evidência consolidada | Escopo coberto vs. itens adiados / abertos |
| --- | --- | --- | --- |
| `#82` (`MVP-14`) | `CLOSED` (`NOT_PLANNED` em `05/12/2026`) | [deploy/production/README.md](../../deploy/production/README.md), [deploy.sh](../../deploy/production/deploy.sh) e [compose.yaml](../../deploy/production/compose.yaml); ensaio anterior de 65 migrations em [mvp-15-validacao-final.md](mvp-15-validacao-final.md#L186-L238). | **Adiados por decisão de escopo:** rotina automatizada de backup externo S3, RPO/RTO formais, alertas externos e probe de banco em `GET /health` ([health.controller.ts](../../backend/src/health.controller.ts) responde apenas HTTP `200 {"status":"ok"}`). O ensaio completo de migrations + `pg_dump` + `pg_restore` isolado sobre o schema final de **93 migrations** é comprovado diretamente nesta `MVP-39` (Seção 3). |
| `#106` (`MVP-36`) | `CLOSED` (`NOT_PLANNED` em `05/12/2026`) | Replanejamento [#111](https://github.com/korus-erp/korus-erp/issues/111). | Dashboard comercial ampliado de vendas adiado; novos dashboards **não são gate** da `MVP-39`. Indicadores existentes (`SuperAdminDashboard` e `EmpresaDashboard`) e totais operacionais são reconciliados na Seção 4. |
| `#107` (`MVP-37`) | `CLOSED` (`COMPLETED` em `21/12/2026`) | [mvp-37-regressao-loja-unica-multitenant.md](mvp-37-regressao-loja-unica-multitenant.md) e [mvp-37-matriz-criterios.csv](mvp-37-matriz-criterios.csv), complementados por [mvp-22-caixa-pdv-os.md](mvp-22-caixa-pdv-os.md). | 94 critérios aprovados, 28 adiados e 1 inconclusivo (`CA-94` / validação jurídica `P-01`). Revalidado integralmente nas suítes do SHA candidato na Seção 2. |
| `#108` (`MVP-38`) | `CLOSED` (`COMPLETED` em `23/12/2026`) | [PR #155](https://github.com/korus-erp/korus-erp/pull/155) (`539ab58`, `6f6d93d`), prova incremental [checkpoint2-migration-proof.mjs](../../backend/test/checkpoint2-migration-proof.mjs) e [deploy/production/README.md](../../deploy/production/README.md). | Hardening de RLS/grants, sessões, redação de auditoria, buscas JSON sem CPF/IMEI em URL, rate limit/BFF, SMTP cifrado e R2 privado aplicados em código e banco. **Condicionantes abertas pré-cliente (`MVP-40`):** configuração inicial da EC2, DNS/TLS, proxies Nginx/Vercel reais, SMTP real e bucket R2 real. |

---

## 2. CI Remoto, Suítes Automatizadas e Imagens Docker

### 2.1. Execuções remotas no GitHub Actions (conteúdo de `2bfc37d`)

Os workflows [backend-ci.yml](../../.github/workflows/backend-ci.yml) e [frontend-ci.yml](../../.github/workflows/frontend-ci.yml) executam em `pull_request` para `developer` e `main` sob Ubuntu + Node.js 24:

| Workflow | Head validado no PR `#155` | Status | Link da execução |
| --- | --- | --- | --- |
| `Korus Backend - CI` | `6f6d93d90ed4cd7e641dd1e06c736d07a772f7e4` (mergeado em `2bfc37d`) | **Aprovada** | https://github.com/korus-erp/korus-erp/actions/runs/51390289160 |
| `Korus Frontend - CI` | `6f6d93d90ed4cd7e641dd1e06c736d07a772f7e4` (mergeado em `2bfc37d`) | **Aprovada** | https://github.com/korus-erp/korus-erp/actions/runs/51390289273 |
| PR da `chore/mvp-39-release-readiness` | Aguardando abertura autorizada do Pull Request (Fase 4) | **Não executada** | Sem push/PR nesta etapa local |

### 2.2. Bateria local integral sobre `chore/mvp-39-release-readiness` (Node `v25.0.0`)

| Pacote / Verificação | Comando executado | Duração | Resultado / Contagens | Classificação |
| --- | --- | --- | --- | --- |
| Inventário HTTP / Postman | `node postman/validate-collection.cjs` | `< 1s` | `30 controllers, 155 rotas únicas, 172 requisições, 9 exemplos, 52 variáveis` | **Aprovada** |
| Backend · Instalação limpa | `npm --prefix backend ci` | `15s` | `added 479 packages, and audited 480 packages` (lockfile íntegro) | **Aprovada** |
| Backend · Geração Prisma | `npm --prefix backend run prisma:generate` | `30s` | Prisma Client `7.10.1` gerado em `./src/generated/prisma` + Prettier | **Aprovada** |
| Backend · Validação Prisma | `npm --prefix backend run prisma:validate` | `~1s` | `The schema at prisma/schema.prisma is valid` | **Aprovada** |
| Backend · Audit de runtime | `npm --prefix backend audit --omit=dev` | `~1s` | `found 0 vulnerabilities` | **Aprovada** |
| Backend · Lint (`oxlint`) | `npm --prefix backend run lint` | `5.3s` | `426` arquivos, `111` regras: `0 errors`, `1 warning` preexistente (`unbound-method` em `src/caixa/caixa.service.spec.ts:106:12`) | **Aprovada** |
| Backend · Typecheck | `npm --prefix backend run typecheck` | `24s` | `tsc --noEmit`: `0` erros | **Aprovada** |
| Backend · Testes unitários | `npm --prefix backend test` | `20.53s` | `69/69` suítes aprovadas; `721` testes aprovados, `1` skip opt-in R2 real (`722` totais); workers P3 EXIF `< 384 MiB` RSS | **Aprovada** |
| Backend · Testes HTTP/E2E | `npm --prefix backend run test:e2e` | `2.13s` | `4/4` suítes aprovadas; `32/32` testes aprovados | **Aprovada** |
| Backend · Persistência isolada (padrão CI) | `npm --prefix backend run test:persistence:isolated` | `4m02s` (`225.51s` Vitest) | PostgreSQL 18 descartável + 93 migrations: `29/29` suítes aprovadas; `688` testes aprovados, `2` skips opt-in de browser em `catalogo-bff.persistence.e2e-spec.mjs` (`690` totais) | **Aprovada** |
| Backend · Provas incrementais e de mutação vigentes | `--vendas-migration-proof`, `--regression-proof`, `--os-regression-proof`, `--modulos-migration-proof`, `--checkpoint2-migration-proof` | `23s` + `11s` + `11s` | `5/5` provas aprovadas: upgrade shadow de Vendas, sensibilidade de mutação RLS (`filiais`) e OS (`korus_os_conferir_agregado`), backfill/sessão modular (`MOD-01`) e hardening `MVP-38` (Checkpoint 2) | **Aprovada** |
| Backend · Prova incremental histórica S04-05 (fora do CI padrão) | `node backend/test/run-isolated-persistence.mjs --os-migration-proof` | `~9s` | Rejeita OS sem agregado e auditoria órfã, mas falha no caso positivo (`OS: conteúdo do recibo inconsistente`) por drift temporal na fixture compartilhada `os-sql.fixture.ts` pós-`a05fb4b` (detalhado na Seção 2.3) | **Reprovada** *(drift histórico de fixture de teste; sem impacto em runtime/migrations)* |
| Backend · Build NestJS | `npm --prefix backend run build` | `16s` | `prisma:generate` + `nest build` → `backend/dist/main.js` gerado com sucesso | **Aprovada** |
| Frontend · Instalação limpa | `npm --prefix frontend ci` | `1m26s` | `added 503 packages, and audited 504 packages` (Next.js `16.5.1`, React `19.2.8`) | **Aprovada** |
| Frontend · Pipeline `check` (`lint` + `typecheck` + `test` + `build`) | `npm --prefix frontend run check` | `1m37s` | `eslint`: `0 errors, 2 warnings` preexistentes (`_capacidade` em `navigation.ts`); `next typegen && tsc --noEmit`: `0` erros; `node --test`: `211/211` aprovados (`571.96 ms`); `vitest` (`test:interaction`): `79/79` suítes, `472/472` testes aprovados (`40.04s`); `next build --webpack`: `40/40` páginas estáticas + rotas dinâmicas compiladas | **Aprovada** |
| Frontend · Audit de runtime | `npm --prefix frontend audit --omit=dev` | `~1s` | `found 0 vulnerabilities` | **Aprovada** |
| Docker · Imagem `runtime` (`node:24-bookworm-slim`) | `docker build --target runtime -t korus-backend:ci -f backend/Dockerfile backend` | `1m17s` (`76.7s`) | `sha256:f92cd21205cec31be8b8fd2912edf282f9b102b4da065ed2814e7af4c07bf631` (`656.026.845` B / `625,64 MiB`) | **Aprovada** |
| Docker · Imagem `migrator` (`node:24-bookworm-slim`) | `docker build --target migrator -t korus-migrator:ci -f backend/Dockerfile backend` | `2.5s` (cache de layers) | `sha256:25cc9c08bf73f0e8f1a61b1c317b95832e7c84623d4beb24ff22ec4e5a629ab4` (`1.018.374.549` B / `971,20 MiB`) | **Aprovada** |
| Git · Higienização do diff | `git diff --check` | `< 1s` | `0` avisos de formatação, whitespace ou conflitos | **Aprovada** |

### 2.3. Diagnóstico da falha na flag opcional histórica `--os-migration-proof`

Durante a verificação complementar de todas as flags CLI de [backend/test/run-isolated-persistence.mjs](../../backend/test/run-isolated-persistence.mjs), a flag opcional `--os-migration-proof` ([backend/test/os-migration-proof.mjs](../../backend/test/os-migration-proof.mjs), não executada por padrão em `npm run test:persistence:isolated` nem em [backend-ci.yml](../../.github/workflows/backend-ci.yml)) apresentou falha com `Preflight OS bloqueado: ... motivo OS: conteúdo do recibo inconsistente`:

1. Em `10/11/2026` (commit `2f6b3238`, entrega `S04-05`), foram criados simultaneamente a migration `#40` ([20261110010000_os_agregados_atomicos/migration.sql](../../backend/prisma/migrations/20261110010000_os_agregados_atomicos/migration.sql)), o script `os-migration-proof.mjs` e a fixture compartilhada [backend/test/os-sql.fixture.ts](../../backend/test/os-sql.fixture.ts). Naquele corte temporal (`S04-05`), `public.korus_os_conteudo_recibo(os_uuid, 2)` não incluía `terceirizacoes` no JSON da proposta.
2. Em `13/11/2026` (merge commit `a05fb4ba`, entrega `S04-10`), `inserirPropostaSql()` em [os-sql.fixture.ts](../../backend/test/os-sql.fixture.ts#L179) passou a gravar `terceirizacoes: []` incondicionalmente para atender ao schema pós-`S04-10`.
3. Quando `os-migration-proof.mjs` reaplica somente as migrations anteriores a `20261110010000_os_agregados_atomicos` (pré-`S04-10`) e chama `inserirPropostaSql()`, o recibo sintético recebe a chave anacrônica `terceirizacoes: []`, legitimamente rejeitada pelo preflight histórico de `S04-05`.
4. **Impacto no release:** nulo sobre código de produção e sobre a cadeia das **93 migrations** (`prisma migrate deploy` aplica todas as 93 migrations sem erro, e todos os `159` testes de `ordens-servico.persistence.e2e-spec.ts` + `--os-regression-proof` passaram integralmente). Por decisão do responsável nesta `MVP-39`, `backend/test/` foi mantido intocado para não expandir o escopo da branch documental, ficando registrado o ajuste opcional `incluirTerceirizacoes` na fixture de teste para higiene futura.

---

## 3. Manifesto das 93 Migrations, Backup e Restauração Isolada Pós-Sprint 06

### 3.1. Resumo e Checksum SHA-256 do Pacote de Migrations

- **Total de migrations versionadas:** `93` (de `20260924024406_create_empresas_filiais` a `20261223023000_redigir_autorizacao_auditoria`).
- **Cobertura pós-Sprint 06 confirmada:**
  - **Caixa operacional e compensações:** `#41`, `#43`, `#45`, `#47`, `#61`, `#62`, `#79`.
  - **Vendas / PDV / Reservas / Pós-venda / Cliente opcional CPF-CNPJ:** `#66` (`20261212020000_vendas`) a `#77` (`20261217010000_vendas_nomes_responsaveis`).
  - **OS retorno e financeiro em garantia:** `#78` e `#80`.
  - **Fundação Modular (`MOD-01`), White-label, Clientes e Hardening (`MVP-38`):** `#81` a `#93`.
- **SHA-256 agregado do manifesto ordenado das 93 migrations (`<nome>:<sha256>\n`):**
  `48f6f59251d9fee5f4914fc6716800a302f55b816368f0cf491a5abb350c6444`

<details>
<summary><strong>Tabela completa de checksums SHA-256 das 93 migrations (<code>migration.sql</code>)</strong></summary>

| # | Diretório da Migration | Bytes | SHA-256 (`migration.sql`) |
| ---: | --- | ---: | --- |
| 1 | `20260924024406_create_empresas_filiais` | 3.468 | `d008c4b694e37c413c1044194d7f2279cd2dd51358ed0eeea217c70acfff1fef` |
| 2 | `20260924100000_create_identidades_credenciais_vinculos` | 3.805 | `4c38485e3a7a118fd56c1f08ffdb0b7b81d64c018bb43f36c71abc1e1fdde37c` |
| 3 | `20260925100000_enforce_single_active_branch_history` | 299 | `b7e5b65ac1e985d6a2eeaa100dbd3eefc24c8fa782bf7ace7fdcb8f3c75fce75` |
| 4 | `20260926010000_enable_tenant_rls` | 4.306 | `05ac37a2dc3493b4e3fc207dcaeda20fd66d40db40cbae6a060b91f08fa6f79e` |
| 5 | `20260927010000_create_opaque_sessions` | 8.235 | `77cb9e6d70c52d7dbf2e6b092f2ee2c8c1c755f3c9110b71c9f5882816428faa` |
| 6 | `20260927020000_harden_login_credential_revision` | 4.814 | `48135b420e2c1d798415106119f27078cfb1b5be6ff510e44e87597b5238cdbb` |
| 7 | `20260928010000_authorize_profile_branch_context` | 9.900 | `47eced65006825c287edeb18093dae5ea2221f104631e59a90c90a7e49e4531b` |
| 8 | `20260928020000_create_transactional_audit` | 2.725 | `2c187d828664b17f1bcac8460368b6025daa6f3ae40d8e55d593713d43124d92` |
| 9 | `20260930010000_support_system_audit_actor` | 2.287 | `905d9e9862625700982c139f57602c4e6b3751a42ac4dd2a88b45afbc4493261` |
| 10 | `20261007010000_empresas_cadastro_administrativo` | 12.560 | `1ca0c87cf637772641908d976bcff64a21a1002b85cff0af5ee841b6acb314ea` |
| 11 | `20261008010000_enforce_onboarding_cnpj_integrity` | 1.945 | `7e3d26bfabeee8b12489892d9fab8e1dafdbdef9a7d4b87abdd9362e33fed330` |
| 12 | `20261008224029` | 315 | `2614afdb3699654615ed4fb29f014d1f004b6e120b7497ca04337766735252ff` |
| 13 | `20261009010000_admin_empresa_conta_bloqueios` | 3.630 | `8fddab513eac41d221dfd12bb4376d983bfdeddf6af85b7009553f3a90b6a379` |
| 14 | `20261009010000_administradores_convites` | 13.004 | `75450bda97901317afcd6cdb5af55956bfd15f026de516275933b19963109b3e` |
| 15 | `20261009020000_super_admin_dashboard_indicators` | 1.268 | `183befa99b5313a434aad042757e766fde66f89b62920e1424040480d740ae46` |
| 16 | `20261009020000_validar_convite_antes_ativacao` | 1.031 | `130b3a5b57198dbfa7444edc10dc533f555e628719d2862f03950295434f56b9` |
| 17 | `20261010010000_dashboard_convites_pendentes` | 1.368 | `3b15cac31f4ec018a0b4092de914c4837129e1364693c7dc26510771bcad920f` |
| 18 | `20261011010000_order_admin_account_locks` | 1.814 | `271c3cc663a0570eedc543cc62f928c47651c1899d3d19c56a82972dd7bb8696` |
| 19 | `20261014010000_admin_administradores_consulta` | 3.232 | `d71bdf9eb0a53170b0ad3912d7554d706d8c19e70b7acaccd762d69158778241` |
| 20 | `20261015010000_admin_convite_status` | 1.409 | `3427c8d0cfabe9e8cfaf86dde35219db0f32c5b5204fdf7f7ae3983102237cec` |
| 21 | `20261021010000_categorias_por_empresa` | 3.600 | `b6411cc03221f236e893b4fc23001a3b4431c3e5692178bc92b92bc24e2f3a58` |
| 22 | `20261022010000_produtos_por_filial` | 4.128 | `6394a4b959c280a5e4d3a1c7b099dc9d2ec039825edb145db09e4c7f7d56118e` |
| 23 | `20261023010000_unidades_fisicas_imei` | 5.356 | `13e1f6a5e98ee67ddff53d3b49b90334735ea9f79baf986bdcc942e7d4a34a99` |
| 24 | `20261024010000_estoque_saldos_movimentos` | 9.151 | `0137f27ff43657b78ac641d6621a8cfd44440e599e1390d17be8521886d4040d` |
| 25 | `20261024020000_locais_estoque` | 14.599 | `016a005ee698e780456f0a34e09130c4c7358c7b57472452025676461333e8d8` |
| 26 | `20261024030000_integracao_unidades_estoque` | 6.707 | `20325b06e24d75e50c9c92f3ab90d4158d0af7d7ab2d8fb4d7246c91e0e77944` |
| 27 | `20261025010000_nome_responsavel_movimento_local` | 1.089 | `5cc4e3b11503c05a15eb87196bfdfe7c46176d8d9ace89493513551fa81346e8` |
| 28 | `20261025020000_importacoes_produtos` | 1.700 | `8c7716135a7e708d59094cbd6861caafe8f2a419c60118d7a52c533542b8faf3` |
| 29 | `20261026010000_configuracao_smtp` | 3.442 | `2ab1bad4bc286111a46e11051dd0ddea69e8041252d3e6458ac0f6143b6965ff` |
| 30 | `20261028010000_teste_smtp` | 3.841 | `ae2d8386e5b594a79863fead2e9f4d763223669a3287adc49280921f77c5d971` |
| 31 | `20261104010000_nome_responsavel_movimento_estoque` | 1.102 | `715fe47ea888216af92409b803f2f2c523c922f2b4ecb349bb11ea2d9e6fcb73` |
| 32 | `20261105010000_usuarios_operacionais` | 18.364 | `b5cceba9ef8fd2f26ffa1be8a9ad91a2fc9f97c0b5a45c78e5500361415b45f7` |
| 33 | `20261108010000_bloqueio_operacional_por_empresa` | 3.827 | `5d294c1d0177c727865155ded22cca8761846ea2414a9edf6354ed9914f14add` |
| 34 | `20261108010000_ordens_servico_nucleo` | 27.020 | `ce823c64c27312cef7154724731f6432ead9c2e2dbac0fd78bc351db289c9295` |
| 35 | `20261108020000_historico_bloqueios_operacionais` | 3.367 | `66eb4f5dad92c13a60276e1f6a1f56fd49ae4d3c06b432a2d01916649d03c805` |
| 36 | `20261109010000_os_autorizacao_versao_vigente` | 5.535 | `f74c22745aa460e6fe72f4f0e9d52e721f80ad78000475679bdd201ad1de11a9` |
| 37 | `20261109010000_recuperacao_senha` | 12.264 | `bbe0e0ffe63a0fb12e0b4e667a54c9ef919034ffd9bbff5c9ca45f3888d402c1` |
| 38 | `20261109020000_empresa_dashboard_consolidado` | 2.827 | `c98fe1c6ff5d1afaefff31139da7b007d198090471c9b44c26bed736db322f5a` |
| 39 | `20261109020000_os_runtime_transicoes_itens_imutaveis` | 9.988 | `8a06fdfe9f3bda58e540e49fd827c70e22f032902b28ce2a9ebb871991d9ca6b` |
| 40 | `20261110010000_os_agregados_atomicos` | 18.053 | `291fed88fb28f7c93596e5e0101addce8e174f2af5892fb7964cbc763b2345e3` |
| 41 | `20261111010000_caixa_operacional` | 40.155 | `8e241e2bcc7a7dd1f8657ebc79ea22e70c7c1429e8027f75e787dcd3a606d85f` |
| 42 | `20261111010000_os_select_consolidado` | 8.431 | `0d02f668475c7e257b5b9b21d631988995166a2572f7b96ef36d7b24b109bdb0` |
| 43 | `20261112010000_caixa_fechamento_cronologia` | 1.651 | `e02515f18287f03e34701c2bdc1f38e0a2f875b4220a28a925cca17c1169a5df` |
| 44 | `20261112010000_os_versoes_decisoes_links` | 48.901 | `c624b4cef8d8fd6391572ac4f801468222f6a2fb5103df7788397c39fe51ef48` |
| 45 | `20261113010000_caixa_comando_pagamento_os` | 142 | `c424731d8b56b794cd35a3d3114427d81611832e19c86cc74ce99b07d96fbda9` |
| 46 | `20261113010000_os_tecnico_terceirizacao` | 33.563 | `df4607a624657273f85d0c16102a8b6adaf17933e39f18a2c6e94035d8cec550` |
| 47 | `20261113020000_os_pagamentos_caixa` | 26.366 | `f39717741149414f23b8d486ab2503fd2ccca58fd149d77ced09c5cd4e8f9e51` |
| 48 | `20261113030000_os_tecnico_transferencia` | 613 | `23b6b198180860b2930bc4286e164d5cc6ba95627dccc9cad6b01f24a1fe018e` |
| 49 | `20261113040000_os_custodia_consolidado` | 1.385 | `7dbfbc1c9315e827a56bbeabd9908397447156ebf88352b742001b5ab3b4b3e6` |
| 50 | `20261113050000_os_proposta_operacional_conferencia` | 8.903 | `e43599f0affc06e79a7cd6b502b071873c239f4fb8a29d72bc083cbb38a62ac9` |
| 51 | `20261113060000_os_terceirizacao_autorizada` | 10.394 | `fb0a6a60967b43f38c8ec2a9a57778b02f0f46f72a7297d370aa0a4d133c30e1` |
| 52 | `20261114010000_os_pecas_utilizadas` | 13.877 | `3e1ed4eb888fe5db6b75ae755879a685ae677c40f72cb78ed8b61f6ed3d7217f` |
| 53 | `20261114020000_os_pecas_correcoes` | 18.560 | `b28afd4acf420e32fc345612f6bc48a83aece7df782e6257b860e5128347b5d9` |
| 54 | `20261114030000_os_pecas_guarda_devolucao` | 5.739 | `7dfdf03ac5b5ba3ecb3ac2fab57ee11d04f83152b29d0cde8718125f374f5d18` |
| 55 | `20261114040000_os_pecas_tecnico_atribuido` | 1.833 | `21e89d71e2d022a8382a69ea343cba3361f02636ef1879ab2bfb44ba4ae7f523` |
| 56 | `20261114050000_os_conclusao_retirada_garantia` | 41.225 | `516478fb45c0265a4fee71b5d80d18a01b7acc54640c552fd47d757d93e22784` |
| 57 | `20261117010000_nome_usuario_sessao` | 888 | `3043aa8178e97744b4cb650dea7c82289d328af8de3f146bbe913797e8685f76` |
| 58 | `20261118010000_minha_conta` | 11.493 | `0fd1a991fd624deb208ffb4e9e067bb3b7046443c214fadd1c91a914ea6f5a6c` |
| 59 | `20261203010000_os_anexos` | 5.892 | `9b164832f96bb4292025036e5fd6a679e22c28878c8ac58fa9bbac9f8cdcd62a` |
| 60 | `20261205010000_os_anexos_correcoes` | 10.208 | `7f6c1d8f39ec10e4fd724b9e8dce5113f4d0f3a9eeac0b36d5f0064b9bca1d20` |
| 61 | `20261208010000_caixa_nomes_responsaveis` | 1.545 | `fa55acfbcc2192be85edb8e2062b7c574e989479670ee41c49f7ca7fadbea9d6` |
| 62 | `20261210010000_caixa_nomes_abertura_fechamento` | 1.542 | `ed2e5044fa3d79ed1ac4b8871b13eaa363e5a959583c4e60912b2932a199bbb0` |
| 63 | `20261211010000_login_rate_limit` | 11.944 | `82befc645f7be1c2cfbcf41f6678ef3b7eedb50f43535564e908cc28223cb710` |
| 64 | `20261211020000_login_purge_continuation` | 3.515 | `2336a106b39efc9ef6d42df5929d1c926853dc295274f7346dd0765a95ce6ac6` |
| 65 | `20261212010000_audit_privacy` | 10.927 | `a38ac5b575cd87dd03aabf9d28de2aab1ac46ba4e40735b34bf90655d22a8f63` |
| 66 | `20261212020000_vendas` | 13.187 | `906b6d10c3c957db100e804c958d8fa78b45126aa551c29158d80dc2d234a057` |
| 67 | `20261213010000_reservas_venda` | 16.715 | `db4a0ed03180c384d7207ab35b407382ca67e95c05775ee0809b72c892f5262d` |
| 68 | `20261214010000_comercial_venda` | 17.779 | `32fedfce086941054f19c78b733fd4530333e56603064d35cb530bf97ea2bca8` |
| 69 | `20261215010000_pagamento_venda` | 205 | `7c6273adc668bc2e120795d178bab976729e1d5b0de0ef8a61564c0f55b42541` |
| 70 | `20261215020000_conclusao_venda` | 40.883 | `cc603b7c7b1fdc227a9be30309cffb099cb3e8c85680cec2dc3e5844688a61a6` |
| 71 | `20261215030000_estorno_venda` | 201 | `a1aef0d4e5a917e7caaa7d4a8c171de53bc818e7427f6fd6b44266e0157ad301` |
| 72 | `20261215040000_pos_venda` | 39.654 | `5f140c2c6a32bab7e3475d29bce5b862b50572b27ef7283da8bbbd8d94fc3a9a` |
| 73 | `20261215050000_pos_venda_reposicao` | 11.740 | `40c3ee3c2c8c1b3515550450051bce0ea325e1f91d6715055aa0f890f4253d47` |
| 74 | `20261215060000_pos_venda_privacidade_recibos` | 10.314 | `d0b58c4e9d01b3266bfa7f8eb5d7c197170cc2b41f0ed8c8654cebb67f950074` |
| 75 | `20261216010000_identificacao_opcional_venda` | 1.976 | `34823f4b576d871dd94d3378724ca2b43910082cec6093de93e4eb7a18300c8c` |
| 76 | `20261216020000_integrar_pos_venda_identificacao_opcional` | 1.293 | `4e86d76d09a58ea7c9d282ecbccba00e4a37dbce5b5e77444f7417eb2dacc21c` |
| 77 | `20261217010000_vendas_nomes_responsaveis` | 1.592 | `9f76a60706c574407fc286680a70a9bb2175a53c56515cc2504e0d84639550a6` |
| 78 | `20261217020000_os_retorno_garantia` | 9.840 | `aa60d1f7733fdf6f993fc3b785e663a4f731627ac336b48a5cea3db265f1566f` |
| 79 | `20261217030000_caixa_tipos_compensacao_os` | 260 | `b1ee34b2a0e1fe7da8cadd830fd794996910c3669ad2d72df2464cdc64974b82` |
| 80 | `20261217040000_os_financeiro_garantia` | 61.966 | `2ade01ccf4919fb27f087523070ba688e71a12480074c44c77b300ced2116260` |
| 81 | `20261221010000_fundacao_modular` | 13.994 | `cf5ed1dcde5b3fbf113172d90964b3a1d85fa95a6f3ecef980d02691085d2230` |
| 82 | `20261222010000_white_label_administrativo` | 6.894 | `3bd5d0309d1733ece096414bf584aa0dbd0638d63cd0d9eb186d051d29adf82f` |
| 83 | `20261222020000_fotografia_modular_sessao` | 12.933 | `543778d0b8e36800aa2cda99157382833c87c2aab84c965461f0abc8d46110f7` |
| 84 | `20261222020000_white_label_publicado` | 3.640 | `93a9a4a1011af0f7488e710a54872dfe8905a1857ff540d4a4be237b7d45c896` |
| 85 | `20261222030000_enforcement_operacional_os` | 2.835 | `0b8641e8b8178dd6b7a7acb02b588eee8e891eab86ac9907d0b5dc88798b4725` |
| 86 | `20261222030000_white_label_leitura_proposta` | 2.581 | `3a376d19f2802c8282de480c023ac6b3bd3951c78304e4815eef593404f43d00` |
| 87 | `20261222040000_modulos_justificativa_opcional` | 4.201 | `70f0da9ad044845a124bb9eeaa9a20611a45fdaac1c0a51538abad10b7797d95` |
| 88 | `20261222050000_white_label_modular_proposta` | 2.187 | `329b202b7719d51cfa6ddc3744aa2b0a94b61236b52c947a8cc3b3d7d26d64fe` |
| 89 | `20261223010000_cadastro_clientes` | 6.725 | `71fbb503b425bd07408e0693a0d5e696a4b29607b3dee3972d56d39125c2e267` |
| 90 | `20261223020000_isolar_referencia_estoque_os` | 4.706 | `45555631987e2a14d2b35e7f2fe27af24c3db9db422a0ceec155d7f8f955fc72` |
| 91 | `20261223021000_revogar_grants_credenciais` | 187 | `38f0b889bfeb7d19220ea121bee91e9fc9e206be930787984dda4994048c7bec` |
| 92 | `20261223022000_revogar_sessoes_email` | 460 | `d1629187cf7db50e2a7380ea5471a1ef1d0362b5b24bd1f227d3b00bd4610c80` |
| 93 | `20261223023000_redigir_autorizacao_auditoria` | 1.171 | `b26f774aabbdde306b9090ecb068d8e2c28244f9b0221d1bb13fc281487099bf` |

</details>

### 3.2. Ensaio de Aplicação (`korus-migrator:ci`), `pg_dump` e `pg_restore` Isolado

Procedimento executado em ambiente Docker isolado (sufixo efêmero `70046a14fd`), sem tocar volumes locais de desenvolvimento e sem dados reais de clientes:

1. Inicialização de container PostgreSQL 18 de origem (`korus-mvp39-pg-src-70046a14fd`) com [10-korus-roles.sh](../../docker/postgres/init/10-korus-roles.sh) e execução idempotente dupla de [provision-vendas-expiracao-role.sql](../../docker/postgres/provision-vendas-expiracao-role.sql).
2. Aplicação integral das **93 migrations** utilizando a imagem `korus-migrator:ci` (`sha256:25cc9c08bf73f0e8f1a61b1c317b95832e7c84623d4beb24ff22ec4e5a629ab4`) com a credencial `korus_migrator` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`).
3. População de massa sintética multi-tenant representativa via API HTTP (`backend/dist/main.js` sob `korus_runtime`), cobrindo Super Admin, 3 empresas (2 ativas + 1 bloqueada, incluindo filial inativa na Empresa A para teste de exclusão), catálogo (`QUANTIDADE` e `UNIDADES`/IMEI Luhn), locais, reconciliação `RC-01`, clientes (CPF e CNPJ), caixas (aberto e fechado com divergências), vendas (mista com troco, desconto aprovado em fila, devolução parcial + inspeção `APTO_REVENDA` e reserva ativa) e OS (diagnóstico, proposta, autorização presencial, técnico, consumo/estorno/conferência de peça, sinal+saldo em caixa, conclusão e retirada com garantia).
4. Extração de backup lógico `pg_dump -Fc` e metadados de roles `pg_dumpall --roles-only --no-role-passwords`, conferência do TOC (`pg_restore --list`) e cálculo de SHA-256.
5. Restauração em **segunda instância PostgreSQL 18 limpa e isolada** (`korus-mvp39-pg-dst-70046a14fd`) via `pg_restore --single-transaction --exit-on-error`, comparação integral em transação `REPEATABLE READ READ ONLY` e conexão real do backend compilado ao banco restaurado para validar paridade de leitura HTTP pós-restore.

Comandos de backup e restore exercitados:

```bash
# 1. Backup custom format (-Fc) e roles globais sem hashes de senha
docker exec korus-mvp39-pg-src-70046a14fd pg_dump -Fc -U korus_test_admin -d korus_mvp39_70046a14fd > korus-mvp39-70046a14fd.dump
docker exec korus-mvp39-pg-src-70046a14fd pg_dumpall --roles-only --no-role-passwords -U korus_test_admin > korus-mvp39-roles-70046a14fd.sql

# 2. Inspeção do TOC do arquivo custom
docker exec -i korus-mvp39-pg-src-70046a14fd pg_restore --list < korus-mvp39-70046a14fd.dump

# 3. Provisionamento idempotente de roles no cluster destino limpo + restauração transacional atômica
docker exec -i korus-mvp39-pg-dst-70046a14fd pg_restore --single-transaction --exit-on-error -U korus_test_admin -d korus_mvp39_70046a14fd < korus-mvp39-70046a14fd.dump
```

| Métrica / Verificação do Ciclo Backup + Restore | Resultado Observado | Classificação |
| --- | --- | --- |
| Aplicação das 93 migrations via `korus-migrator:ci` | `1.909 ms`, `exitCode = 0`, `93/93` migrations aplicadas sem rollback | **Aprovada** |
| Arquivo `pg_dump -Fc` (tamanho, TOC e SHA-256) | `1.120.271` bytes (`1,07 MiB`), `1.598` entradas no TOC, SHA-256 `1ae3044b3f8af196bf82c1fb61e936036f81992b7dbd9b44e568c025c8853984` | **Aprovada** |
| Arquivo `pg_dumpall --roles-only --no-role-passwords` | `1.272` bytes, SHA-256 `875c162cd8f422c413a7eb72e472dc29bc11e2827aaa43a6a8ba0c71a70916b0` | **Aprovada** |
| Restauração `pg_restore --single-transaction --exit-on-error` | Concluída atomicamente em `419 ms` no segundo PostgreSQL 18 isolado (`exitCode = 0`) | **Aprovada** |
| Paridade de contagens e hash SHA-256 JSON canônico de todas as tabelas `public` (Origem × Restaurado) | `72/72` tabelas com `100%` de paridade exata de linhas e SHA-256 (`59` tabelas populadas, `428` linhas totais restauradas) | **Aprovada** |
| Paridade do catálogo (`tables`, `columns`, `constraints`, `indexes`, `policies`, `triggers`, `functions`) e `0` índices inválidos | `72` tabelas, `748` colunas, `1.177` constraints, `264` índices, `219` policies RLS, `129` triggers, `202` funções e `0` índices inválidos (`indisvalid = false` ou `indisready = false`) | **Aprovada** |
| `_prisma_migrations` pós-restore (`93` finalizadas, `0` falhas/rollbacks) | `93` registros com `finished_at IS NOT NULL`, `rolled_back_at IS NULL` e checksums idênticos à origem | **Aprovada** |
| RLS `ENABLE` + `FORCE` em todas as tabelas de domínio/tenant | `70/72` tabelas com `relrowsecurity = true` e `relforcerowsecurity = true`; únicas exceções globais: `_prisma_migrations` e `modulos_catalogo` (ambas com `SELECT = false` para `korus_runtime`) | **Aprovada** |
| Auditoria de roles (`NOBYPASSRLS`, `NOSUPERUSER`, `korus_runtime` sem `SELECT`/`UPDATE`/`DELETE`/`TRUNCATE` em `eventos_auditoria` e sem acesso a `usuario_credenciais`) | `korus_migrator`, `korus_runtime`, `korus_vendas_expiracao` (`NOLOGIN`) e `korus_vendas_expiracao_login` com `rolsuper=false`, `rolbypassrls=false`, `rolcreaterole=false`, `rolcreatedb=false`, `rolinherit=false`; `eventos_auditoria` estritamente `INSERT`-only e `usuario_credenciais` totalmente vedada ao runtime | **Aprovada** |
| Varredura anti-join de 100% das FKs (incluindo compostas e `NOT VALID` legadas) | `175` chaves estrangeiras verificadas por anti-join SQL (`NOT EXISTS`) → **`0` linhas órfãs** | **Aprovada** |
| Prova funcional de leitura RLS e HTTP pós-restore sob `korus_runtime` | Sem contexto: `public.empresas` falha fechada com `SQLSTATE 42704` e `public.vendas` retorna `0` linhas; com contexto de filial da Empresa A: retorna exatamente as `3` vendas da Empresa A; API HTTP conectada ao banco restaurado reproduz integralmente `GET /super-admin/dashboard` e `GET .../caixas/:id` usando os cookies de sessão restaurados | **Aprovada** |
| Limpeza de containers, volumes e redes descartáveis | `0` containers, `0` volumes e `0` redes descartáveis (`korus-mvp39-*` / `korus-issue7-*`) remanescentes em `docker ps -a`, `docker volume ls` e `docker network ls` | **Aprovada** |

> **Nota sobre constraints `NOT VALID` legadas preservadas:** conforme já rastreado em [mvp-15-validacao-final.md](mvp-15-validacao-final.md#L244-L259) e [backend/src/ordens-servico/CONTRATOS.md](../../backend/src/ordens-servico/CONTRATOS.md#L444-L462), a FK histórica `os_custodia_proposta_fkey` (junto às checks legadas de custódia) permanece com `convalidated = false` por decisão arquitetural para não fabricar consentimento retroativo em linhas `NULL` legadas, validando rigorosamente novas escritas e apresentando `0` órfãos na varredura anti-join.

---

## 4. Reconciliação de Indicadores e Totais Operacionais (`API HTTP × SQL Direto`)

Novos dashboards ampliados (`MVP-36` / `#106`) não integram o gate de lançamento. Os dois dashboards existentes e todos os totalizadores operacionais de **Vendas, Estoque/Locais/Reservas/Unidades, OS e Caixa** foram confrontados contra consultas SQL independentes sobre a massa sintética multi-tenant antes do backup:

| Módulo / Indicador | Fonte na Aplicação | Valor Retornado pela API HTTP | Valor Apurado por SQL Direto | Paridade |
| --- | --- | --- | --- | --- |
| **Super Admin Dashboard** (`GET /super-admin/dashboard`) | `korus_admin_dashboard_indicadores()` | `empresasCadastradas: 3`, `empresasAtivas: 2`, `empresasBloqueadas: 1`, `filiaisAtivas: 3`, `usuariosHabilitados: 4`, `convitesPendentes: 1` | `empresasCadastradas: 3`, `empresasAtivas: 2`, `empresasBloqueadas: 1`, `filiaisAtivas: 3`, `usuariosHabilitados: 4`, `convitesPendentes: 1` | **100% (`Aprovada`)** |
| **Empresa Dashboard — Aurora** (`GET /empresas/:id/dashboard?dias=7` e filial ativa, excluindo produto da filial inativa) | `PrismaEmpresaDashboardRepository` | `filiaisAtivas: 1`, `produtosAtivos: 3` (exclui o 4º produto inserido na filial inativa), `movimentos: 10`, `unidadesDisponiveisLoja: 12` | `filiaisAtivas: 1`, `produtosAtivos: 3`, `movimentos: 10`, `unidadesDisponiveisLoja: 12` | **100% (`Aprovada`)** |
| **Estoque, Locais, Reservas e Unidades** (`fisico = disponivel + reservado = SUM(saldos_locais) = ledger`) | `PrismaEstoqueRepository` / `PrismaLocaisRepository` | **Capinha (`QUANTIDADE`):** `disp=7, res=2, fis=9`; **Smartphone (`UNIDADES`):** `disp=1, res=0, fis=1, unidadesLoja=1`; **Tela OLED (`QUANTIDADE`):** `disp=4, res=0, fis=4` | `soma_locais = 9 / 1 / 4`; `reservas_ativas = 2 / 0 / 0`; `saldo_ledger = 9 / 1 / 4`; `unidades_em_loja = 0 / 1 / 0` | **100% (`Aprovada`)** |
| **Vendas e Pós-venda (Empresa A)** (`totalLiquido`, rateio de itens, `troco`, `estornos_venda` e remanescente) | `PrismaVendasRepository` / `PrismaPosVenda` | **Venda 1 (`DEVOLVIDA_PARCIAL`):** `totalLiquido=149.70`, `recebido=110.00`, `troco=10.00`, `estornado=49.90`, `remanescente=99.80`; **Venda 2 (`CONCLUIDA`, desc. 10% aprovado):** `totalLiquido=1080.00`, `estornado=0.00`; **Venda 3 (`EM_ANDAMENTO`):** reserva ativa de `2` un. | `soma_itens_liquido = 149.70 / 1080.00 / 0.00`; `soma_pagamentos_originais = 149.70 / 1080.00 / 0.00`; `soma_estornos = 49.90 / 0.00 / 0.00` | **100% (`Aprovada`)** |
| **Ordens de Serviço (Empresa A)** (`valorTotal`, `totalPago`, `saldoRestante` e resumo de peças) | `PrismaOrdensServicoRepository` | `situacao=ENCERRADA`, `motivoEncerramento=REPARO_REALIZADO`, `valorTotal=350.00`, `totalPago=350.00`, `saldoRestante=0.00`; peças: `utilizada=2, estornada=1, aplicada=1, devolvida=1, inapta=0, pendente=0` | Proposta vigente `350.00`; `SUM(PAGAMENTO_OS)=350.00`; `pecas_utilizadas=2`, `pecas_estornadas=1`, `conferencias_aptas=1` | **100% (`Aprovada`)** |
| **Caixa 1 e Fechamento (Empresa A)** (`vendasLiquidas` separadas de `PAGAMENTO_OS`, e `esperado/contado/diferenca` nos 4 meios) | `PrismaCaixaRepository` | `estado=FECHADO`, `fundoInicial=100.00`, `vendasLiquidas=1179.80` (`149.70 - 49.90 + 1080.00`), `9` movimentos; `DINHEIRO`: esp `270.10` / cont `270.05` / dif `-0.05`; `PIX`: esp `249.70` / cont `249.80` / dif `0.10`; `CARTAO_DEBITO`: `480.00` (`0.00`); `CARTAO_CREDITO`: `600.00` (`0.00`) | `vendas_liquidas = 1179.80`, `os_liquidas = 350.00` (segregadas), `total_movimentos = 9`, `esperado` idêntico nos 4 meios (`100 + 100 - 49.90 + 150 - 30 = 270.10` em espécie; `49.70 + 200 = 249.70` em PIX) | **100% (`Aprovada`)** |
| **Isolamento Multi-tenant** (Empresa A × Empresa B) | Guards + `AuthorizedTenantTransactionExecutor` + RLS | Empresa A vê apenas suas `3` vendas; Empresa B vê apenas sua `1` venda (`R$ 70,00` PIX); Admin A acessando Caixa de B recebe **`HTTP 403`** | Contagens particionadas por `empresa_id`: `3` vendas em A e `1` venda em B, zero cruzamento | **100% (`Aprovada`)** |

---

## 5. Observabilidade Ativa e Redação de Segredos/PII

### 5.1. Controles existentes e limites declarados

1. **Liveness HTTP (`GET /health`):** implementado em [health.controller.ts](../../backend/src/health.controller.ts) e utilizado pelo `healthcheck` do container `api` em [deploy/production/compose.yaml](../../deploy/production/compose.yaml#L82-L87) e pelo script [deploy/production/deploy.sh](../../deploy/production/deploy.sh#L52-L58). Retorna `200 {"status":"ok"}` e comprova atendimento HTTP do processo Fastify, **sem consultar o PostgreSQL** (a readiness profunda de banco prevista na `MVP-14`/`#82` permanece adiada conforme decisão registrada na Seção 1.2).
2. **Falha fechada na autenticação (`LOGIN-RL-01-R07`):** quando o PostgreSQL está inacessível ou não é possível persistir a admissão do rate limit, `POST /auth/login` recusa autenticar e responde `503` com `Retry-After: 30`, `Cache-Control: no-store` e envelope neutro `{ statusCode, code, message, requestId }`. De modo análogo, `GET /auth/session` falha fechada com `503` (`Autenticação indisponível. Tente novamente.`).
3. **Correlação por `requestId` e sanitização de erros internos:** [application-exception.filter.ts](../../backend/src/common/errors/application-exception.filter.ts) gera/preserva `requestId`, aplica `Cache-Control: no-store` nas superfícies sensíveis e emite evento estruturado `http_request_failed` contendo apenas `{ event, requestId, operation, method, statusCode, result, exceptionType }`, removendo mensagens inteiras de exceções Prisma/SQL e mantendo no `trace` somente coordenadas `arquivo:linha:coluna`.
4. **Telemetria técnica agregada de login (`LOGIN-RL-01-R09`):** [login-telemetry.ts](../../backend/src/auth/login-telemetry.ts) acumula contadores de baixa cardinalidade (`admitted`, `success`, `failure`, `limited`, `unavailable`, `origin_failure`, `latency`, `purge_failure`) e executa expurgo horário (`korus_login_expurgar`) em `public.login_telemetria`, sem armazenar e-mail, IP, token ou `requestId`.

### 5.2. Evidência experimental coletada na Fase 3

| Verificação de Observabilidade | Evidência Observada | Classificação |
| --- | --- | --- |
| `GET /health` em execução normal e com banco indisponível (`docker stop`) | Respondeu `HTTP 200 {"status":"ok"}` em ambos os estados (confirma comportamento puro de liveness HTTP sem probe SQL) | **Aprovada** |
| `POST /auth/login` e `GET /auth/session` com banco indisponível (`docker stop`) | `POST /auth/login` → `HTTP 503`, `Retry-After: 30`, `Cache-Control: no-store`, `requestId: "req-5"`; `GET /auth/session` → `HTTP 503`, `requestId: "req-6"`; rejeição BFF com segredo inválido → `HTTP 403`; credencial incorreta → `HTTP 401` | **Aprovada** |
| Falha interna não tratada com banco indisponível (`GET /publico/ordens-servico/proposta`) | Respondeu `HTTP 500` com `{ statusCode: 500, code: "INTERNAL", requestId: "req-7" }` e emitiu log estruturado `http_request_failed` correlacionado por `"req-7"`, sem expor SQL, URL de banco ou o token `x-os-token` | **Aprovada** |
| Expurgo coordenado e telemetria `storage` em `public.login_telemetria` | `korus_login_expurgar(500)` persistiu `evento = 'storage'` (`quantidade = 1`, bytes e linhas estimadas) em `public.login_telemetria` (restaurado intacto no `pg_restore`) e emitiu `login_rate_limit_storage` + `login_rate_limit_purge_cycle` | **Aprovada** |
| Flush periódico de contadores de eventos da `LoginTelemetry` (`metrics()`) | Ao disparar o timer de `60s`, o processo permaneceu estável e emitiu o aviso estruturado `{ "event": "login_telemetry_unavailable" }`, mas **não persistiu** os contadores `admitted`/`success`/`failure`/`latency` devido a bug não bloqueante em `PrismaLoginRateLimitRepository.metrics()` (Seção 5.3) | **Reprovada parcialmente** *(achado real não bloqueante documentado na Seção 5.3)* |
| Varredura de `stdout`/`stderr` contra vazamento de segredos e PII | `18/18` valores sensíveis auditados (`0` vazamentos): senhas válidas/inválidas, senhas de roles PostgreSQL, `HMAC_SECRET`, `BFF_SECRET`, `SMTP_ENCRYPTION_KEY`, `3` cookies `korus_session`, token `x-os-token`, `2` CPFs e `3` IMEIs | **Aprovada** |

### 5.3. Achado real de observabilidade diagnosticado na `MVP-39` (`LoginTelemetry.metrics`)

O ensaio da Fase 3 identificou um defeito real, não bloqueante para segurança/operação comercial, na persistência dos contadores agregados de eventos de login em [backend/src/auth/prisma-login-rate-limit.repository.ts](../../backend/src/auth/prisma-login-rate-limit.repository.ts#L53-L60):

- **Causa-raiz:** `PrismaLoginRateLimitRepository.metrics()` executa `await tx.$queryRaw\`SELECT public.korus_login_telemetria(${JSON.stringify(values)}::jsonb)\`` sem cast `::TEXT` nem `$executeRaw`. Como `public.korus_login_telemetria(JSONB)` retorna `VOID` (OID PostgreSQL `2278`), o driver `@prisma/adapter-pg` (`7.10.1`) lança `Unsupported column type void` ao desserializar o resultado, revertendo a transação (`$transaction`). Em seguida, `LoginTelemetry.flush()` captura o erro de forma segura, registra `{ event: 'login_telemetry_unavailable' }` a cada `60s` e reacumula as 8 chaves fixas em memória. Adicionalmente, no encerramento por `SIGTERM`, `PrismaService.onModuleDestroy()` desconecta o pool antes do `onModuleDestroy()` de `LoginTelemetry`.
- **Por que não afeta autenticação nem rate limit:** `korus_login_admitir` (`RETURNS TABLE`), `korus_auth_login_limitado` (`RETURNS TABLE`) e `korus_login_expurgar` (`RETURNS JSONB`) não retornam `VOID` e funcionam integralmente, conforme comprovado pela suíte `login-rate-limit.persistence.e2e-spec.ts` e pelo próprio ensaio da Fase 3.
- **Encaminhamento aprovado:** manter o código de produção inalterado nesta branch estrita de prontidão (`MVP-39`) e endereçar em issue/PR cirúrgico próprio a troca para `$executeRaw` ou cast `::TEXT` em `prisma-login-rate-limit.repository.ts:57`, acompanhada de asserção explícita de linhas persistidas em `login-rate-limit.persistence.e2e-spec.ts`.

---

## 6. Quadro Normativo Consolidado e Inventário de Contratos HTTP

### 6.1. Situação das Pendências e Decisões Normativas (`P-01` a `P-11` e `MOD-01`)

| ID | Tema normativo | Situação no SHA `2bfc37d` | Tratamento para o Release / Gate `MVP-40` |
| --- | --- | --- | --- |
| **`P-01` / `DC-08`** | Política de retenção, privacidade, minimização e imutabilidade da auditoria (`AUD-01`–`AUD-06`) | **Aprovada funcionalmente e implementada tecnicamente** (`MVP-10` `#78` + `MVP-38` `#108`). **Validação jurídica/LGPD pendente.** | Controles técnicos comprovados (minimização, redação de tokens, imutabilidade `INSERT`-only, segregação comercial antes da contagem). **Condicionante pré-produção aberta:** validação jurídica/privacidade, retenção temporal real de 30 dias de logs na infraestrutura e procedimento autorizado de término/anonimização (`CA-94`; no PR `#155`, governança documental LGPD foi classificada como não bloqueante para o piloto controlado, sem encerrar `P-01` no catálogo). |
| **`P-02` / `DC-02`** | Fórmula proporcional do primeiro ciclo, arredondamento proporcional e cálculo SaaS | **ADIADA — NÃO RESOLVIDA** | **Registrada explicitamente como adiada, não resolvida.** Issues `#77`, `#103` e `#104` encerradas como `NOT_PLANNED` no replanejamento `#111`; gestão comercial SaaS ocorre fora do ERP neste lançamento. |
| **`P-03`** | Correspondência e deduplicação de produtos independentes em transferências entre filiais | **ADIADA — NÃO RESOLVIDA** | **Registrada explicitamente como adiada, não resolvida.** Issues `#74`, `#80`, `#83`, `#96`–`#98` encerradas como `NOT_PLANNED` no recorte de operação de uma loja por empresa (`#111`). |
| **`P-04` / `DC-05`** | Máquina de estados de Vendas e Caixa (`VND-01`–`VND-09`, cliente opcional CPF/CNPJ rev. 1.9) | **Resolvida documentalmente e implementada** (`#69`, `#84`–`#92`) | Comprovada pelas suítes de persistência/interação e pela reconciliação financeira e de reservas na Seção 4. Rota consolidada multi-filial `GET /empresas/:empresaId/vendas` permanece adiada pelo recorte de loja única (inclusive vedada na policy RLS de `public.vendas` para escopo `READ_ONLY`). |
| **`P-05` / `DC-06`** | Máquina de estados de OS, versões, peças e retorno/financeiro em garantia (`S04-01`, `D13`, `#75`, `#94`, `#95`) | **Resolvida documentalmente e implementada no recorte de lançamento** | Comprovada pela suíte de OS e reconciliação na Seção 4. Anexos privados (`DC-11` / `#66`) permanecem **desabilitados em produção** (`OS_ATTACHMENTS_ENABLED="false"` em [deploy/production/compose.yaml](../../deploy/production/compose.yaml#L53)); catálogo padronizado de checklist (`#65`) e UI de gestão de links (`#93`) permanecem adiados. |
| **`P-06` / `DC-07`** | Rate limit de login (`LOGIN-RL-01`) e parâmetros de segurança/topologia | **Parcialmente resolvida documentalmente; implementada em código/banco** (`#71`, `#108`) | Contadores atômicos, `HMAC-SHA256`, falha fechada `503`, `LOGIN_RATE_LIMIT_ENABLED=true` obrigatório fora de loopback dev e hardening HTTP/BFF comprovados localmente. **Condicionante aberta pré-cliente:** validação ao vivo da cadeia `Vercel → HTTPS/Nginx → Fastify` na topologia final. |
| **`P-07` / `DC-04`** | Matriz de campos cadastrais editáveis por perfil e raiz de CNPJ | **Resolvida e implementada** | Coberta nas suítes de `empresas`, `empresas-administrativas` e `authorization`. |
| **`P-08` / `DC-01`** | Identidade UUID de unidade física e unicidade global/Luhn de IMEI | **Resolvida e implementada** (`#53`) | Coberta em `unidades-fisicas` e reconciliada na Seção 4. |
| **`P-09` e `P-10`** | Revisão editorial um-a-um da matriz RF → RN/RNF/CA e texto reconstruído | **Abertas nos marcos editoriais** | Não bloqueiam o lançamento operacional de loja única. |
| **`P-11` / `DC-10`** | Locais físicos (`LF-01`) e reconciliação explícita `RC-01` | **Resolvida e implementada** (`#62`, `#55`, `#57`) | Coberta em `estoque` e exercitada na Seção 4. |
| **`MOD-01`** | Fundação Modular por empresa, fotografia na sessão e cadastro autônomo de Clientes (`#137`–`#139`) | **Aprovada funcionalmente e implementada** (`#138`, `#139`) | Coberta em `modulos-empresa`, `fotografia-modular` e `clientes`. Módulos futuros (`ORCAMENTOS`, `ENCOMENDAS`, `ENTREGAS`, `FISCAL`) e `WHITE_LABEL` permanecem `disponivel = false` em `modulos_catalogo`; pendências da piloto de móveis (`MOV-P01`–`MOV-P07`) seguem nas issues `#140`–`#142`. |

### 6.2. Inventário de Contratos HTTP Atualizado (30 Controllers · 155 Rotas Únicas)

O inventário estático oficial foi higienizado nesta branch ([Korus.postman_collection.json](../../postman/Korus.postman_collection.json) e [postman/COBERTURA.md](../../postman/COBERTURA.md)) para corrigir quatro rótulos descritivos legados (`Buscar cliente por CPF ou CNPJ`, `Listar filiais ativas`, `Consultar configuração SMTP` e `Solicitar recuperação de senha`) e validado por `node postman/validate-collection.cjs`:

- **Resultado do validador:** `Aprovado: 30 controllers, 155 rotas únicas, 172 requisições, 9 exemplos, 52 variáveis.`
- **Distribuição completa por controller registrado no `AppModule`:**

| Domínio / Grupo | Controllers (`30`) | Rotas únicas (`155`) |
| --- | --- | ---: |
| Infraestrutura e raiz | `AppController` (1), `HealthController` (1) | 2 |
| Autenticação, ativação, recuperação e Minha Conta | `AuthController` (3), `AtivacaoAdministradorController` (2), `RecuperacaoController` (2), `ContaController` (5) | 12 |
| Super Admin (dashboard, empresas, módulos, contas, admins, SMTP e White-label) | `SuperAdminDashboardController` (1), `EmpresasAdministrativasController` (8), `ContasAdministrativasController` (2), `AdministradoresController` (5), `SmtpConfigurationController` (3), `WhiteLabelController` (6) | 25 |
| Contexto empresarial, dashboard, filiais, operacionais e tema publicado | `FilialContextController` (2), `EmpresaDashboardController` (1), `EmpresaDashboardConsolidadoController` (1), `OperacionaisController` (10), `PublicacaoController` (2) | 16 |
| Catálogo, estoque, locais e unidades físicas | `CategoriasController` (5), `ProdutosController` (9), `EstoqueController` (6), `LocaisController` (6), `UnidadesFisicasController` (4) | 30 |
| Clientes (`MOD-01` / `#139`) | `ClientesController` (6), `ClientesConsolidadosController` (3) | 9 |
| Caixas e Vendas / PDV / Pós-venda | `CaixaController` (6), `VendasController` (22) | 28 |
| Ordens de Serviço, links públicos e anexos privados | `OrdensServicoController` (23), `OrdensServicoConsolidadoController` (3), `OrdensServicoLinkController` (3), `AnexosController` (4 — bloqueados em produção por `OS_ATTACHMENTS_ENABLED=false`) | 33 |
| **Total verificado por AST (`validate-collection.cjs`)** | **30 controllers** *(em 25 arquivos `*.controller.ts`)* | **155** |

Detalhamento aritmético exato das 155 rotas por controller em [postman/COBERTURA.md](../../postman/COBERTURA.md):
`AppController` (1) + `HealthController` (1) + `AuthController` (3) + `AtivacaoAdministradorController` (2) + `RecuperacaoController` (2) + `ContaController` (5) + `SuperAdminDashboardController` (1) + `EmpresasAdministrativasController` (8) + `ContasAdministrativasController` (2) + `AdministradoresController` (5) + `SmtpConfigurationController` (3) + `WhiteLabelController` (6) + `FilialContextController` (2) + `EmpresaDashboardController` (1) + `EmpresaDashboardConsolidadoController` (1) + `OperacionaisController` (10) + `PublicacaoController` (2) + `CategoriasController` (5) + `ProdutosController` (9) + `EstoqueController` (6) + `LocaisController` (6) + `UnidadesFisicasController` (4) + `ClientesController` (6) + `ClientesConsolidadosController` (3) + `CaixaController` (6) + `VendasController` (22) + `OrdensServicoController` (23) + `OrdensServicoConsolidadoController` (3) + `OrdensServicoLinkController` (3) + `AnexosController` (4) = **155 rotas únicas**.

---

## 7. Ata de Prontidão Técnica e Condicionantes para o Gate `MVP-40` (`#110`)

### 7.1. Parecer técnico consolidado sobre o candidato `2bfc37d65903cad0ac9071c573f5c8f736e4e7be`

**Parecer técnico:** **APTO COM CONDICIONANTES DE INFRAESTRUTURA E GOVERNANÇA PRÉ-CLIENTE (liberado para o gate `MVP-40` / `#110`).**

1. **Integridade de código, suítes e imagens:** todas as suítes obrigatórias de CI do backend (`721` unitários, `32` HTTP/E2E, `688` persistência isolada em `29` suítes, `lint`, `typecheck`, `prisma:validate`, `npm audit --omit=dev` = `0`, `nest build`) e do frontend (`211` `node --test`, `472` Vitest em `79` suítes, `eslint`, `next typegen && tsc --noEmit`, `npm audit --omit=dev` = `0`, `next build --webpack`), além dos builds das imagens Docker `korus-backend:ci` e `korus-migrator:ci` (`node:24-bookworm-slim`) e do inventário HTTP (`30` controllers / `155` rotas), foram executadas e **aprovadas** sem falhas.
2. **Integridade de persistência, migrations e restauração:** as **93 migrations** (manifesto agregado SHA-256 `48f6f59251d9fee5f4914fc6716800a302f55b816368f0cf491a5abb350c6444`) aplicam-se integralmente via `korus-migrator:ci` sob privilégios mínimos, e o ciclo `pg_dump -Fc` → `pg_restore --single-transaction --exit-on-error` em PostgreSQL 18 isolado preservou `100%` das `72` tabelas (`428` linhas em `59` tabelas populadas), `219` policies RLS (`70` tabelas com `ENABLE` + `FORCE`), privilégios `NOBYPASSRLS`, imutabilidade `INSERT`-only de `eventos_auditoria`, `0` linhas órfãs nas `175` FKs e paridade total de leitura HTTP pós-restore.
3. **Exatidão matemática e isolamento multi-tenant:** `100%` dos indicadores e totais de `SuperAdminDashboard`, `EmpresaDashboard` (com exclusão comprovada de filial inativa), `Estoque/Locais/Reservas/Unidades`, `Vendas/Pós-venda`, `Ordens de Serviço` e `Caixa` reconciliaram sem divergência entre API HTTP e SQL direto, mantendo bloqueio `403` entre empresas.
4. **Pendências técnicas não bloqueantes registradas com transparência:**
   - Drift temporal na fixture de teste `backend/test/os-sql.fixture.ts` quando invocada pela prova histórica opcional `--os-migration-proof` (Seção 2.3);
   - Falha silenciosa no flush periódico dos contadores agregados de eventos de login em `PrismaLoginRateLimitRepository.metrics()` (`Unsupported column type void`, Seção 5.3), sem impacto sobre o funcionamento do rate limit, da autenticação, do expurgo `korus_login_expurgar` ou da redação de logs (`0/18` segredos/PII vazados).

### 7.2. Condicionantes obrigatórias antes da liberação comercial (`MVP-40` / `#110`)

1. **Validação ao vivo na infraestrutura externa final (pendências declaradas no PR `#155` / `MVP-38` e em [deploy/production/README.md](../../deploy/production/README.md#L50-L102)):**
   - Provisionamento inicial de `/opt/korus/.env` na EC2 (`chmod 600`) com segredos independentes e regras de proteção do ambiente `production` no GitHub;
   - Configuração e verificação efetiva de DNS, TLS/HTTPS e sobrescrita de cabeçalhos de IP no Nginx (`X-Korus-Ingress-Ip`, preservação restrita de `X-Korus-Bff*`) e `AUTH_TRUSTED_PROXIES`;
   - Verificação da cadeia real `Vercel Function (BFF) → HTTPS/Nginx → Fastify` (`BFF_IP_TOPOLOGY_VERIFIED=true` somente após comprovação), cookies `HttpOnly; Secure; SameSite=Lax`, CORS/Origin e rate limiting na topologia implantada;
   - Teste controlado de envio SMTP cifrado (`STARTTLS`/`TLS`) no provedor final autorizado e validação do bucket Cloudflare R2 privado dedicado de White-label (caso `WHITE_LABEL` seja habilitado na `#140`; manter `OS_ATTACHMENTS_ENABLED=false`).
2. **Operação, backup de produção e retenção (`#82` e `P-01`):**
   - Definir e ativar rotina operacional de backup externo do volume PostgreSQL da EC2 e RPO/RTO aceitos antes da entrada de dados reais de clientes (uma vez que `#82` foi adiada como `NOT_PLANNED`);
   - Concluir validação jurídica/LGPD da política de retenção (`P-01` / `AUD-01`–`AUD-06`), retenção temporal de 30 dias dos logs técnicos na infraestrutura e procedimento autorizado de eliminação/anonimização antes do vencimento dos prazos.
3. **Homologação assistida com loja piloto (`MVP-40` / `#110`):**
   - Executar o roteiro assistido de negócio com a loja piloto e registrar formalmente a decisão **Go / No-Go** pelo responsável (`@omaatheus`).
