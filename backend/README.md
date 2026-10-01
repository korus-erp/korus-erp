# Korus — backend

API do Korus em NestJS 12 com Fastify, TypeScript (ES Modules), npm e Prisma 7.10.0 para PostgreSQL 18. A instalação local inspecionada usa NestJS 12.0.4, TypeScript 6.0.3, Node.js 24.15.0 e npm 11.12.1; consulte `package-lock.json` para as versões resolvidas. A fundação validada contém empresas, filiais, identidades, autenticação, sessões opacas, autorização e auditoria transacional, com migrações versionadas, criação atômica da empresa com sua primeira filial e políticas PostgreSQL RLS para isolamento por tenant. Produtos, estoque, vendas, caixa, ordens de serviço e a integração completa do frontend permanecem fora desta entrega.

## Instalação do zero

### Pré-requisitos e clone

Use Node.js 24, npm, Git, Docker e Docker Compose. O serviço usa a imagem PostgreSQL 18 declarada em `docker-compose.yaml`. As versões resolvidas do backend estão em `backend/package-lock.json` (NestJS 12.0.4, Fastify 12.0.4, Prisma 7.10.0 e TypeScript 6.0.3).

No Windows CMD:

```bat
git clone <URL_DO_REPOSITORIO> korus
cd /d %CD%\korus
if not exist .env copy .env.example .env
```

No Linux/macOS:

```sh
git clone <URL_DO_REPOSITORIO> korus
cd korus
cp -n .env.example .env
```

O Korus utiliza um único `.env` na raiz do repositório. O `.env.example` da raiz é a referência versionada única para Docker Compose, PostgreSQL, Prisma, backend e autenticação. Edite o `.env` local e substitua os valores ilustrativos sem versionar o arquivo. Na primeira inicialização de um volume vazio, o Compose executa `docker/postgres/init/10-korus-roles.sh`, cria `korus_migrator`, `korus_runtime` e o banco sombra configurado, e aplica os atributos restritos das roles. Não altere nem reprovisione um volume existente para aplicar essa preparação; nesse caso, valide o estado antes de continuar.

### Iniciar o PostgreSQL

Windows CMD:

```bat
docker compose up -d postgres
docker compose ps postgres
```

Linux/macOS:

```sh
docker compose up -d postgres
docker compose ps postgres
```

A porta é publicada somente em `127.0.0.1` e os dados ficam no volume `postgres_data`. Aguarde o estado `healthy` antes de continuar.

### Provisionamento inicial das identidades

O script versionado `docker/postgres/init/10-korus-roles.sh` é montado pelo Compose e executado somente na primeira inicialização de um volume vazio. Ele cria ou atualiza `korus_migrator`, `korus_runtime` e o banco sombra sem conceder `SUPERUSER`, `CREATEDB`, `CREATEROLE` ou `BYPASSRLS` ao runtime. As senhas são recebidas por variáveis do ambiente e não devem ser registradas na documentação, nos comandos ou nos logs.

Para um volume já existente, não execute comandos de reprovisionamento nem crie roles manualmente sem revisar o estado. Valide as roles com o comando abaixo e trate qualquer divergência como uma operação administrativa separada.

Abra uma sessão administrativa no Windows CMD:

```bat
docker compose exec -it postgres psql -U <POSTGRES_USER> -d <POSTGRES_DB>
```

Ou no Linux/macOS:

```sh
docker compose exec -it postgres psql -U <POSTGRES_USER> -d <POSTGRES_DB>
```

Valide os atributos das identidades, sem exibir senhas:

```sql
SELECT rolname, rolsuper, rolcreatedb, rolbypassrls FROM pg_roles WHERE rolname IN ('korus_runtime', 'korus_migrator');
```

O migrator cria e possui os objetos necessários às migrations; o runtime somente conecta e usa o schema com privilégios explícitos. As migrations concedem apenas os privilégios usados pela aplicação e a migration de RLS revoga concessões mais amplas que possam ter sido herdadas. Concessões padrão para objetos futuros não são aplicadas automaticamente: a política definitiva de cada novo modelo ainda precisa ser aprovada.

Saia com `\q`. Se qualquer identidade ou banco já existir, pare e revise o estado; não use `DROP ROLE`, `DROP DATABASE` ou comandos de reprovisionamento automático.

### Configurar o backend e instalar dependências

No Windows CMD, a partir da raiz:

```bat
cd backend
npm ci
npm run prisma:generate
```

No Linux/macOS, a partir da raiz:

```sh
cd backend
npm ci
npm run prisma:generate
```

O backend e a CLI Prisma carregam explicitamente o `.env` da raiz, independentemente do diretório corrente. `DATABASE_URL` deve usar `korus_runtime`; `MIGRATION_DATABASE_URL` deve usar `korus_migrator`; `SHADOW_DATABASE_URL` deve apontar para o banco sombra separado. `PORT` usa `3000` por padrão. Variáveis já definidas no processo têm precedência, o que permite aos runners isolados injetar credenciais temporárias sem usar o banco de desenvolvimento. O carregamento não imprime os valores.

`prisma generate` usa somente `backend/prisma/schema.prisma` e não precisa de conexão com PostgreSQL. O schema oficial contém os modelos de empresas, filiais, identidades, sessões e auditoria; `backend/prisma/migrations/` contém o histórico versionado de estrutura, integridade e RLS, além de `migration_lock.toml`.

### Iniciar e validar

Windows CMD:

```bat
npm run start:dev
```

Linux/macOS:

```sh
npm run start:dev
```

Em outro terminal, valide a API:

```text
GET http://127.0.0.1:3000/
GET http://127.0.0.1:3000/health
```

Os dois endpoints devem responder HTTP 200. Para confirmar uma conexão real com o PostgreSQL usando o runtime, execute no diretório raiz, informando a senha quando solicitada:

```bat
docker compose exec -it postgres psql -h 127.0.0.1 -U korus_runtime -W -d korus_dev -c "SELECT current_database(), current_user;"
```

O mesmo comando funciona no Linux/macOS. HTTP 200 não comprova uma consulta SQL; `/health` é independente de tabelas.

### Migrações seguras

`npm run prisma:migrate:status` apenas consulta o histórico e exige a URL do migrator. `npm run prisma:migrate:dev -- --name nome_da_mudanca` cria e aplica migrações no banco de desenvolvimento e usa o banco sombra, que pode ser redefinido. Execute primeiro em um banco descartável e somente quando houver um modelo aprovado. `npm run prisma:migrate:deploy` aplica migrações já versionadas no destino escolhido e não usa banco sombra. Não use `prisma db push` ou `prisma migrate reset` para evoluir o schema.

As migrations SQL versionadas em `backend/prisma/migrations/` introduzem os modelos, integridade, sessões, autorização, RLS e auditoria da fundação. Teste migrations primeiro em banco descartável e não as execute em `korus_dev` sem revisar o SQL, as permissões e o destino configurado.

### Problemas comuns

- **Compose não inicia:** confira o `.env` da raiz, `docker compose ps postgres` e se a porta configurada está livre. Um volume existente mantém as credenciais originais de sua primeira inicialização.
- **`.env` ausente:** copie `.env.example` para `.env` na raiz e substitua os placeholders localmente. Não crie um segundo arquivo de ambiente dentro de `backend/`.
- **Credencial inválida:** confirme o papel correspondente sem imprimir a URL. A API usa `korus_runtime`; migrações usam `korus_migrator`.
- **Banco sombra indisponível:** confirme que `korus_shadow` existe, pertence a `korus_migrator` e não é o mesmo banco de `MIGRATION_DATABASE_URL`.
- **Permissão insuficiente:** não troque a API para o migrator. Verifique `CONNECT`, `USAGE`, `CREATE` e ACLs no banco correto; privilégios padrão precisam de aprovação por modelo.
- **Porta HTTP ocupada:** altere `PORT` no `.env` da raiz ou no ambiente do processo e reinicie a API.

## Configuração

Na raiz, copie `.env.example` para `.env` somente se o arquivo local ainda não existir e substitua os placeholders localmente. O arquivo é ignorado pelo Git. A API e a CLI Prisma leem explicitamente esse arquivo usando o parser nativo do Node.js 24: a API importa `PORT`, `DATABASE_URL`, `AUTH_TRUSTED_ORIGINS` e `AUTH_COOKIE_SECURE`; a CLI importa `MIGRATION_DATABASE_URL` e `SHADOW_DATABASE_URL`. Variáveis já definidas no processo têm precedência. O carregamento não imprime seus valores. Nunca copie URLs reais para o repositório.

| Variável | Uso |
| --- | --- |
| `PORT` | Porta HTTP; padrão `3000`, aceita inteiros de 1 a 65535. |
| `DATABASE_URL` | Somente API; usuário `korus_runtime`. |
| `MIGRATION_DATABASE_URL` | Somente Prisma CLI; usuário `korus_migrator`. |
| `SHADOW_DATABASE_URL` | Somente `prisma migrate dev`; banco sombra distinto, também com `korus_migrator`. |

As URLs devem apontar para PostgreSQL e conter usuário, senha, host e banco; caracteres especiais da senha devem ser codificados na URL. A API rejeita URL ausente ou usuário diferente de `korus_runtime`; a configuração Prisma rejeita usuário diferente de `korus_migrator` nas URLs de migração e sombra, além de rejeitar o mesmo banco para migração e sombra. As mensagens de validação não imprimem as URLs. `DATABASE_URL` não aparece na configuração da CLI; `MIGRATION_DATABASE_URL` não é lida pela API. Configure valores reais somente no ambiente local, nunca na documentação ou nos logs.

## Banco sombra no desenvolvimento

O usuário `korus_migrator` não possui `CREATEDB`. O comando `migrate dev` precisa de um banco sombra dedicado, que o script de inicialização cria como `KORUS_SHADOW_DB` com proprietário `korus_migrator` durante a primeira inicialização de um volume vazio. Não use `korus_dev` nem qualquer banco com dados importantes como sombra: o Prisma limpa o banco sombra ao executar `migrate dev`. Em um volume já existente, confirme a presença e o proprietário do banco antes de executar o comando; não crie ou altere privilégios automaticamente. O deploy usa `migrate deploy` e dispensa banco sombra.

## Prisma e migrações

Os scripts existentes devem ser executados em `backend/`. Os dois primeiros não alteram o banco; `migrate:dev` e `migrate:deploy` **alteram o banco apontado por `MIGRATION_DATABASE_URL`**:

```bat
npm run prisma:generate
npm run prisma:migrate:status
npm run prisma:migrate:dev -- --name nome_da_mudanca
npm run prisma:migrate:deploy
```

`prisma:generate` gera o client em `src/generated/prisma` sem conectar ao banco. `npm run build` o gera novamente antes de compilar. `migrate:status` consulta o estado das migrações; verifique visualmente o banco selecionado antes de executar. `migrate:dev` cria e aplica migrações no banco de desenvolvimento e usa o banco sombra, que pode ser redefinido pelo Prisma. Execute-o somente após conferir as duas URLs e revisar o schema. No Prisma 7, execute `prisma:generate` depois de `migrate:dev` quando gerar novo modelo. `migrate:deploy` aplica somente migrações versionadas, com credencial de migração, no ambiente escolhido. Não use `prisma db push` para evoluir o schema.

`prisma/migrations/migration_lock.toml` registra o provedor do histórico versionado. A migration `20260926010000_enable_tenant_rls/migration.sql` protege `empresas`, `filiais`, `usuarios`, `usuario_credenciais` e `usuario_filial_historico`. Todas as policies são `FOR ALL` e declaram simultaneamente `USING` e `WITH CHECK`; as credenciais são isoladas pelo vínculo com o usuário. RLS é habilitado e forçado nessas tabelas. O `korus_migrator`, proprietário dos objetos e não usado pela API, recebe policy explícita para migrações; o `korus_runtime` continua sem ownership, `BYPASSRLS`, `CREATE` ou privilégios DDL. Novas migrations devem ser revisadas e testadas em PostgreSQL descartável antes de qualquer destino autorizado.

Classificação das tabelas atuais para RLS:

- **Tenant-scoped:** `empresas` (o próprio `id` identifica o tenant), `filiais` e `usuario_filial_historico`. O histórico também valida que o usuário vinculado pertence à mesma empresa.
- **Regra especial:** `usuarios` mistura identidades de tenant e identidades globais; o runtime acessa somente linhas com `empresa_id` igual ao contexto, portanto registros globais de Super Admin permanecem inacessíveis até existir um fluxo global autorizado. `usuario_credenciais` deriva o tenant do respectivo usuário.
- **Globais:** nenhuma outra tabela persistida existente é liberada ao runtime nesta etapa. A migration não cria acesso global implícito.

## Execução e ciclo de vida

```bat
npm run start:dev
npm run build
npm run start:prod
```

O bootstrap usa `FastifyAdapter` e `enableShutdownHooks()` do NestJS. O módulo de banco mantém um pool `pg` e um Prisma Client privados, conecta durante a inicialização e desconecta e fecha o pool no encerramento. Falha de conexão ou de escuta interrompe a inicialização, fecha a aplicação e define código de saída `1`. Porta ocupada tem mensagem específica; outras falhas recebem mensagem genérica para evitar expor detalhes internos. `Ctrl+C` aciona o encerramento gracioso.

`npm run start` também inicia a API sem modo de observação; `start:prod` pressupõe um build prévio. Em outro CMD, consulte `curl -i http://127.0.0.1:3000/` e `curl -i http://127.0.0.1:3000/health` (ajuste a porta se `PORT` for diferente).

`GET /` responde `Hello World!`. `GET /health` responde `{"status":"ok"}` e não consulta tabelas. O módulo de banco tenta conectar durante a inicialização, mas HTTP 200 nesses endpoints **não comprova uma consulta real ao PostgreSQL**, permissões de tabela nem isolamento RLS. O client não é exportado pelo módulo de infraestrutura a módulos operacionais. As suítes de persistência comprovam em PostgreSQL real que o contexto de tenant é aplicado na mesma transação e conexão, não vaza após commit ou rollback e restringe as tabelas protegidas mesmo quando a consulta omite filtros manuais.

### Autenticação e autorização da fundação

A fundação disponibiliza `POST /auth/login`, `GET /auth/session` e `POST /auth/logout`. O login usa sessão opaca persistida no PostgreSQL, com uma sessão válida por usuário, revogação no segundo login, expiração por 15 minutos de inatividade e cookie protegido. A autorização revalida sessão, perfil, empresa, filial e estados de conta; as rotas `/authorization/example` são probes de demonstração da infraestrutura, não CRUDs completos dos módulos do produto. Convites, redefinição de senha e os fluxos administrativos completos permanecem dependentes de suas implementações próprias.

## Verificação segura, sem alterar o banco

Em `backend/`:

```bat
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:status
npm run prisma:migrate:deploy
npm test
npm run test:e2e
npm run test:persistence
npm run test:persistence:clean
npm run test:persistence:isolated
npm run test:persistence:regression
npm run lint
npm run typecheck
npm run build
```

Os testes unitários usam mocks para o ciclo de vida. Os testes HTTP desta seção substituem o provider de banco; eles não comprovam persistência ou RLS reais. As suítes `test:persistence*` usam PostgreSQL conforme a variante executada. Para testar manualmente o servidor com `DATABASE_URL` de runtime válido, execute `npm run start` e consulte os endpoints indicados acima. HTTP 200 não demonstra consulta SQL real. `npm run prisma:migrate:status` é uma consulta de estado, mas exige a URL do migrator e conexão ao banco selecionado.

### Prova reproduzível em banco limpo

O comando recomendado para a prova isolada da fundação cria um projeto Docker Compose exclusivo, usa credenciais geradas somente para a execução, publica o PostgreSQL em uma porta aleatória de `127.0.0.1`, aplica todas as migrations versionadas, executa a suíte e remove o contêiner e o volume ao final:

```bat
npm run test:persistence:isolated
```

O Docker precisa estar iniciado, mas o comando não depende dos valores de desenvolvimento do `.env` da raiz nem usa o banco local: o runner injeta credenciais e URLs temporárias com precedência. O nome único do projeto Compose impede compartilhamento de contêiner, rede ou volume entre execuções. A porta é descoberta depois que o contêiner fica saudável; as URLs do migrator e do runtime são fornecidas somente ao processo de teste e não são impressas.

Para demonstrar que a suíte detecta uma regressão relevante de isolamento, execute:

```bat
npm run test:persistence:regression
```

Esse comando primeiro exige que a suíte completa passe no banco limpo. Em seguida, desabilita controladamente o RLS apenas da tabela `filiais`, executa novamente o cenário bidirecional de leitura e exige que ele falhe ao enxergar a filial do outro tenant. Por fim, restaura o RLS e exige que o mesmo cenário volte a passar. A saída intermediária com `1 failed` é a evidência esperada da mutação; o comando completo só termina com código zero quando a falha é detectada, a proteção é restaurada e a confirmação final passa. O banco continua sendo removido ao final.

Para usar um PostgreSQL descartável já provisionado, `npm run test:persistence` aplica migrations pendentes e executa a suíte. A variante abaixo acrescenta a exigência de schema `public` inicialmente vazio:

```bat
npm run test:persistence:clean
```

Esses dois comandos manuais exigem `TEST_DATABASE_URL` com `korus_runtime` e `TEST_MIGRATION_DATABASE_URL` com `korus_migrator`, ambas apontando para o mesmo banco cujo nome contenha `test`. Antes de `prisma migrate deploy`, a variante `clean` verifica que o schema `public` não contém tabelas, views, sequences ou foreign tables. Se qualquer objeto já existir, a prova falha em vez de reutilizar silenciosamente um banco migrado.

Crie o banco descartável em um projeto Docker Compose isolado e volume novo. O `docker-compose.yaml` provisiona as roles restritas e o banco sombra durante a primeira inicialização. Use uma porta e um nome de projeto exclusivos, configure as URLs de teste somente no ambiente local e remova o projeto com `docker compose --project-name <nome> down --volumes` depois da evidência. Nunca aponte o comando clean para desenvolvimento, homologação ou produção.

A evidência válida deve mostrar, na mesma execução, as migrations do histórico sendo aplicadas e as suítes de persistência aprovadas. A fundação confirma leitura própria e bloqueio cruzado nos dois sentidos sem filtros explícitos de `empresa_id`, escrita legítima e rejeição de escrita incompatível, ausência e invalidade de contexto, rollback, troca sequencial de tenant, reutilização e concorrência de conexões, privilégios restritos do runtime, autenticação, sessões, autorização por perfil/empresa/filial e auditoria transacional. Produtos, estoque, vendas, caixa, ordens de serviço e os demais módulos ainda não implementados continuam fora do escopo desta validação.

Ao usar a variante manual `clean`, uma segunda execução contra o mesmo banco deve falhar na verificação de schema vazio; isso impede apresentar um banco reutilizado como prova limpa. Nos comandos isolados, cada execução começa com outro projeto e volume, portanto execuções consecutivas são independentes.

**Resultado da validação da Sprint 01 em 30/09/2026:** PostgreSQL 18 iniciado em projeto Docker isolado; as 9 migrations versionadas aplicadas em banco vazio; 103/103 testes de persistência aprovados. A prova de sensibilidade removeu temporariamente o RLS de `filiais`, detectou a falha esperada no teste bidirecional, restaurou a proteção e confirmou o cenário novamente. Também passaram `npm run test:e2e` (27/27), `npm test` (133/133), typecheck, lint, build e `prisma:validate`. O comando isolado removeu o contêiner, a rede e o volume exclusivos da execução. Essa evidência valida a fundação técnica e não encerra o MVP nem comprova os módulos explicitamente fora do escopo acima.

## Validação em bancos descartáveis e privilégios

A prova da Issue 03 usou `korus_prisma_verify`, `korus_prisma_verify_shadow` e `korus_prisma_verify_deploy`, previamente provisionados. Uma migração de prova localizada somente em `node_modules/.cache/korus-prisma-verify/` foi aplicada com `migrate dev` no primeiro banco, usando o segundo como sombra, e com `migrate deploy` no terceiro. Esse diretório é temporário e ignorado pelo Git; **não** integra `prisma/schema.prisma` nem o histórico oficial `prisma/migrations/`. A migration oficial atual de empresas e filiais é independente daquela prova temporária.

Nos dois bancos de prova, a tabela da migração pertence a `korus_migrator`. O runtime não possui `CREATE`, `SUPERUSER` ou `BYPASSRLS`. Em `korus_prisma_verify`, foram configurados privilégios padrão de `SELECT`/`INSERT` para novas tabelas e `USAGE` para novas sequências criadas por `korus_migrator` em `public`; a tabela de prova, já existente, recebeu `SELECT`/`INSERT` explicitamente. Um login real de `korus_runtime` conseguiu executar `INSERT` e `SELECT` durante o teste com uma tabela auxiliar `SERIAL`. O `ROLLBACK` foi confirmado, a tabela auxiliar foi removida e a tabela de prova e o histórico da migração permaneceram intactos. O banco `korus_prisma_verify_deploy` não recebeu essas concessões no teste final de permissões.

`ALTER DEFAULT PRIVILEGES` vale por banco, identidade que cria o objeto e schema, e **não** concede privilégios retroativamente a tabelas já criadas. O diagnóstico de `korus_dev` encontrou privilégios padrão mais amplos para objetos futuros criados por `korus_migrator` em `public`: `SELECT`, `INSERT`, `UPDATE` e `DELETE` em tabelas; `USAGE` e `SELECT` em sequências. **Essa configuração precisa de revisão e aprovação da política de acesso de cada novo modelo antes da criação de novas tabelas sensíveis.** A migration de RLS revoga e reaplica os privilégios mínimos das tabelas atuais, mas não altera privilégios padrão para objetos futuros. Não conceda ownership, `CREATE` ou `BYPASSRLS` ao runtime.

Antes de aplicar uma migration oficial, verifique `MIGRATION_DATABASE_URL`, o estado com `npm run prisma:migrate:status` e o SQL versionado. Teste primeiro em bancos descartáveis e aplique no destino autorizado somente após revisão. Não execute migrations ou resets em `korus_dev` sem autorização explícita.

## Solução de problemas

- **`.env` ausente ou incompleto:** a API exige `DATABASE_URL`; a CLI exige `MIGRATION_DATABASE_URL` ao conectar. Confira o `.env` único na raiz ou as variáveis definidas no processo.
- **Credenciais inválidas:** confirme separadamente usuário, senha codificada na URL e banco. A API deve usar `korus_runtime`; a CLI, `korus_migrator`. Não publique a URL para diagnosticar o erro.
- **Banco indisponível:** confira `docker compose ps postgres` na raiz, host/porta, banco existente e acesso TCP. O processo da API falha ao iniciar se não conseguir conectar.
- **Permissão insuficiente:** `korus_runtime` não pode criar objetos e, sem concessão explícita, pode não conseguir consultar ou inserir nas tabelas. Verifique privilégios efetivos de schema, tabela e sequência no banco correto; não troque a API para a conta do migrator. Permissões futuras não corrigem objetos já existentes.

## Alertas de dependências

O `npm audit` consultado nesta issue reportou 9 entradas: 6 altas, 1 moderada e 2 baixas. `prisma@7.10.0` traz `deepmerge-ts` via `@prisma/config` e `mysql2` via CLI; os avisos incluem exaustão de pilha em merge recursivo e problemas no protocolo MySQL. A API usa PostgreSQL, não MySQL, mas as dependências permanecem no pacote de desenvolvimento e os alertas continuam abertos. `@nestjs/mau` também traz alertas transitivos em `undici`/`tmp`. O relatório automático sugere Prisma 6.19.3, o que contraria a versão 7 aprovada e não foi aplicado. Reavaliar versões corrigidas compatíveis e a exposição real da CLI em tarefa própria; não considerar vulnerabilidades resolvidas. Não executar `npm audit fix --force` sem decisão da equipe.
