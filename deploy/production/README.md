# Korus — pacote candidato de deploy de produção (AWS Ohio)

**Estado:** preparado para revisão. O responsável informou que o ambiente GitHub `production` e o usuário IAM de deploy estão configurados; este pacote NÃO foi testado em Docker ou na EC2, nem o workflow foi executado por esta revisão.

## Conteúdo

- `backend/Dockerfile` e `backend/.dockerignore`: imagem de runtime e imagem de migrations.
- `backend/src/bootstrap.ts` e `backend/src/bootstrap.spec.ts`: ajuste mínimo do NestJS para escutar na rede do contêiner em produção e teste unitário.
- `deploy/production/compose.yaml`: PostgreSQL 18, NestJS, Prisma migrator e volume persistente, sem publicar 5432.
- `docker/postgres/init/10-korus-roles.sh`: script **já existente** do repositório, transferido ao servidor pelo workflow sem duplicá-lo.
- `deploy/production/.env.example`: configurações sem valores secretos para criar `/opt/korus/.env`.
- `deploy/production/deploy.sh`: pull ECR, migrations e atualização da API, com verificação HTTP e rollback de imagem.
- `.github/workflows/backend-ci.yml`: validação independente em Pull Requests para `developer` e `main` (sem credenciais AWS nem deploy).
- `.github/workflows/backend-production.yml`: testes, build, publicação ECR e comando SSM somente por disparo manual na `main`, sujeitos ao ambiente GitHub `production`.
- `aws/github-deploy-permissions.json`: modelo de permissões restritas para o usuário IAM de deploy. `aws/github-oidc-trust.json` é referência legada de OIDC e não é usado pelo workflow atual.

## Pré-requisitos e avisos

1. ECR privado `905444006279.dkr.ecr.us-east-2.amazonaws.com/korus/backend` já criado, com tags imutáveis.
2. EC2 `i-051cbcdc22f7987e7`, Amazon Linux 2023, Docker Compose V2 e AWS CLI, IAM Role de instância com SSM e ECR pull.
3. HTTPS Nginx `api-korus.sejafluxo.com` apontando para `127.0.0.1:3333`.
4. O usuário IAM `korus-github-deploy` deve ter somente as permissões necessárias para publicar em `korus/backend` no ECR e enviar/consultar o comando SSM na instância Korus. O workflow usa IAM Access Keys armazenadas nos secrets do ambiente GitHub `production`, sem OIDC.
5. Manter aprovadores obrigatórios no ambiente GitHub `production` e restringir suas branches de implantação à `main`. Sem essas regras do ambiente, o workflow no repositório não constitui aprovação manual efetiva.
6. Antes de liberar dados reais: backups externos S3 e teste de restauração, SMTP real, CORS/cookies, testes RLS cross-tenant, observabilidade e análise de LGPD. A API `GET /health` só comprova HTTP: não substitui health de DB nem teste funcional.
7. Uma instância `t3.small` de 2 GiB é ponto de partida, não garantia de desempenho. Memória: PostgreSQL 640 MiB, API 768 MiB. Migrations rodam à parte e podem causar pressão.
8. `AWS Budgets` por custo NÃO equivale a saldo de créditos promocionais; a parada automática NÃO garante custo zero e interrompe produção.

## Revisão no repositório

Na raiz do repositório privado `STATURETECH/LTD.2026.2.031`:

1. Revisar `backend/Dockerfile`, `backend/.dockerignore`, `deploy/production/`, `.github/workflows/backend-ci.yml`, `.github/workflows/backend-production.yml` e a alteração em `backend/src/bootstrap.ts` e seu teste.
2. Executar `npm ci`, `npm run prisma:generate`, `npm audit --omit=dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run test:persistence:isolated`, `npm run build` em `backend/`.
3. Fazer um build Docker local (Docker em sua máquina de desenvolvimento, não na EC2):
   ```bash
   docker build --target runtime -t korus-backend:check -f backend/Dockerfile backend
   docker build --target migrator -t korus-migrator:check -f backend/Dockerfile backend
   ```
4. Revisar `git diff` e o PR. **Não enviar diretamente à main sem aprovação/revisão**.

## Configuração inicial da EC2

**Ainda não foi executada.** No Session Manager, criar `sudo install -d -m 700 /opt/korus`.
Criar `/opt/korus/.env` a partir de `deploy/production/.env.example`, substituindo os placeholders. Faça a edição na EC2 (não transmita senhas no SSM Run Command ou no GitHub Actions). Aplicar `sudo chmod 600 /opt/korus/.env`.

Use senhas **diferentes** para administração PostgreSQL, migrations e runtime, por exemplo geradas com `openssl rand -hex 24`. Ao usar caracteres especiais, codifique-os nas URLs PostgreSQL. Defina `DATABASE_URL` e `MIGRATION_DATABASE_URL` com host `postgres` da rede Docker e database `korus_prod`. Configure `AUTH_TRUSTED_ORIGINS` com a origem HTTPS **real** do frontend na Vercel. Mantenha `LOGIN_RATE_LIMIT_ENABLED=true` (obrigatório em homologação e produção; `false` é rejeitado fora de desenvolvimento local isolado), gere `LOGIN_RATE_LIMIT_HMAC_SECRET` e `BFF_PROXY_SECRET` com valores independentes de 32 bytes (`openssl rand -hex 32`) e defina `AUTH_TRUSTED_PROXIES` com os IPs exatos do ingresso Nginx observados pelo Fastify. No projeto privado da Vercel (sem prefixo `NEXT_PUBLIC_`), configure `LOGIN_RATE_LIMIT_ENABLED=true`, o mesmo `BFF_PROXY_SECRET`, `BFF_IP_SOURCE=vercel` e `BFF_IP_TOPOLOGY_VERIFIED=true` somente após validar o ingresso da Function. Gere `SMTP_ENCRYPTION_KEY` com `openssl rand -hex 32`, mantenha-a estável e configure o SMTP antes de habilitar convites. A chave anterior só é necessária durante rotação. Nunca suba o `.env` ao GitHub.

O workflow instala `compose.yaml`, `deploy.sh` e uma cópia de `docker/postgres/init/10-korus-roles.sh` em `/opt/korus` via SSM. O `.env` criado manualmente é preservado e não trafega no pipeline.

**Cuidado:** o script de inicialização do PostgreSQL só executa quando o volume de dados está vazio. Não reinicializar/remover volumes para corrigir senhas; qualquer ajuste posterior de credenciais deve ser controlado e testado. Em ambientes cujo volume PostgreSQL já tenha sido inicializado antes da migration `20261212020000_vendas` (`MVP-15` / `#84`), executar previamente o script administrativo idempotente `docker/postgres/provision-vendas-expiracao-role.sql` com `$POSTGRES_USER` (`korus_migrator` permanece com `NOCREATEROLE`):

```bash
sudo docker compose --env-file /opt/korus/.env -f /opt/korus/compose.yaml exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < docker/postgres/provision-vendas-expiracao-role.sql
```

## IAM do GitHub Actions

1. Usar o usuário IAM `korus-github-deploy` com permissões restritas ao ECR `korus/backend` e ao comando SSM na instância Korus. Revisar o modelo `aws/github-deploy-permissions.json` antes de aplicar a política; não conceder permissões administrativas.
2. No ambiente GitHub `production`, em **Settings → Environments → production → Environment secrets**, manter `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY`. Não registrar os valores no repositório, nos comandos do workflow ou em logs.
3. Fazer rotação periódica das Access Keys: criar uma nova chave para o mesmo usuário IAM, atualizar os dois secrets do ambiente, validar o próximo deploy autorizado e desativar/remover a chave anterior. Evitar duas chaves ativas por mais tempo que o necessário.
4. Manter aprovadores obrigatórios no ambiente `production` e branches permitidas restritas à `main`. Proteger a branch `main` com PR, aprovação e status checks antes de merge. O deploy só começa após acionamento manual do workflow na `main` e aprovação do ambiente.

## Primeiro deploy / rollback

Merge dos arquivos só **após** testes e configuração IAM/EC2. Acionar workflow manualmente no GitHub em `Actions → Korus Backend - Production → Run workflow`, selecionando `main`. Ele publica:

- `.../korus/backend:<SHA>` (API)
- `.../korus/backend:<SHA>-migrator` (CLI Prisma)

O script interrompe brevemente a API para economizar RAM na `t3.small`, e faz `prisma migrate deploy` usando role `korus_migrator` antes de recriar a API. Ao falhar o health da API, tenta restaurar a imagem anterior; **migrações de banco NÃO são revertidas**. Antes de migrar sistemas com dados, gerar backup consistente e adotar migrações compatíveis (expand/contract).

Verificações finais no servidor:

```bash
sudo docker compose --env-file /opt/korus/.env -f /opt/korus/compose.yaml ps
curl -i http://127.0.0.1:3333/health
curl -i https://api-korus.sejafluxo.com/health
```

**Não publique para clientes antes de restaurar um backup de teste em ambiente separado.**

## Nota sobre sessões no frontend

O backend aplica cookies `SameSite=Lax` e restringe o Origin. Preferir hospedar o frontend em um subdomínio HTTPS do mesmo domínio registrável (`*.sejafluxo.com`) ao usar a API `api-korus.sejafluxo.com`; em domínios `*.vercel.app` terceiros as políticas de cookies do navegador podem impedir a sessão. Confirme os detalhes antes de publicar o login.
