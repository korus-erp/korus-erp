BEGIN;

-- Login, ativação e alterações de senha usam funções de finalidade restrita.
REVOKE ALL PRIVILEGES ON TABLE public.usuario_credenciais FROM PUBLIC, korus_runtime;

COMMIT;
