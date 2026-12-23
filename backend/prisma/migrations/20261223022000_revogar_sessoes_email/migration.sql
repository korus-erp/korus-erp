BEGIN;

CREATE OR REPLACE TRIGGER usuarios_revogam_sessoes AFTER UPDATE ON public.usuarios
FOR EACH ROW WHEN (
    OLD.estado IS DISTINCT FROM NEW.estado OR OLD.habilitada IS DISTINCT FROM NEW.habilitada
    OR OLD.empresa_id IS DISTINCT FROM NEW.empresa_id OR OLD.filial_id IS DISTINCT FROM NEW.filial_id
    OR OLD.perfil IS DISTINCT FROM NEW.perfil OR OLD.email IS DISTINCT FROM NEW.email
) EXECUTE FUNCTION public.korus_auth_revogar_por_estado();

COMMIT;
