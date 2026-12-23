# Korus — pacote candidato de deploy de produção (AWS Ohio)

**Estado do Checkpoint 3.** O pacote prepara a configuração de produção. A validação do ingresso efetivo e o acionamento do workflow estão reservados ao responsável após revisão.

## Conteúdo

- `backend/Dockerfile` e `backend/.dockerignore`: imagem de runtime e imagem de migrations.
- `backend/src/bootstrap.ts` e `backend/src/bootstrap.spec.ts`: ajuste mínimo do NestJS para escutar na rede do contêiner em produção e teste unitário.
- `deploy/production/compose.yaml`: PostgreSQL 18, NestJS, Prisma migrator e volume persistente, sem publicar 5432.
- `docker/postgres/init/10-korus-roles.sh`: script **já existente** do repositório, transferido ao servidor pelo workflow sem duplicá-lo.
- `docker/postgres/provision-vendas-expiracao-role.sql`: provisiona a identidade dedicada, na instalação inicial e em volumes existentes. O workflow empacota o mesmo arquivo nos dois casos.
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
6. Antes de liberar dados reais, validar TLS, SMTP, CORS, cookies, rate limiting, RLS e mídia privada na topologia final. `GET /health` comprova a resposta HTTP. Backup externo, restauração e governança documental da LGPD estão adiados para esta entrega.
7. Uma instância `t3.small` de 2 GiB é ponto de partida, não garantia de desempenho. Memória: PostgreSQL 640 MiB, API 768 MiB. Migrations rodam à parte e podem causar pressão.
8. `AWS Budgets` por custo NÃO equivale a saldo de créditos promocionais; a parada automática NÃO garante custo zero e interrompe produção.

## Revisão no repositório

Na raiz do repositório `korus-erp/korus-erp`:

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

| Ambiente | Configuração |
| --- | --- |
| AWS, pacote | `ECR_IMAGE`, `IMAGE_TAG` com SHA de release e `KORUS_PUBLIC_BACKEND_URL=https://api-korus.sejafluxo.com`. O HTTP em loopback é usado pelo healthcheck interno. |
| AWS, acesso | `AUTH_TRUSTED_ORIGINS=https://<subdominio-confirmado>.sejafluxo.com`, `AUTH_TRUSTED_PROXIES` com os peers exatos observados no Fastify, `LOGIN_RATE_LIMIT_ENABLED=true`, `LOGIN_RATE_LIMIT_HMAC_SECRET` e `BFF_PROXY_SECRET` gerados independentemente com `openssl rand -hex 32`. O Compose fixa `AUTH_COOKIE_SECURE=true` e `OS_ATTACHMENTS_ENABLED=false`. |
| PostgreSQL | `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD`, `KORUS_MIGRATOR_PASSWORD`, `KORUS_RUNTIME_PASSWORD`, `KORUS_VENDAS_EXPIRACAO_PASSWORD`. Configure `DATABASE_URL` para `korus_runtime`, `MIGRATION_DATABASE_URL` para `korus_migrator` e `VENDAS_EXPIRACAO_DATABASE_URL` para `korus_vendas_expiracao_login`. Todas usam `postgres:5432` e o mesmo banco principal. Use senhas distintas e codifique caracteres especiais nas URLs. O banco shadow é opcional em produção. |
| Vercel, servidor | `KORUS_BACKEND_URL=https://api-korus.sejafluxo.com`, `KORUS_PUBLIC_BACKEND_URL=https://api-korus.sejafluxo.com`, `LOGIN_RATE_LIMIT_ENABLED=true`, `BFF_PROXY_SECRET` igual ao da AWS e `BFF_IP_SOURCE=vercel`. Marque `BFF_IP_TOPOLOGY_VERIFIED=true` somente após conferir o ingresso da Function. Mantenha o segredo sem prefixo `NEXT_PUBLIC_`. |
| Cloudflare R2 | `WHITE_LABEL_R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, `WHITE_LABEL_R2_BUCKET`, `WHITE_LABEL_R2_ACCESS_KEY_ID` e `WHITE_LABEL_R2_SECRET_ACCESS_KEY` na AWS. Use um bucket dedicado, com URL de desenvolvimento e domínio público desabilitados. Restrinja o token Object Read & Write ao bucket de White-label. A API autoriza e entrega a mídia. |
| SMTP | `SMTP_HOST`, `SMTP_PORT=587` com `SMTP_SECURE=false` para STARTTLS obrigatório, ou `SMTP_PORT=465` com `SMTP_SECURE=true` para TLS implícito. Defina `SMTP_USER`, `SMTP_PASSWORD` quando exigidos, `SMTP_FROM` autorizado, `CONVITE_ACTIVATION_URL=https://<subdominio-confirmado>.sejafluxo.com/ativar` e `SMTP_ENCRYPTION_KEY` estável de 32 bytes em hex. `SMTP_ENCRYPTION_PREVIOUS_KEY` só é necessário durante rotação. Configuração SMTP já salva e cifrada no banco tem precedência sobre o ambiente. |

O workflow instala os arquivos de deploy e os dois scripts PostgreSQL em `/opt/korus` via SSM. O `.env` permanece na EC2. Valide a resolução do pacote sem imprimir valores.

```bash
sudo docker compose --env-file /opt/korus/.env -f /opt/korus/compose.yaml config --quiet
```

O provisionamento inicial executa no volume vazio. O `deploy.sh` também reaplica o SQL de expiração como administrador antes do migrator, inclusive em volumes existentes. O login tem `CONNECT` ao banco principal e associação ao grupo técnico `NOLOGIN`. O grupo recebe os grants das migrations e é assumido por transação, com `NOINHERIT` e `NOBYPASSRLS`. Preserve o volume.

### Ingresso Nginx

No host TLS da API, limite o upstream à porta publicada em loopback. No local da API, sobrescreva os cabeçalhos de IP e protocolo a partir da conexão que o Nginx verificou. Mantenha as rotas públicas de ativação, recuperação e proposta.

```nginx
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Korus-Ingress-Ip $remote_addr;
```

Preserve os campos reservados `X-Korus-Bff`, `X-Korus-Bff-Secret` e `X-Korus-Client-Ip` para validação pelo Fastify. Exclua segredos e tokens dos logs do ingresso. Confira `nginx -t`, a cadeia de proxies, o peer de socket real, a sobrescrita dos headers e a saída HTTPS da Vercel antes de confirmar a topologia. Minha Conta usa a mesma identidade autenticada do login nas operações de reautenticação. Ativação e recuperação diretas usam o IP definido no ingresso. O teste SMTP mantém a admissão por ator e janela global.

## IAM do GitHub Actions

1. Usar o usuário IAM `korus-github-deploy` com permissões restritas ao ECR `korus/backend` e ao comando SSM na instância Korus. Revisar o modelo `aws/github-deploy-permissions.json` antes de aplicar a política; não conceder permissões administrativas.
2. No ambiente GitHub `production`, em **Settings → Environments → production → Environment secrets**, manter `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY`. Não registrar os valores no repositório, nos comandos do workflow ou em logs.
3. Fazer rotação periódica das Access Keys: criar uma nova chave para o mesmo usuário IAM, atualizar os dois secrets do ambiente, validar o próximo deploy autorizado e desativar/remover a chave anterior. Evitar duas chaves ativas por mais tempo que o necessário.
4. Manter aprovadores obrigatórios no ambiente `production` e branches permitidas restritas à `main`. Proteger a branch `main` com PR, aprovação e status checks antes de merge. O deploy só começa após acionamento manual do workflow na `main` e aprovação do ambiente.

## Primeiro deploy / rollback

Merge dos arquivos só **após** testes e configuração IAM/EC2. Acionar workflow manualmente no GitHub em `Actions → Korus Backend - Production → Run workflow`, selecionando `main`. Ele publica:

- `.../korus/backend:<SHA>` (API)
- `.../korus/backend:<SHA>-migrator` (CLI Prisma)

O script provisiona a role técnica, interrompe brevemente a API para economizar RAM na `t3.small` e aplica `prisma migrate deploy` com `korus_migrator` antes de recriar a API. Se o health falhar, tenta restaurar a imagem anterior. As migrations permanecem aplicadas.

Verificações finais no servidor:

```bash
sudo docker compose --env-file /opt/korus/.env -f /opt/korus/compose.yaml ps
curl -i http://127.0.0.1:3333/health
curl -i https://api-korus.sejafluxo.com/health
```

Após o healthcheck, validar com dados sintéticos a sessão, o processamento de vendas vencidas, o envio cifrado, a publicação privada de tema e as evidências de ingresso da Issue #108. A liberação comercial depende do aceite dessa validação.

## Nota sobre sessões no frontend

O BFF usa HTTPS para a API em produção. Login e encerramento exigem cookies `HttpOnly; Secure; SameSite=Lax` no frontend HTTPS. Confirme o subdomínio definitivo de `sejafluxo.com` antes de configurar a origem permitida na API.
