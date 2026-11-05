# Korus — backend

API do Korus em NestJS 12 com Fastify, TypeScript (ES Modules), npm e Prisma 7 para PostgreSQL 18. Consulte `package-lock.json` para versões resolvidas; as versões de Node/npm citadas neste guia são evidência histórica, não requisito mínimo atual. A fundação validada contém empresas, filiais, identidades, autenticação, sessões opacas, autorização e auditoria transacional. A árvore atual também contém módulos e migrações de Super Admin, convites, categorias, produtos, unidades físicas, locais, estoque e configuração SMTP, com testes de persistência escritos. Vendas, reservas, caixa, ordens de serviço e assinaturas não têm módulo de negócio identificado. A validação de cada avanço posterior exige evidência própria; testes não foram executados nesta revisão documental.

## Instalação do zero

Para o tutorial completo de onboarding local (clone, dependências, banco de dados, frontend e backend), consulte o [Guia de Execução Local no README principal](../README.md#executando-localmente).

Os tópicos a seguir detalham as responsabilidades específicas do backend e do Prisma.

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
- **Regra especial:** `usuarios` mistura identidades de tenant e identidades globais; fluxos globais de Super Admin posteriores usam autorização específica. `usuario_credenciais` deriva o tenant do respectivo usuário.
- **Outras tabelas:** a lista acima descreve a migration inicial, não o inventário atual. Consulte as migrations posteriores e suas políticas específicas antes de afirmar cobertura RLS ou privilégios de qualquer tabela.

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

A API disponibiliza `POST /auth/login`, `GET /auth/session` e `POST /auth/logout`. O login usa sessão opaca persistida no PostgreSQL, com uma sessão válida por usuário, revogação no segundo login, expiração por 15 minutos de inatividade e cookie protegido. A autorização revalida sessão, perfil, empresa, filial e estados de conta. Também há código para convites administrativos, ativação e redefinição de senha; os contratos específicos estão em `src/administradores/CONVITES.md` e `src/auth/AUTENTICACAO.md`. As rotas `/authorization/example` são probes da infraestrutura.

### Bootstrap manual do primeiro Super Admin

O primeiro Super Admin é provisionado por um comando operacional explícito. Ele
não é executado por migrations, Docker Compose, instalação, `npm start` ou pelo
bootstrap HTTP. Antes de usá-lo, aplique as migrations revisadas no destino,
confirme que o `.env` único da raiz contém `MIGRATION_DATABASE_URL` da role
`korus_migrator` e execute o comando em terminal privado a partir de `backend/`:

```bat
npm run bootstrap:super-admin
```

O comando não aceita argumentos. Nome e e-mail são lidos interativamente, a
operação exige a confirmação literal `PROVISIONAR`, e senha e confirmação são
lidas sem eco no terminal. Não use redirecionamento, histórico de shell, variável
`NEXT_PUBLIC_*`, URL, argumento ou arquivo versionado para a senha. A URL
administrativa nunca é impressa e deve ser diferente da `DATABASE_URL` de
runtime.

O comando exige efetivamente a role `korus_migrator`, usa o mesmo scrypt da
autenticação e cria identidade global `SUPER_ADMIN`, credencial e evento de
auditoria na mesma transação. Um lock consultivo transacional serializa execuções
concorrentes. Se qualquer Super Admin já existir, termina sem criar conta e sem
alterar senha; se o e-mail pertencer a outra identidade, falha sem alteração.
Não há criação de sessão durante o provisionamento.

Para confirmar sem revelar dados pessoais ou credenciais, faça uma consulta
administrativa somente leitura que conte identidades `SUPER_ADMIN` com estado
`ATIVA`, habilitadas, sem Empresa/Filial e com credencial associada. Não selecione
`senha_hash`, e-mail, tokens ou sessões. Em seguida, valide o login pelo fluxo HTTP
normal. Se já existir Super Admin incompleto ou inacessível, não tente corrigir
reexecutando o comando: ele é deliberadamente idempotente e não redefine senha.
Use somente um procedimento corretivo separado, autorizado e auditado.

Em produção, restrinja acesso ao terminal e à credencial de migração, confirme o
banco de destino sem imprimir sua URL, mantenha backup e trilha operacional e
execute o comando uma única vez por ambiente. O mecanismo não substitui os
futuros fluxos cotidianos de convite, ativação, criação de administradores ou
recuperação de senha.

## Verificação e validação do backend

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

A evidência válida deve mostrar, na mesma execução, as migrations do histórico sendo aplicadas e as suítes de persistência aprovadas. A prova histórica da fundação confirma leitura própria e bloqueio cruzado nos dois sentidos sem filtros explícitos de `empresa_id`, escrita legítima e rejeição de escrita incompatível, ausência e invalidade de contexto, rollback, troca sequencial de tenant, reutilização e concorrência de conexões, privilégios restritos do runtime, autenticação, sessões, autorização por perfil/empresa/filial e auditoria transacional. Essa prova não valida os módulos adicionados depois. Consulte os testes específicos de catálogo, estoque, unidades e locais; vendas, caixa e OS ainda não têm módulo de negócio identificado.

Ao usar a variante manual `clean`, uma segunda execução contra o mesmo banco deve falhar na verificação de schema vazio; isso impede apresentar um banco reutilizado como prova limpa. Nos comandos isolados, cada execução começa com outro projeto e volume, portanto execuções consecutivas são independentes.

**Resultado histórico da validação da Sprint 01 em 30/09/2026:** PostgreSQL 18 iniciado em projeto Docker isolado; as 9 migrations então versionadas aplicadas em banco vazio; 103/103 testes de persistência aprovados. A prova de sensibilidade removeu temporariamente o RLS de `filiais`, detectou a falha esperada no teste bidirecional, restaurou a proteção e confirmou o cenário novamente. Também passaram `npm run test:e2e` (27/27), `npm test` (133/133), typecheck, lint, build e `prisma:validate`. O comando isolado removeu o contêiner, a rede e o volume exclusivos da execução. Essa evidência valida a fundação técnica no marco citado e não encerra o MVP nem comprova módulos posteriores.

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
