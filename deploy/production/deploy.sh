#!/usr/bin/env bash
set -Eeuo pipefail

# Executar via AWS Systems Manager como root: /opt/korus/deploy.sh <SHA-40>
[[ "${EUID}" -eq 0 ]] || { echo 'Execute como root.' >&2; exit 1; }
TAG="${1:-}"
[[ "$TAG" =~ ^[a-f0-9]{40}$ ]] || { echo 'Informe o SHA completo de 40 caracteres.' >&2; exit 2; }
cd /opt/korus
[[ -f .env ]] || { echo 'Ausente: /opt/korus/.env' >&2; exit 3; }
chmod 600 .env

# Não permitir deployments concorrentes.
exec 9>/var/lock/korus-deploy.lock
flock -n 9 || { echo 'Outro deploy está em andamento.' >&2; exit 4; }

REGION=us-east-2
REGISTRY=905444006279.dkr.ecr.us-east-2.amazonaws.com
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY" >/dev/null

export IMAGE_TAG="$TAG"
compose=(docker compose --env-file /opt/korus/.env -f /opt/korus/compose.yaml)
old_tag=""
[[ -f /opt/korus/current-image-tag ]] && old_tag="$(cat /opt/korus/current-image-tag)"

"${compose[@]}" config --quiet
"${compose[@]}" pull api migrator postgres
"${compose[@]}" up -d --wait postgres
"${compose[@]}" exec -T postgres sh -ec '
  : "${KORUS_VENDAS_EXPIRACAO_PASSWORD:?Defina a senha técnica de expiração}"
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -f /docker-entrypoint-initdb.d/20-vendas-expiracao.sql
'

# Em uma t3.small, parar a API durante a migration evita três processos
# pesados concorrendo pela memória. Isso provoca uma breve indisponibilidade.
"${compose[@]}" stop api >/dev/null 2>&1 || true

# Migrar SOMENTE com a credencial korus_migrator, nunca com a do runtime.
# Migrações incompatíveis precisam de janela/plano próprio: rollback de imagem
# não reverte alterações do banco de dados.
if ! "${compose[@]}" --profile ops run --rm migrator; then
  echo 'Migration falhou; tentar restaurar a API anterior.' >&2
  if [[ "$old_tag" =~ ^[a-f0-9]{40}$ ]]; then
    export IMAGE_TAG="$old_tag"
    "${compose[@]}" up -d --no-deps --force-recreate api || true
  fi
  exit 1
fi
"${compose[@]}" up -d --no-deps --force-recreate api

healthy=0
for i in $(seq 1 24); do
  if curl -fsS --max-time 3 http://127.0.0.1:3333/health >/dev/null; then
    healthy=1
    break
  fi
  sleep 5
done

if [[ "$healthy" -ne 1 ]]; then
  echo 'Falha no health check da API.' >&2
  "${compose[@]}" ps >&2 || true
  if [[ "$old_tag" =~ ^[a-f0-9]{40}$ ]] && [[ "$old_tag" != "$TAG" ]]; then
    echo 'Tentando restaurar a imagem anterior. O banco NÃO será revertido.' >&2
    export IMAGE_TAG="$old_tag"
    "${compose[@]}" up -d --no-deps --force-recreate api || true
  fi
  exit 1
fi

printf '%s\n' "$TAG" > /opt/korus/current-image-tag
chmod 600 /opt/korus/current-image-tag
# Reduz exposição do token temporário do registro.
docker logout "$REGISTRY" >/dev/null 2>&1 || true
printf 'Deploy confirmado: %s\n' "$TAG"
