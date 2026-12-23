-- Provisionamento administrativo idempotente do papel técnico restrito DC-05 (MVP-15 / #84).
-- Executar com credencial administrativa do cluster/banco (ex.: POSTGRES_USER),
-- nunca com korus_migrator (NOCREATEROLE) nem com korus_runtime.
-- Quando houver banco shadow para prisma migrate dev, executar no banco principal e no shadow.

DO $$
BEGIN
  IF current_user IN ('korus_migrator', 'korus_runtime', 'korus_vendas_expiracao', 'korus_vendas_expiracao_login') THEN
    RAISE EXCEPTION 'Provisionamento exige credencial administrativa do cluster, não %.', current_user
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'korus_vendas_expiracao') THEN
    CREATE ROLE korus_vendas_expiracao
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE korus_vendas_expiracao
      WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_auth_members m
    JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
    JOIN pg_catalog.pg_roles u ON u.oid = m.member
    WHERE r.rolname = 'korus_vendas_expiracao'
      AND u.rolname IN ('korus_runtime', 'korus_migrator')
  ) THEN
    REVOKE korus_vendas_expiracao FROM korus_runtime, korus_migrator;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO korus_vendas_expiracao;
REVOKE CREATE ON SCHEMA public FROM korus_vendas_expiracao;

-- Consumido pelo psql. Sem a variável, provisiona somente o grupo (dev/shadow).
\getenv expiracao_password KORUS_VENDAS_EXPIRACAO_PASSWORD
\if :{?expiracao_password}
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'korus_vendas_expiracao_login') THEN
    CREATE ROLE korus_vendas_expiracao_login
      LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (
    SELECT FROM pg_catalog.pg_auth_members m
    JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
    JOIN pg_catalog.pg_roles u ON u.oid = m.member
    WHERE u.rolname = 'korus_vendas_expiracao_login'
      AND r.rolname <> 'korus_vendas_expiracao'
  ) THEN
    RAISE EXCEPTION 'Papel de login da expiração possui associações inesperadas.';
  END IF;
END $$;

ALTER ROLE korus_vendas_expiracao_login
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD :'expiracao_password';
GRANT korus_vendas_expiracao TO korus_vendas_expiracao_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
SELECT format('GRANT CONNECT ON DATABASE %I TO korus_vendas_expiracao_login', current_database()) \gexec

COMMIT;
\endif
