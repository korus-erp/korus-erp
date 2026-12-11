# Issue #79 — CI, contratos HTTP e integração local

## Validação local e no GitHub

Em um checkout limpo, use Node.js 24. A partir de `frontend/`, execute:

```sh
npm ci
npm run check
npm audit --omit=dev
```

`npm ci` instala as versões do lockfile. O `check` executa lint, typecheck, testes e build em sequência. O typecheck gera os tipos de rotas com `next typegen` antes de executar o TypeScript. `npm test` roda a lista de arquivos do executor nativo do Node e as suítes selecionadas pela configuração do Vitest.

Em PRs para `developer` e `main`, o workflow do frontend executa esses comandos em um job Ubuntu. O cache do npm usa `frontend/package-lock.json`. Quando o mesmo PR recebe novos commits, o GitHub cancela a execução anterior. Uma falha na auditoria mantém o job reprovado. A rotina usa o registry público de pacotes e dispensa serviços da aplicação, arquivos de ambiente e credenciais de deploy.

O CI do backend valida a collection logo após instalar suas dependências. Para repetir essa etapa localmente, execute `node postman/validate-collection.cjs` na raiz. O comando compara 107 rotas da API com o inventário. Ao alterar um módulo, atualize a collection e o inventário no mesmo PR. [Rotina de manutenção](../../postman/README.md#atualização-do-inventário)

## Minha Conta e anexos privados

| Contrato | Navegador e BFF | API no Postman |
| --- | --- | --- |
| Minha Conta | `/api/auth/minha-conta` com as mesmas cinco combinações de método e caminho da API. O relay usa o cookie de sessão, exige a origem do frontend nas mutações, projeta os campos de leitura e limpa o cookie ao receber 204 ou 401 da API. A solicitação de troca devolve 202 sem corpo pelo BFF. | `/auth/minha-conta` recebe a sessão pelo cookie jar. A solicitação 202 carrega `estado: SOLICITADO`. O controller identifica o titular pela sessão. |
| Anexos de OS | `/api/empresa/ordens-servico/:osId/anexos`, com os sufixos antes da query `filialId`. O relay deriva a empresa da sessão e verifica a filial selecionada. `HEAD` é tratado localmente com 405. | `/empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/anexos`. Guards e executor transacional verificam os seletores. O inventário registra as quatro rotas decoradas. |

A verificação estática cobre métodos e caminhos da API. Para Minha Conta, o mapeamento do BFF é conferido no handler. A suíte de persistência de autenticação exercita a API por injeção de requisições no Fastify e usa PostgreSQL descartável. Para anexos, a suíte de catálogo chama o relay, que se comunica por HTTP com um Fastify local, usando PostgreSQL descartável e armazenamento sintético. [Minha Conta](../../backend/src/minha-conta/MINHA-CONTA.md) · [Anexos privados](../../backend/src/ordens-servico/CONTRATOS.md#anexos-privados-da-issue-66)

## Evidências históricas da etapa 1 — SHA original do PR

| Verificação | Resultado |
| --- | --- |
| Frontend em cópia limpa, Windows, Node 24.24.0 e npm 12.2.3 | **Aprovada.** `npm ci` e `npm run check` concluíram sem `.env` local nem credenciais reais. O executor do Node passou em 189 testes e o Vitest em 377. A seleção total cobre os 112 arquivos de teste existentes. |
| Inventário Postman | **Aprovada.** 25 controllers, 107 rotas, 124 requisições, 9 exemplos e 40 variáveis. Uma cópia temporária sem `GET /auth/minha-conta` foi rejeitada com código 1. |
| Backend | **Aprovadas** geração Prisma, lint, typecheck, build, 32 testes e2e e os builds Docker de runtime e migrator. Os unitários excederam o tempo limite em três casos na primeira execução. A repetição com `npm test -- --maxWorkers=2` passou em 511 testes, com um ignorado pela suíte. |
| Persistência isolada | **Aprovada.** As migrations foram aplicadas em PostgreSQL descartável. As 21 suítes passaram, com 493 testes aprovados e um ignorado pela suíte. O runner removeu o contêiner e o volume ao concluir. |
| Auditoria do frontend | **Reprovada.** O npm sinalizou `next` 16.3.5 (crítica) e `sharp` 0.35.4 (alta, transitiva). |
| Auditoria do backend | **Reprovada.** O npm sinalizou `cross-spawn` (crítica), `effect`, `@prisma/config` e `prisma` (altas). |
| Workflows no GitHub e homologação | **Não executadas.** A evidência local é anterior à publicação do workflow e à implantação de homologação. |

Os números de auditoria são por pacote, conforme o resultado de `npm audit --omit=dev`. No SHA original, a auditoria permanecia bloqueante e a correção das dependências ainda requeria decisão de escopo. A autorização e os resultados da correção local estão registrados abaixo. [Alertas do Next.js](https://github.com/advisories/GHSA-2464-fhr4-w9xw) · [Alerta do sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w)

## Estratégia operacional aprovada em 11/12/2026

Por decisão expressa de Matheus, a MVP-11 não exige infraestrutura dedicada de homologação. `developer` é a branch de integração e testes locais; `main` representa produção. GitHub Actions valida continuamente frontend e backend. O frontend usará a integração nativa GitHub/Vercel a partir de `main`; a publicação do backend AWS será inicialmente controlada pelo responsável. A configuração externa fica para etapa autorizada própria.

Não são requisitos desta entrega uma AWS adicional, banco remoto, SMTP dedicado ou Preview Deployment. Não conectar desenvolvimento ao banco de produção. Os testes integrados usam Docker local, PostgreSQL 18 descartável, migrations reais, roles restritas e dados sintéticos; conferir remoção de contêiner e volume ao terminar. Testes que necessitem e-mail usam transportes sintéticos ou recursos locais já existentes, sem criar serviço remoto dedicado. Não contratar plano, serviço ou novo custo recorrente nesta etapa. A elegibilidade da integração Vercel no plano já disponível deve ser conferida na etapa de configuração; eventual incompatibilidade de plano exige decisão do responsável, sem contratação automática.

### Rotina de integração local

1. Escolher e registrar o SHA. Usar Node 24 e um checkout isolado, sem credenciais reais ou `.env` de produção.
2. Instalar por `npm ci` em cada pacote. Executar as verificações existentes do frontend e backend, o validador Postman, Prisma e os builds Docker de runtime/migrator.
3. Executar `npm run test:persistence:isolated` no backend. O runner gera banco e credenciais exclusivos, aplica migrations e remove somente o seu projeto Compose. Não reutilizar ou reinicializar banco de outro trabalho.
4. Conferir autenticação, BFF, RLS, auditoria e contratos nos testes existentes com dados sintéticos. Armazenamento sintético e mocks de transporte não comprovam integração real com R2 ou SMTP.
5. Registrar resultado individual, contagens, ignorados, limitações e SHA. Um teste repetido com sucesso não apaga uma falha anterior. CI remoto só é aprovado com evidência da execução correspondente no GitHub.

### Gate antes da liberação para clientes — Issue #108

As provas locais não substituem a verificação real de HTTPS, sessão autenticada, cookies `HttpOnly; Secure; SameSite=Lax`, CORS, Origin, CSRF, rate limit e proxies/BFF na infraestrutura final Vercel/AWS. Essa verificação será controlada, com dados sintéticos e antes de liberar clientes, sem criar ambiente remoto dedicado. `GET /health` comprova atendimento HTTP, não conexão ao banco ou autenticação funcional. Validar também SMTP cifrado no serviço final autorizado, logs sem segredos, privilégios mínimos, RLS e storage privado se habilitado. Os bloqueios dos anexos permanecem preservados.

A #71 continua responsável pela proteção e identificação confiável do IP no login. A #108 conserva os controles de segurança e suas dependências #71, #79, #82 e #107, e continua bloqueando a prontidão de release da #109. A retirada da infraestrutura dedicada não dispensa controle de segurança, backup/restauração ou regressão integrada.

### Proposta de revisão da Issue #79 — sem alteração remota

**Título proposto:** `[MVP-11] [Infra/CI] Estruturar CI de frontend/backend, contratos API/Postman e testes integrados locais`.

**Objetivo proposto:** garantir verificações automatizadas reproduzíveis de qualidade e segurança, inventário incremental dos contratos e testes integrados locais descartáveis, com rastreabilidade por SHA e separação explícita do aceite de segurança na infraestrutura final.

**Critérios de aceite propostos:**

- [ ] Frontend e backend têm os workflows existentes ativos e verdes nos PRs destinados a `developer` e `main`, com lint, typecheck, testes, build e auditoria de runtime bloqueante; a autorização das alterações já presentes em `.github/` está registrada.
- [ ] Testes integrados são executados localmente com Docker, PostgreSQL 18 descartável, migrations reais, credenciais restritas e dados sintéticos, verificando autenticação/BFF, isolamento e demais suítes pertinentes; nenhum desenvolvimento usa banco de produção e a limpeza dos recursos é comprovada.
- [ ] Collection Postman e `COBERTURA.md` acompanham o inventário real, com rotina incremental documentada e validador estático no CI; seus limites são distintos dos testes HTTP efetivos.
- [ ] Instalações limpas, geração/validação Prisma, builds NestJS e imagens runtime/migrator têm resultados registrados, incluindo versões, justificativa de override, testes aprovados/reprovados/ignorados e limitações, sem silenciar falhas.
- [ ] A estratégia operacional está documentada: `developer` para integração local, `main` para produção, GitHub Actions para CI, Vercel nativa para o frontend e publicação AWS controlada para o backend, sem obrigação de infraestrutura dedicada ou Preview e sem novos custos recorrentes nesta etapa.
- [ ] Está explícito que a conclusão técnica da #79 não autoriza liberar clientes: a #108 exige evidências de segurança na infraestrutura final com dados sintéticos, mantendo as demais dependências de release.

Revisar na Issue #79 título, objetivo, estado observado, segunda subtarefa, segundo critério de aceite e evidências exigidas. Trocar a exigência de ambiente remoto e sessão em homologação pela integração local e pelo gate final separado. Atualizar as referências de versão para os cabeçalhos vigentes (Documentos 02 v1.6 e 03 v1.9). Não encerrar a issue enquanto os critérios locais/CI ainda não estiverem comprovados.

### Impacto e redação proposta para a Issue #108

**Título proposto:** `[MVP-38] [Segurança] Verificar segurança, privacidade e hardening na infraestrutura final antes da liberação para clientes`.

**Objetivo proposto:** comprovar os controles já exigidos de transporte, autenticação, rate limiting, cookies, CSRF/CORS, proxies/BFF, privacidade de URLs/logs, SMTP cifrado, links públicos, storage privado quando habilitado e privilégios mínimos na topologia final, em verificação controlada com dados sintéticos e sem clientes liberados.

**Critérios propostos:** (1) checklist completo aprovado com evidências HTTP sanitizadas, SHA, versão/configuração do ambiente e auditoria de roles na infraestrutura final; (2) nenhuma vulnerabilidade crítica/alta ou bypass de origem, sessão ou RLS pendente; (3) SMTP cifrado validado no serviço final autorizado, com caixas de teste controladas; storage privado verificado quando existente/habilitado, mantendo uploads adiados desabilitados. A ausência de SMTP dedicado de homologação não dispensa o teste do serviço final. Preservar todas as subtarefas atuais, substituindo apenas a referência a homologação dedicada; nenhuma delas é dispensada por falta de infraestrutura adicional. Preservar dependências e responsáveis Matheus/Hayashida. Qualquer alteração posterior relevante da topologia/configuração exige repetir as verificações afetadas.

**Outros documentos operacionais a revisar em etapa autorizada:** `deploy/production/README.md`, especialmente pré-requisitos de segurança, primeiro deploy/rollback e nota de sessões/BFF, para distinguir testes locais de aceite pré-cliente na topologia final. Esse arquivo não foi editado nesta entrega, que altera somente este documento de evidências. Não há necessidade de alterar os Documentos 01–03 para registrar esta decisão operacional; qualquer mudança normativa depende de aprovação específica.
## Correção local dos bloqueios — 11/12/2026

### Autorização, base e alcance

Matheus (@omaatheus) autorizou expressamente nesta solicitação as alterações **já presentes** em `.github/workflows/frontend-ci.yml` e `.github/workflows/backend-ci.yml` no PR #119, no alcance da MVP-11. Não autorizou novas mudanças nos workflows nem commit, push, merge, rerun remoto, deploy ou configurações externas. Os integrantes ativos nesta etapa são Matheus e Pedro Hayashida (@Hayasshida).

A correção parte de `61a6f18bca0637fd9ae27a345a9200079f02b736`, head do PR #119, em worktree isolado na branch local `codex/pr119-security`. A branch de trabalho anterior e seus quatro arquivos não rastreados foram preservados. Referências consultadas: Documento 01 v1.0, Documento 02 v1.6 e Documento 03 v1.9, além das instruções locais, Issue #79, PR e auditoria anterior. Não houve mudança normativa.

### Dependências e justificativa

| Pacote | Antes | Depois | Alcance |
| --- | --- | --- | --- |
| `next` | 16.3.5 | 16.5.1 | Dependência direta do frontend, preservando major 16. |
| `eslint-config-next` | 16.3.5 | 16.5.1 | Alinhado ao Next.js. |
| `sharp` do frontend | 0.35.4 | 0.35.6 | Transitiva do Next.js, sem dependência direta adicional. |
| `cross-spawn` do backend | 7.0.6 | 7.1.2 | Atualização transitiva aceita pelo intervalo upstream `^7.0.6`; sem override. |
| `effect` do backend | 3.20.0 | 3.22.1 | Override restrito a `@prisma/config@7.10.1`. |
| Prisma CLI / client / adapter-pg / config | 7.10.1 | 7.10.1 | Preservados e alinhados. |

O registry confirmou 7.10.1 como última versão estável publicada da major 7 do Prisma; `latest` apontava para uma versão candidata da major 8, que não foi adotada. `@prisma/config@7.10.1` ainda declara Effect 3.20.0 por versão exata. A simples regeneração do lockfile não permite instalar o Effect corrigido. A recomendação automática de downgrade para Prisma 6.12.0 foi rejeitada.

O override candidato é exclusivamente `"@prisma/config@7.10.1": { "effect": "3.22.1" }`. Não força Effect em toda a árvore e não se aplica automaticamente a outra versão do pacote pai. `Either` e `Schema`, APIs consumidas pelo pacote de configuração, continuam disponíveis; a geração e a validação reais do Prisma passaram. O override permanece como correção local para revisão: houve execução das suítes integrais, mas não aprovação integral. O encerramento solicitado pelo responsável, registrado a seguir, não equivale a aceite de compatibilidade definitiva, merge ou produção. Removê-lo quando uma atualização compatível do Prisma incorporar a correção, após repetir as verificações. [Discussão upstream](https://github.com/prisma/orm/issues/31125) · [Correção Effect](https://github.com/Effect-TS/effect/releases/tag/effect@3.22.1)

A atualização do Next.js também modifica seus pacotes SWC/ESLint/env, `@swc/helpers`, binários Sharp/libvips e introduz a transitiva upstream `@next/safe-image-optimization` 0.0.5 e seus binários. Não foram adicionadas dependências diretas nem atualizados React, TypeScript, Vitest, ESLint ou a arquitetura da aplicação. Foram consultados os guias locais de TypeScript e imagens em `frontend/node_modules/next/dist/docs/app/` da versão instalada.

### Advisories e auditorias

Os audits dos lockfiles originais reconfirmaram dois pacotes vulneráveis no frontend (um crítico e um alto) e quatro no backend (um crítico e três altos). As versões já existiam na branch de destino. Os audits de runtime corrigidos retornaram código 0 e zero vulnerabilidades; isso não significa que o audit completo, incluindo ferramentas de desenvolvimento, esteja aprovado.

O Next.js atualizado elimina os advisories GHSA-vcvr-r3jv-pc5j, GHSA-3w37-wq28-93x7, GHSA-4jqv-mc3x-m676, GHSA-39w2-rjm5-chcv, GHSA-f87g-xv8r-7p7x, GHSA-mcj8-r9mp-w47p, GHSA-cjq9-62q9-8jv4, GHSA-2464-fhr4-w9xw, GHSA-p3m5-59mp-jv5r, GHSA-h694-7cp9-m8p3, GHSA-673q-mjm6-r5xr, GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8, GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2, GHSA-pc58-hwjq-p385 e GHSA-rhh4-g77r-r9qj reportados no original. Sharp corrige [GHSA-wq5f-xc86-pv6w / CVE-2026-96889](https://github.com/advisories/GHSA-wq5f-xc86-pv6w). No backend, cross-spawn corrige [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) e [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f); Effect corrige [GHSA-7589-6fvf-x4pw / CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw), removendo também os alertas herdados por config/CLI.

**Pendências do audit completo (`npm audit --json`):** frontend com 12 pacotes sinalizados (nove moderados, dois altos e um crítico), todos marcados como desenvolvimento: cadeia typescript-eslint/minimatch, Vitest/mocker, cross-spawn de ESLint, ws e zod. Backend com dois moderados, na cadeia `@nestjs/cli`/minimatch. As versões desses nós são iguais às do lockfile original; não foram introduzidas por esta correção. Permanecem registradas para tratamento separado das ferramentas de desenvolvimento, sem atualização ampla nesta entrega. O gate preservado dos workflows é `npm audit --omit=dev`; nenhum advisory foi excluído ou silenciado.
### Resultados desta execução local

Instalações Windows com Node 24.15.0 e npm 11.12.1, sem `.env` de produção. A imagem Linux utilizada na comparação informou Node 24.24.0. Os comandos preservam as configurações e os scripts do PR; não foram alterados workers, timeouts, limites de memória ou exclusões de testes. Os logs foram mantidos fora do repositório no diretório local de validação deste chat.

| Pacote / verificação | Classificação | Resultado observado |
| --- | --- | --- |
| Frontend — `npm ci` | **Aprovada** | Instalação limpa concluída; avisos do audit completo de desenvolvimento discriminados acima. |
| Frontend — `npm run lint` | **Aprovada** | Código 0. |
| Frontend — `npm run typecheck` | **Aprovada** | `next typegen` e TypeScript concluídos em checkout inicialmente sem tipos gerados. |
| Frontend — `npm test` | **Aprovada** | 189 testes Node + 377 Vitest = 566 aprovados, zero reprovados, zero ignorados. |
| Frontend — completude | **Aprovada** | 55 arquivos Node + 57 Vitest = 112; nenhum ausente ou selecionado pelos dois executores. |
| Frontend — `npm run build` | **Aprovada** | Build de produção Next.js 16.5.1 concluído. |
| Frontend — `npm run check` | **Aprovada** | Sequência completa preservada; novamente 566 testes aprovados e build concluído. |
| Frontend — `npm audit --omit=dev` | **Aprovada** | Zero vulnerabilidades, reconfirmado ao final das alterações de dependências. JSON altera somente o formato de saída. |
| Frontend — árvore instalada | **Aprovada** | Next/config 16.5.1 e Sharp 0.35.6 confirmados por `npm ls`. |
| Frontend — smoke local de produção | **Aprovada** | `/`, `/login`, `/ativar` e `/recuperar-senha` com HTTP 200; marca SVG entregue; PNG sintético processado pelo otimizador e decodificado; BFF de login rejeitou Origin inválido com 403. Fixture e servidor temporários removidos. Não é sessão autenticada real nem inspeção visual completa. |
| Backend — `npm ci` | **Aprovada** | Instalação limpa concluída; dois avisos moderados exclusivos de desenvolvimento permanecem. |
| Postman — `node postman/validate-collection.cjs` | **Aprovada** | 25 controllers, 107 rotas únicas, 124 requisições, nove exemplos e 40 variáveis. Verificação estática. |
| Backend — `npm run prisma:generate` | **Aprovada** | Client 7.10.1 gerado; configuração com Effect corrigido carregada. |
| Backend — `npm run prisma:validate` | **Aprovada** | Schema válido; APIs Effect usadas por config (`Either` e `Schema`) disponíveis. |
| Backend — `npm audit --omit=dev` | **Aprovada** | Zero vulnerabilidades, reconfirmado ao final das alterações de dependências. |
| Backend — `npm run lint` | **Aprovada** | Código 0. |
| Backend — `npm run typecheck` | **Aprovada** | Código 0. |
| Backend — `npm test`, primeira execução Windows | **Reprovada** | 510 aprovados, um reprovado e um ignorado em 51 arquivos; timeout de 5 s em `arquivo.spec.ts:202`, rejeição de MIME/vazio/truncamento/dimensões. |
| Backend — arquivo de anexos isolado | **Aprovada** | Os 20 testes passaram, sem ajuste de limites. Resultado diagnóstico, não substitui a suíte completa. |
| Backend — `npm test`, repetição padrão Windows | **Aprovada** | 511 aprovados, zero reprovados e um ignorado; nenhum parâmetro de workers/timeout. Instalações e builds concorrentes já tinham terminado. O sucesso não elimina a instabilidade observada antes. |
| Backend — `npm run test:e2e` | **Aprovada** | 32 aprovados, zero reprovados/ignorados em quatro arquivos. |
| Backend — `npm run test:persistence:isolated` Windows | **Reprovada** | Todas as migrations aplicadas em PostgreSQL 18 descartável; 488 aprovados, cinco reprovados e um ignorado em 21 suítes (19 aprovadas, duas reprovadas). Contêiner, volume e rede próprios removidos pelo runner. |
| Backend — `npm run build` | **Aprovada** | Build NestJS, incluindo geração Prisma do prebuild, concluído. |
| Docker — runtime | **Aprovada** | Imagem local `korus-backend:pr119-security` construída, sem publicação. |
| Docker — migrator | **Aprovada** | Imagem local `korus-migrator:pr119-security` construída, sem migrations em banco existente. |
| Docker — composição efetiva | **Aprovada** | Inspeção por `npm ls` em contêineres efêmeros sem rede confirmou CLI/client/adapter/config 7.10.1, Effect 3.22.1 e cross-spawn 7.1.2 em ambas as imagens. A CLI não foi presumida ausente do runtime. |
| Linux — primeira comparação unitária | **Inconclusiva por limitação do ambiente** | Execução interrompida sem resumo final; recursos descartáveis identificados por label e removidos. Não contada como aprovação. |
| Linux — repetição de `npm test` padrão no builder | **Reprovada** | 510 aprovados, um reprovado e um ignorado. O caso P3 com orientação 6 foi recusado pelo supervisor de RSS acima de 384 MiB em `arquivo.ts:94`. O limite de segurança foi preservado. Recursos do projeto descartável removidos. |
| Linux — comparação com dependências originais | **Inconclusiva por limitação do ambiente** | Build de baseline do SHA original interrompido com `failed to receive status ... EOF`; engine depois retornou HTTP 500. Não há resultado que permita atribuir ou excluir causalidade da atualização. |
| Linux — E2E/persistência adicional preparada | **Não executada** | Não iniciada após indisponibilidade do engine e encerramento solicitado pelo responsável. |
| Audit completo — frontend / backend | **Reprovada** | Respectivamente 12 / dois pacotes de desenvolvimento sinalizados, conforme seção anterior. Não confundir com audit de runtime zerado. |
| GitHub Actions do código corrigido | **Não executada** | Sem commit, push ou rerun remoto. O resultado remoto do SHA original não foi reclassificado. |
| Infraestrutura final e aceite pré-cliente da #108 | **Não executada** | Nenhuma configuração externa ou prova de sessão real efetuada nesta atividade. |

**Investigação das falhas:** a persistência Windows apresentou quatro timeouts de 5 s: três em OS (`ordens-servico.persistence.e2e-spec.ts:6175`, `:6692`, `:7169`) e um em estoque (`estoque.persistence.e2e-spec.ts:1928`). A quinta falha foi PostgreSQL `40P01` no `TRUNCATE` do `beforeEach` de OS, linha 90, após esses timeouts. Essa localização é compatível com interferência entre operações ainda em andamento e a preparação seguinte, mas a causalidade não foi comprovada. O processo de anexos usa `node:child_process`; seu código, teste, Sharp do backend e limite de RSS não foram alterados. O teste Linux recusado por memória não foi transformado em sucesso nem teve a proteção relaxada. Permanecem riscos de estabilidade/recursos a investigar, sem alegação de regressão corrigida ou de ausência de regressão por simples repetição.

Os ignorados são preexistentes: integração R2 real condicionada a habilitação nos unitários e smoke interativo do navegador na persistência. Não foram fornecidas credenciais reais para habilitá-los. Armazenamento sintético não atesta R2 real.

### Decisão de encerramento desta execução

Em **11/12/2026**, após receber os resultados e o pedido de restabelecimento do Docker, Matheus determinou encerrar os testes e autorizou registrar sua decisão. Não serão feitas novas tentativas de recuperação, testes, alterações externas ou operações Git de publicação nesta execução.

O responsável foi informado de que as correções de dependências estão aplicadas e os dois audits de runtime zeraram, mas a validação integral **não foi aprovada**. A decisão de encerrar não autoriza ocultar reprovações, flexibilizar controles ou considerar o override definitivamente validado. As alterações locais ficam preservadas para revisão, com a pendência de compatibilidade/validação integral do override explícita; não constituem recomendação de merge ou liberação a clientes.

O Docker local permaneceu indisponível (HTTP 500); a tentativa de reinicialização por CLI terminou por timeout de parada, com processos Docker/WSL ainda ativos. Não foram encerrados processos WSL de outros trabalhos. As falhas de infraestrutura não foram classificadas como falhas de código. A revisão final do diff foi aprovada e `git diff --check` retornou 0; os arquivos gerados pelo Prisma foram restaurados ao conteúdo original após confirmar igualdade sem diferenças de fim de linha.

**Estado da entrega:** cinco arquivos modificados, sem staging ou novos commits: os manifests/lockfiles de frontend e backend e este documento. HEAD continua `61a6f18bca0637fd9ae27a345a9200079f02b736`; workflows, scripts de qualidade, validador Postman, testes, código de negócio, schema, migrations e RLS preservados. A branch original continua no seu HEAD anterior, com os mesmos quatro arquivos não rastreados.

**Parecer:** correções locais disponíveis para revisão, com validação incompleta e falhas registradas; não declarar prontidão integral para merge. A #79 permanece aberta enquanto CI e critérios locais revistos não forem comprovados. A decisão operacional dispensa infraestrutura dedicada, mas não dispensa o aceite de segurança da #108 na infraestrutura final antes de clientes. Qualquer continuação de testes ou operação Git depende de nova solicitação expressa do responsável.

## Continuação em Linux e correções autorizadas — 11/12/2026

### Base, autorização e preservação do ambiente

O responsável autorizou expressamente a retomada da investigação em Linux e, em solicitação posterior, a implementação local das quatro correções abaixo. Essa autorização permite código, regressões e atualização deste documento; não permite commit, push, merge, deploy, mudanças nos workflows, nas issues #79/#108 ou na descrição do PR. O encerramento anterior permanece como registro daquela execução.

O PR #119 continuou aberto de `task/79-implementar-ci-frontend` para `developer`, no SHA `888effe8211d8abbe9c4b07aadfa17e962ecc968`. Os commits `c1b490d` (frontend), `1f30fe1` (backend) e `888effe` (evidências/estratégia) estavam publicados. A descrição remota ainda conserva afirmações da etapa anterior; não foi editada. O merge temporário `485a235d68647816572cb7d8f78e2293c71ba87c`, testado pelo CI, foi comparado ao head e não tinha arquivos diferentes.

Foram consultados os Documentos 01 v1.0, 02 v1.6 e 03 v1.9, instruções locais, AIP, Issue #79, PR #119 e o histórico deste documento. Nenhum documento normativo, schema, migration, contrato HTTP ou dependência foi alterado. Prisma 7.10.1 e o override de Effect 3.22.1 sob `@prisma/config@7.10.1` permanecem iguais.

O ambiente é Ubuntu 22.04.5 LTS x86_64, i7-1165G7 com oito threads e aproximadamente 15 GiB de RAM. Foram usados Node 24.22.2 extraído de imagem local, npm 11.6.2, Docker Engine 29.7.2, Compose 5.5.1 e PostgreSQL 18 descartável. O Node 25 do host não foi substituído. O Docker exige execução fora da sandbox. Não houve alteração do sistema operacional nem encerramento de serviços alheios.

A alteração preexistente de `frontend/package-lock.json` foi preservada e conferida por SHA-256. Os testes usam uma cópia em `/tmp/korus-pr119-fixes`, sem `.env` real, com `npm ci` do lockfile versionado e sincronização dos arquivos locais autorizados. O baseline pareado da importação usa outra cópia de `888effe`, com as mesmas dependências instaladas. Logs e observadores temporários ficam em `/tmp/korus-pr119-fixes-evidence`; a investigação anterior permanece em `/tmp/korus-pr119-evidence`. Observadores de métricas não participam da sequência final padrão.

### Evidência Linux anterior às alterações de código

| Verificação | Classificação | Evidência |
| --- | --- | --- |
| Unitários locais de `888effe` | **Reprovada** | 510 aprovados, um reprovado e um ignorado; P3/EXIF 6 excedeu RSS. |
| Persistência local de `888effe` | **Reprovada** | 492 aprovados, um reprovado e um ignorado, em 21 suítes; importação de 500 produtos retornou 500. |
| Backend CI de `888effe` | **Reprovada** | Unitários 511/0/1 e E2E 32/0/0 aprovados; persistência 492/1/1, com 422 no teste de recuperação de anexos. Builds de imagem pulados. [Execução](https://github.com/korus-erp/korus-erp/actions/runs/48779120979). |
| Frontend CI de `888effe` | **Aprovada** | `check` com 566 testes, lint, typecheck e build; audit de runtime zerado. [Execução](https://github.com/korus-erp/korus-erp/actions/runs/48779120873). |
| Contratos e builds Linux anteriores | **Aprovada** | Inventário com 107 rotas/124 requisições; Prisma, build NestJS e ambas as imagens aprovados. Isso não reclassifica as suítes reprovadas. |

Os quatro timeouts de OS/estoque relatados no Windows não reapareceram naquela execução Linux. O deadlock reapareceu nos logs do PostgreSQL: `korus_conta_reservar` aguardava `AccessShareLock`, enquanto o `TRUNCATE` aguardava `AccessExclusiveLock` em ordem conflitante. O participante era o entregador periódico de confirmação de e-mail; não há evidência suficiente para atribuir retrospectivamente o mesmo mecanismo exato ao deadlock do Windows.

### Correção 01 — pico real de RSS do worker

No Linux, `process.resourceUsage().maxRSS` podia conter o pico herdado do pai através de `fork`/`exec`. Um PNG de 4×3 pixels retornou 200 com pai pequeno e 422 com 400 MiB retidos no pai; o worker tinha aproximadamente 68 MiB efetivos e informou aproximadamente 412 MiB. O mecanismo foi reproduzido também no baseline, sem atribuição ao Effect.

`recursos.cjs` lê `VmHWM` do próprio espaço de memória do worker no Linux. Esse pico é registrado pelo kernel e inclui elevações breves entre amostras. Nas demais plataformas, a leitura anterior de `resourceUsage` foi preservada. O supervisor inicia a observação Linux após a mensagem de inicialização, consulta `VmHWM` a cada 100 ms e faz uma leitura final após receber o resultado, incluindo a serialização IPC. Falta de medição falha de forma fechada. O canal IPC permanece referenciado até o encerramento pelo supervisor, evitando a corrida de saída espontânea do PDF com a leitura final.

Permanecem o teto de 384 MiB, heap V8 de 192 MiB, prazo de processamento de 45 s, `SIGKILL`, espera pelo fechamento do filho e limpeza de timers/monitor. As quatro regressões adicionadas ao arquivo existente de testes verificam pai sem alocação adicional, pai com 400 MiB adicionais, worker com excesso residente e pico real liberado antes da amostragem. O fixture aloca em blocos curtos até superar efetivamente o teto, sem sleeps ou redução do limite. Casos de memória ficaram no mesmo arquivo para evitar alocações pesadas concorrentes entre arquivos de teste. As duas regressões específicas de `/proc` são executadas no Linux; não atestam o monitor PowerShell no Windows.

### Correção 02 — rasterização P3 reutilizada

O processamento repetia a decodificação, orientação EXIF e conversão para sRGB ao gerar e conferir representações candidatas. Picos reais próximos/acima de 384 MiB foram medidos com código e binários Sharp/libvips idênticos no baseline e no head.

Imagens de oito bits agora produzem um raster orientado em sRGB uma única vez, reutilizado pelos encoders. Fotos opacas permanecem RGB, sem buffer alpha adicional; imagens com transparência preservam seus canais. A comparação dos pixels das representações sem perdas continua obrigatória, com alpha consistente entre fonte e candidato. O caminho de alta profundidade foi preservado. Permanecem dimensões, limites funcionais, remoção de metadados, WebP lossless com effort 3 e JPEG qualidade 92/4:4:4. O bloqueio dos anexos em produção não foi alterado.

Os 20 cenários preexistentes passaram na validação direcionada da otimização, incluindo P3, orientação 6, pixels, MIME, dimensões, truncamento e PDFs. A leitura final de RSS revelou uma corrida em uma tentativa intermediária de PDF; o canal IPC referenciado corrige o lifecycle. As tentativas seguintes de estresse também registraram timeouts durante forte pressão de memória do host; esses resultados permanecem reprovados nos logs e não foram substituídos por aumento de timeout.

### Correção 03 — importação e auditoria em lote

A importação original gerava uma gravação de produto e uma gravação de auditoria por linha, além de consultas individuais de locks/categorias. Na investigação anterior, atual e baseline falharam com P2028 em aproximadamente cinco segundos. Com menos pressão no host, o baseline voltou a passar; isso evidencia sensibilidade ao custo e à latência, sem eliminar a falha histórica.

O contrato transacional de produtos agora permite carregar/bloquear IDs em ordem determinística, consultar nomes de categorias e criar categorias/produtos em lote. Atualizações usam um único `UPDATE` com JSON parametrizado, preservando campos ausentes, casts, enum, controles imutáveis, FKs e triggers. A auditoria usa `createMany` na mesma transação, com a redação de segredos e os atores/escopos de cada evento preservados, sem `RETURNING` ou novos grants. O append individual continua disponível para os fluxos existentes.

`AuthorizedTenantTransactionExecutor`, revalidação do contexto, mesma conexão/transação, RLS ENABLE/FORCE e recibo idempotente foram mantidos. Não houve aumento global ou específico do timeout. Produtos, categorias, eventos e recibo continuam atômicos.

As regressões cobrem 500 atualizações com campos vazios preservados, categoria, enum, decimais e códigos com zeros iniciais; 500 categorias novas e nomes com variação de caixa; e falha tardia da auditoria com rollback integral e retry. A suíte direcionada inicial passou em 15 testes; a cobertura de campos do lote de atualização foi ampliada depois e integra a validação final. Três testes unitários novos cobrem a redação de segredos no lote, propagação de erro e compatibilidade do append individual.

### Correção 04 — coordenação do fixture com entregas

O serviço já possuía lifecycle capaz de cancelar o timer e aguardar a promessa ativa, mas o fixture truncava o banco sem utilizá-lo. O helper `prepararSemEntregaConcorrente` encerra temporariamente esse lifecycle, aguarda a operação em andamento, executa a preparação e reinicializa o timer em `finally`. A coordenação foi aplicada às dez suítes que truncam as tabelas com o entregador real em execução. Não há override global, sleep ou desativação do entregador durante os testes; produção não foi modificada.

Dois testes com relógio controlado e lifecycle real verificam espera, ausência de sobreposição e retomada após sucesso/falha da preparação. SQL/SMTP são substituídos apenas nesses testes unitários de coordenação, sem alegação de entrega real. A cobertura funcional existente de entrega permanece. O typecheck intermediário identificou uso de `Promise.withResolvers` incompatível com o target ES2023; o teste foi corrigido com promessa controlada, sem alterar o target.

A suíte de OS passou nos 152 testes direcionados. A observação dos logs do seu PostgreSQL descartável não encontrou mensagens de deadlock. O runner removeu container, rede e volume próprios. Uma execução de produtos interrompida pela troca do runtime das ferramentas ficou sem resumo e deixou seu projeto descartável; foi classificada como inconclusiva, e somente seus recursos exatos foram removidos após confirmar ausência de processos ativos.

### Métricas e limites de interpretação

Na comparação pareada, executada sequencialmente no mesmo Linux/Node/Prisma/PostgreSQL 18, a confirmação de 500 cadastros passou de **1.008 operações SQL e 1.563 ms** para **10 operações SQL e 521 ms**. São contagens de envios do cliente de runtime, não de instruções internas de triggers/FKs. A redução foi de aproximadamente 99% nos envios e 67% no tempo dessa amostra. O baseline e o código corrigido passaram nessa comparação; os P2028 históricos continuam registrados.

A medição dirigida de P3 antes da otimização registrou um pico do worker de aproximadamente 401 MiB em um caso, acima do teto. Após reutilizar o raster RGB, os picos medidos do worker nos casos P3 foram aproximadamente 340 e 337 MiB. Esses valores são do kernel no worker antes da serialização; a proteção final também consulta o pico após IPC. As medições foram feitas com o teto ativo, sem transformar a rejeição em aprovação.

O host é compartilhado. RAM disponível, swap cheia e pressão de memória/I/O variaram substancialmente; algumas tentativas de estresse registraram timeouts de cinco segundos. A validação final deve ser registrada separadamente abaixo, sem inferir aprovação dessas tentativas e sem tratar as amostras como SLA.

### Decisão do responsável — adiamento dos testes de RSS

Em **11/12/2026**, após ser informado de menos de 1 GiB disponível, swap cheia e pressão elevada de memória/I/O, o responsável determinou: **“não execute esse teste por hora, até liberarmos memoria, registre essa decisão para fazermos depois”**.

Os testes de RSS ficam adiados até a liberação de memória e nova orientação para retomada. A suíte unitária integral, que inclui esses casos, também não será executada nesta continuação. Nenhum teste, limite, timeout ou seleção permanente foi removido ou relaxado. Eventual execução unitária parcial será identificada pelo comando e pelos arquivos não executados; não equivalerá à aprovação de `npm test` integral. As reprovações anteriores permanecem registradas. As verificações independentes podem continuar sequencialmente. Essa decisão não autoriza commit, push, merge ou deploy, nem declara os bloqueios integralmente encerrados.

### Retomada autorizada após liberação de memória — 11/12/2026

O responsável posteriormente orientou **“continue de onde parou, agora temos memoria suficiente”**, autorizando a retomada dos testes de RSS e revogando seu adiamento. O host havia sido reiniciado: aproximadamente 9,9 GiB de RAM estavam disponíveis, a swap estava livre e os indicadores de pressão de memória estavam zerados. O código local e este histórico foram preservados, mas os diretórios temporários e seus logs anteriores desapareceram. Os resultados já documentados não foram apagados nem promovidos a aprovação integral.

O projeto descartável `korus-issue7-0ed9b86382be`, da persistência interrompida antes da reinicialização, estava parado. Somente seu container, volume e rede foram removidos, sem migrations ou limpeza de outros projetos. A cópia isolada e as dependências do lockfile foram reconstruídas para nova validação completa, sem o filtro temporário que adiava o arquivo de RSS. As restrições de publicação permanecem em vigor.

O bind mount do Docker havia recriado o diretório temporário antigo como `root`; a preparação inicial nesse caminho falhou por permissão e não constitui instalação/teste aprovado. Foi usado `/tmp/korus-pr119-fixes-resumed`, pertencente ao usuário, sem `chown`, mudança de permissões ou configuração do host. O novo `npm ci` passou em 23,16 s. Os logs desta retomada ficam novamente em `/tmp/korus-pr119-fixes-evidence`; os arquivos temporários das execuções anteriores não foram recuperados.

### Resultado final da retomada com memória disponível

Todos os comandos abaixo foram executados sequencialmente com os scripts e configurações existentes. `npm test` foi executado integralmente, sem `--exclude`, filtro de nomes, alteração de workers ou de timeout. Os nove unitários novos e os três testes de persistência novos aumentam as contagens anteriores. Os ignorados continuam sendo o teste condicionado de R2 real e o smoke interativo de navegador, respectivamente; não foram fornecidas credenciais reais nem introduzida exclusão permanente de casos existentes.

| Comando / verificação | Duração de parede | Aprovados / reprovados / ignorados | Classificação |
| --- | --- | --- | --- |
| `npm ci` | 23,16 s | — | **Aprovada** |
| `npm audit --omit=dev` | 0,71 s | Zero vulnerabilidades de runtime | **Aprovada** |
| `node postman/validate-collection.cjs` | 0,22 s | 25 controllers, 107 rotas, 124 requisições, 9 exemplos, 40 variáveis | **Aprovada** |
| `npm run prisma:generate` | 6,16 s | Client 7.10.1 gerado | **Aprovada** |
| `npm run prisma:validate` | 0,90 s | Schema válido | **Aprovada** |
| `npm run lint` | 1,61 s | Código 0; aviso preexistente `unbound-method` em `caixa.service.spec.ts:106` | **Aprovada** |
| `npm run typecheck` | 6,99 s | Código 0 | **Aprovada** |
| `npm test` | 19,88 s | **520 / 0 / 1**, 53 arquivos aprovados | **Aprovada** |
| `npm run test:e2e` | 2,48 s | **32 / 0 / 0**, 4 arquivos aprovados | **Aprovada** |
| `npm run test:persistence:isolated` | 137,61 s | **496 / 0 / 1**, **21 suítes aprovadas** | **Aprovada** |
| `npm run build` | 13,68 s | Inclui a geração Prisma do prebuild | **Aprovada** |
| `docker build --target runtime ...` | 21,62 s | `korus-backend:pr119-fixes-local` | **Aprovada** |
| `docker build --target migrator ...` | 0,29 s | `korus-migrator:pr119-fixes-local`; reutilizou o builder validado | **Aprovada** |
| Inspeção das imagens e `prisma:validate` no migrator sem rede | Não cronometrada | Prisma CLI/client/adapter/config 7.10.1, Effect 3.22.1 e cross-spawn 7.1.2; assets do worker presentes | **Aprovada** |
| `git diff --check` na árvore local | Menos de 1 s | Sem erros de whitespace | **Aprovada** |

A suíte de persistência levou 125,80 s internamente; a duração de parede acima inclui bootstrap/migrations/limpeza do runner. O observador de logs, sem modificar os testes, acompanhou o PostgreSQL de `korus-issue7-3d10aed300ec` e registrou **zero mensagens de deadlock**. Container, volume e rede foram removidos pelo runner. A conferência por labels também confirmou ausência de recursos restantes desse projeto e do projeto interrompido `korus-issue7-0ed9b86382be`. Serviços e volumes de outros projetos foram preservados.

As imagens locais, sem publicação, têm os IDs:

- Runtime: `sha256:28cf67aba8164ce0196a55917b66d18ede0668d5db8deb158a55e03adec0f687`.
- Migrator: `sha256:6287852754bd61889a7761c2bdba06fa373c36f8384e52ced5b67cab57d03c1e`.

O audit completo exibido pelo `npm ci` ainda informa duas vulnerabilidades moderadas de desenvolvimento já registradas anteriormente; não houve atualização adicional de dependências. A persistência continua emitindo o aviso preexistente do `pg` sobre consultas simultâneas no mesmo cliente. Esse aviso não foi silenciado, não reprova a execução atual e não foi tratado como uma quinta correção fora do recorte autorizado.

### Medição final do supervisor compilado

Uma execução sequencial com conteúdo sintético usou o `processar` compilado pelo build, incluindo a leitura final do pico após IPC. Não abriu aplicação, banco existente, bucket real ou serviço externo.

| Caso | RSS do pai | Pico efetivo do worker, incluindo IPC | Tempo observado | Resultado |
| --- | --- | --- | --- | --- |
| PNG 4×3 sem alocação adicional no pai | 88,17 MiB | **69,89 MiB** | 68 ms | Aceito |
| Mesmo PNG com 400 MiB adicionais retidos no pai | 488,55 MiB | **69,96 MiB** | 76 ms | Aceito |
| Fotografia P3 / EXIF 3 | 113,65 MiB | **346,07 MiB** | 2.698 ms | Aceita, dimensões e sinalização de perdas preservadas |
| Fotografia P3 / EXIF 6 | 171,88 MiB | **344,53 MiB** | 2.783 ms | Aceita, dimensões orientadas e sinalização de perdas preservadas |

Os picos finais incluem a serialização e por isso não devem ser confundidos com os aproximadamente 340/337 MiB medidos somente no worker antes do IPC na etapa dirigida anterior. O teto permanece **384 MiB**. As regressões da suíte integral comprovaram também rejeição e `SIGKILL` quando o próprio worker ultrapassa efetivamente o teto, inclusive após liberar um pico breve. As amostras de tempo são evidência local, não SLA de produção.

### Arquivos e revisão da entrega local

São **23 arquivos relacionados** nesta correção, incluindo este documento. A alteração preexistente de `frontend/package-lock.json` é adicional a essa contagem e não foi modificada por esta entrega.

- Anexos: `backend/src/ordens-servico/anexos/arquivo.ts`, `processar.cjs`, novo `recursos.cjs`, `arquivo.spec.ts` e novo `backend/test/fixtures/anexo-rss-worker.cjs`.
- Importação: `backend/src/produtos/importacao-produtos.service.ts`, `prisma-produtos.repository.ts` e `produtos.repository.ts`.
- Auditoria: `backend/src/audit/infrastructure/prisma-audit.repository.ts` e novo `prisma-audit.repository.spec.ts`.
- Coordenação: novos `backend/test/persistence-lifecycle.ts` e `persistence-lifecycle.spec.ts`.
- Suítes de persistência: `administradores`, `caixa`, `categorias`, `empresa-dashboard`, `empresas-administrativas`, `estoque`, `ordens-servico`, `produtos`, `super-admin-dashboard` e `unidades-fisicas`, em `backend/test/*.persistence.e2e-spec.ts`.
- Evidências: este `docs/testes/issue-79-ci-contratos-homologacao.md`.

A comparação por conteúdo confirmou que os arquivos de código locais são idênticos aos da cópia testada. O manifesto SHA-256 correspondente está em `tested-code-manifest.json`, no diretório temporário de evidências. `backend/package.json`, `backend/package-lock.json` e `backend/prisma/schema.prisma` continuam idênticos a `888effe`; nenhuma migration, workflow, configuração permanente de testes ou documento normativo foi alterado. O lockfile preexistente do frontend também foi conferido por SHA-256 nesta retomada. O diff foi revisado e a verificação de whitespace foi executada ao encerrar a edição.

### Parecer e proposta de commits — sem execução

**Validação local completa aprovada**, com zero testes reprovados. As evidências agora sustentam a compatibilidade do override restrito do Effect com os fluxos Prisma exercitados: configuração, geração, validação, migrations, Client, HTTP/E2E, persistência e imagens. A prontidão local permite submeter as correções à revisão do responsável e, após autorização, atualizar o PR #119.

O remoto foi reconfirmado ainda em `888effe`: frontend CI aprovado e backend CI reprovado naquele código publicado. **Não houve CI remoto das alterações locais**, pois não houve commit, push ou rerun. Após publicação autorizada, é obrigatório aguardar os checks do novo SHA antes de decidir o merge. O frontend integral não foi repetido: seu código versionado não foi alterado e a evidência remota permanece aplicável. Os testes locais não substituem o gate de infraestrutura final da #108, nem habilitam anexos privados em produção.

Divisão proposta para revisão e autorização posterior:

1. `fix(backend): measure attachment worker RSS after exec` — medição, IPC/lifecycle, fixture e regressões de RSS.
2. `perf(backend): reuse normalized pixels in attachment processing` — raster P3, preservação de alpha/pixels e métricas.
3. `perf(backend): batch product imports and audit writes` — consultas/gravações em lote e regressões de integridade/rollback.
4. `test(backend): coordinate email delivery during database setup` — helper de lifecycle, regressões e aplicação nos fixtures.
5. `docs(ci): record PR119 fixes and Linux validation` — este histórico e os resultados finais.

Alguns arquivos participam de mais de uma correção; essa divisão exigirá seleção de hunks, sem separar implementação e regressões necessárias. Nenhum staging, commit, push, merge, deploy ou alteração remota foi realizado. A publicação aguarda autorização do responsável.
