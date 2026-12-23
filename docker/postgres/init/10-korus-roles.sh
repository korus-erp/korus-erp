#!/usr/bin/env bash

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${KORUS_MIGRATOR_PASSWORD:?KORUS_MIGRATOR_PASSWORD is required}"
: "${KORUS_RUNTIME_PASSWORD:?KORUS_RUNTIME_PASSWORD is required}"
: "${KORUS_SHADOW_DB:?KORUS_SHADOW_DB is required}"

if [ "$POSTGRES_USER" = "korus_migrator" ] || [ "$POSTGRES_USER" = "korus_runtime" ] ||
   [ "$POSTGRES_USER" = "korus_vendas_expiracao_login" ] || [ "$POSTGRES_USER" = "korus_vendas_expiracao" ]; then
  echo "POSTGRES_USER must be distinct from the Korus migration and runtime roles." >&2
  false
fi

if [ "$POSTGRES_DB" = "$KORUS_SHADOW_DB" ]; then
  echo "KORUS_SHADOW_DB must be distinct from POSTGRES_DB." >&2
  false
fi

psql --set=ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=migrator_password="$KORUS_MIGRATOR_PASSWORD" \
  --set=runtime_password="$KORUS_RUNTIME_PASSWORD" \
  --set=application_database="$POSTGRES_DB" \
  --set=shadow_database="$KORUS_SHADOW_DB" <<-'SQL'
SELECT format(
  'CREATE ROLE korus_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'migrator_password'
)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'korus_migrator') \gexec

SELECT format(
  'CREATE ROLE korus_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'runtime_password'
)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'korus_runtime') \gexec

SELECT 'CREATE ROLE korus_vendas_expiracao NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'korus_vendas_expiracao') \gexec
ALTER ROLE korus_vendas_expiracao WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO korus_vendas_expiracao;
REVOKE CREATE ON SCHEMA public FROM korus_vendas_expiracao;

ALTER ROLE korus_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'migrator_password';
ALTER ROLE korus_runtime WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'runtime_password';

SELECT format('GRANT CONNECT ON DATABASE %I TO korus_migrator', :'application_database') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO korus_runtime', :'application_database') \gexec
GRANT USAGE, CREATE ON SCHEMA public TO korus_migrator;
GRANT USAGE ON SCHEMA public TO korus_runtime;
REVOKE CREATE ON SCHEMA public FROM korus_runtime;

SELECT format('CREATE DATABASE %I OWNER korus_migrator', :'shadow_database')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'shadow_database') \gexec
SQL
