# Korus — backend

API do Korus em NestJS 12 com Fastify, TypeScript (ES Modules), npm e Prisma 7.10.0 para PostgreSQL 18. A instalação local inspecionada usa NestJS 12.0.4, TypeScript 6.0.3, Node.js 24.15.0 e npm 11.12.1; consulte `package-lock.json` para as versões resolvidas. Ainda não há modelos oficiais, tabelas da aplicação, políticas RLS, autenticação ou módulos de negócio.

## Pré-requisitos e instalação

Node.js 24, npm e Docker com Docker Compose para o PostgreSQL 18 definido em `docker-compose.yaml`. Na raiz do repositório, prepare o `.env` do Compose a partir de `.env.example` **somente se ele ainda não existir**; preencha `POSTGRES_USER`, `POSTGRES_PASSWORD` e `POSTGRES_DB` localmente. Não use valores ilustrativos como senha. Em seguida, no CMD:

```bat
if not exist .env copy .env.example .env
docker compose up -d postgres
docker compose ps postgres
cd backend
if not exist .env copy .env.example .env
npm ci
npm run prisma:generate
```

O Compose publica a porta PostgreSQL somente em `127.0.0.1` e mantém os dados no volume `postgres_data`. `POSTGRES_USER`, `POSTGRES_PASSWORD` e `POSTGRES_DB` configuram a inicialização do contêiner e seu banco inicial; não são as credenciais da API nem da CLI Prisma. As identidades `korus_runtime` e `korus_migrator` são provisionadas separadamente, por intervenção administrativa. Alterar o `.env` do Compose não reprovisiona automaticamente um volume já inicializado. Não use a conta administrativa na API ou nas migrações.

## Configuração

No CMD em `backend/`, copie `backend/.env.example` para `backend/.env` **somente se o arquivo local ainda não existir** (`if not exist .env copy .env.example .env`) e substitua os valores ilustrativos localmente. O arquivo é ignorado pelo Git. A API e a CLI Prisma leem explicitamente `backend/.env` quando ele existe, usando o parser nativo do Node.js 24. A API importa apenas `PORT` e `DATABASE_URL`; a CLI importa apenas `MIGRATION_DATABASE_URL` e `SHADOW_DATABASE_URL`. Variáveis já definidas no processo têm precedência; se o arquivo não existir, configure-as no ambiente de execução. O carregamento não imprime seus valores. Nunca copie URLs reais para o repositório.

| Variável | Uso |
| --- | --- |
| `PORT` | Porta HTTP; padrão `3000`, aceita inteiros de 1 a 65535. |
| `DATABASE_URL` | Somente API; usuário `korus_runtime`. |
| `MIGRATION_DATABASE_URL` | Somente Prisma CLI; usuário `korus_migrator`. |
| `SHADOW_DATABASE_URL` | Somente `prisma migrate dev`; banco sombra distinto, também com `korus_migrator`. |

As URLs devem apontar para PostgreSQL e conter usuário, senha, host e banco; caracteres especiais da senha devem ser codificados na URL. A API rejeita URL ausente ou usuário diferente de `korus_runtime`; a configuração Prisma rejeita usuário diferente de `korus_migrator` nas URLs de migração e sombra, além de rejeitar o mesmo banco para migração e sombra. As mensagens de validação não imprimem as URLs. `DATABASE_URL` não aparece na configuração da CLI; `MIGRATION_DATABASE_URL` não é lida pela API. Configure valores reais somente no ambiente local, nunca na documentação ou nos logs.

## Banco sombra no desenvolvimento

O usuário `korus_migrator` não possui `CREATEDB`. O comando `migrate dev` precisa de um banco sombra dedicado. Um administrador do PostgreSQL deve executar, uma única vez, em uma sessão `psql` conectada ao banco `postgres`:

```sql
CREATE DATABASE korus_shadow OWNER korus_migrator;
```

Isso concede propriedade somente sobre `korus_shadow`, sem `CREATEDB`, superusuário ou `BYPASSRLS`. Não use `korus_dev` nem qualquer banco com dados importantes como sombra: o Prisma limpa o banco sombra ao executar `migrate dev`. Para abrir a sessão administrativa pelo Compose, a partir da raiz do repositório, execute `docker compose exec postgres sh` e, dentro do contêiner, `psql -U "$POSTGRES_USER" -d postgres`. Esse passo altera o cluster e deve ser feito pelo responsável pelo ambiente. O deploy usa `migrate deploy` e dispensa banco sombra.

## Prisma e migrações

Os scripts existentes devem ser executados em `backend/`. Os dois primeiros não alteram o banco; os dois últimos **alteram o banco apontado por `MIGRATION_DATABASE_URL`**:

```bat
npm run prisma:generate
npm run prisma:migrate:status
npm run prisma:migrate:dev -- --name nome_da_mudanca
npm run prisma:migrate:deploy
```

`prisma:generate` gera o client em `src/generated/prisma` sem conectar ao banco. `npm run build` o gera novamente antes de compilar. `migrate:status` consulta o estado das migrações; verifique visualmente o banco selecionado antes de executar. `migrate:dev` cria e aplica migrações no banco de desenvolvimento e usa o banco sombra, que pode ser redefinido pelo Prisma. Execute-o somente após conferir as duas URLs e revisar o schema. No Prisma 7, execute `prisma:generate` depois de `migrate:dev` quando gerar novo modelo. `migrate:deploy` aplica somente migrações versionadas, com credencial de migração, no ambiente escolhido. Não use `prisma db push` para evoluir o schema.

`prisma/migrations/migration_lock.toml` prepara o histórico versionado. Não há migração SQL **oficial** nesta issue porque o schema ainda não contém modelos. A primeira migração deve ser criada e revisada na issue que introduzir o primeiro modelo real; não crie tabela fictícia ou migração vazia no histórico oficial. Migrações serão testadas antes em PostgreSQL descartável.

## Execução e ciclo de vida

```bat
npm run start:dev
npm run build
npm run start:prod
```

O bootstrap usa `FastifyAdapter` e `enableShutdownHooks()` do NestJS. O módulo de banco mantém um pool `pg` e um Prisma Client privados, conecta durante a inicialização e desconecta e fecha o pool no encerramento. Falha de conexão ou de escuta interrompe a inicialização, fecha a aplicação e define código de saída `1`. Porta ocupada tem mensagem específica; outras falhas recebem mensagem genérica para evitar expor detalhes internos. `Ctrl+C` aciona o encerramento gracioso.

`npm run start` também inicia a API sem modo de observação; `start:prod` pressupõe um build prévio. Em outro CMD, consulte `curl -i http://127.0.0.1:3000/` e `curl -i http://127.0.0.1:3000/health` (ajuste a porta se `PORT` for diferente).

`GET /` responde `Hello World!`. `GET /health` responde `{"status":"ok"}` e não consulta tabelas. O módulo de banco tenta conectar durante a inicialização, mas HTTP 200 nesses endpoints **não comprova uma consulta real ao PostgreSQL**, permissões de tabela nem isolamento RLS. O client não é exportado pelo módulo de infraestrutura a módulos operacionais; o acesso futuro a dados de tenant deverá ocorrer por componentes controlados, com contexto RLS na mesma transação e conexão das consultas. Esta issue não comprova esse fluxo.

## Verificação segura, sem alterar o banco

Em `backend/`:

```bat
npm run prisma:generate
npm test
npm run test:e2e
npm run lint
npm run build
```

Os testes unitários usam mocks para o ciclo de vida. Os testes HTTP substituem o provider de banco; nenhum deles conecta ao PostgreSQL. Para testar manualmente o servidor com `DATABASE_URL` de runtime válido, execute `npm run start` e consulte os endpoints indicados acima. HTTP 200 não demonstra consulta SQL real. `npm run prisma:migrate:status` é uma consulta de estado, mas exige a URL do migrator e conexão ao banco selecionado.

## Validação em bancos descartáveis e privilégios

A prova da Issue 03 usou `korus_prisma_verify`, `korus_prisma_verify_shadow` e `korus_prisma_verify_deploy`, previamente provisionados. Uma migração de prova localizada somente em `node_modules/.cache/korus-prisma-verify/` foi aplicada com `migrate dev` no primeiro banco, usando o segundo como sombra, e com `migrate deploy` no terceiro. Esse diretório é temporário e ignorado pelo Git; **não** integra `prisma/schema.prisma` nem o histórico oficial `prisma/migrations/`. Após sua remoção, os comandos dessa prova deixam de estar disponíveis. A primeira migração oficial permanece condicionada a um modelo aprovado.

Nos dois bancos de prova, a tabela da migração pertence a `korus_migrator`. O runtime não possui `CREATE`, `SUPERUSER` ou `BYPASSRLS`. Em `korus_prisma_verify`, foram configurados privilégios padrão de `SELECT`/`INSERT` para novas tabelas e `USAGE` para novas sequências criadas por `korus_migrator` em `public`; a tabela de prova, já existente, recebeu `SELECT`/`INSERT` explicitamente. Um login real de `korus_runtime` conseguiu executar `INSERT` e `SELECT` durante o teste com uma tabela auxiliar `SERIAL`. O `ROLLBACK` foi confirmado, a tabela auxiliar foi removida e a tabela de prova e o histórico da migração permaneceram intactos. O banco `korus_prisma_verify_deploy` não recebeu essas concessões no teste final de permissões.

`ALTER DEFAULT PRIVILEGES` vale por banco, identidade que cria o objeto e schema, e **não** concede privilégios retroativamente a tabelas já criadas. O diagnóstico de `korus_dev` encontrou privilégios padrão mais amplos para objetos futuros criados por `korus_migrator` em `public`: `SELECT`, `INSERT`, `UPDATE` e `DELETE` em tabelas; `USAGE` e `SELECT` em sequências. **Essa configuração precisa de revisão e aprovação da política de acesso por modelo antes da criação de tabelas sensíveis.** A prova de permissões verifica ACLs e operações SQL com o runtime, mas não valida políticas RLS, contexto de tenant ou isolamento entre empresas. Não conceda ownership, `CREATE` ou `BYPASSRLS` ao runtime; os testes de RLS pertencem à Issue 06.

Antes de uma migração oficial, verifique `MIGRATION_DATABASE_URL`, o estado com `npm run prisma:migrate:status` e o SQL versionado. Teste primeiro em bancos descartáveis; aplique no destino autorizado somente após revisão. Não execute migrações ou resets em `korus_dev` nesta Issue 03.

## Solução de problemas

- **`.env` ausente ou incompleto:** a API exige `DATABASE_URL`; a CLI exige `MIGRATION_DATABASE_URL` ao conectar. Confira se o arquivo está em `backend/` ou se as variáveis foram definidas no processo. O `.env` do Compose, na raiz, tem outra finalidade.
- **Credenciais inválidas:** confirme separadamente usuário, senha codificada na URL e banco. A API deve usar `korus_runtime`; a CLI, `korus_migrator`. Não publique a URL para diagnosticar o erro.
- **Banco indisponível:** confira `docker compose ps postgres` na raiz, host/porta, banco existente e acesso TCP. O processo da API falha ao iniciar se não conseguir conectar.
- **Permissão insuficiente:** `korus_runtime` não pode criar objetos e, sem concessão explícita, pode não conseguir consultar ou inserir nas tabelas. Verifique privilégios efetivos de schema, tabela e sequência no banco correto; não troque a API para a conta do migrator. Permissões futuras não corrigem objetos já existentes.

## Alertas de dependências

O `npm audit` consultado nesta issue reportou 9 entradas: 6 altas, 1 moderada e 2 baixas. `prisma@7.10.0` traz `deepmerge-ts` via `@prisma/config` e `mysql2` via CLI; os avisos incluem exaustão de pilha em merge recursivo e problemas no protocolo MySQL. A API usa PostgreSQL, não MySQL, mas as dependências permanecem no pacote de desenvolvimento e os alertas continuam abertos. `@nestjs/mau` também traz alertas transitivos em `undici`/`tmp`. O relatório automático sugere Prisma 6.19.3, o que contraria a versão 7 aprovada e não foi aplicado. Reavaliar versões corrigidas compatíveis e a exposição real da CLI em tarefa própria; não considerar vulnerabilidades resolvidas. Não executar `npm audit fix --force` sem decisão da equipe.
