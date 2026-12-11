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