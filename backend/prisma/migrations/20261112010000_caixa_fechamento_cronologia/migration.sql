-- A migration da S04-11 pode já estar aplicada. Corrigir a função em uma
-- migration incremental preserva o histórico de checksums do Prisma.
CREATE OR REPLACE FUNCTION public.korus_caixa_preparar_fechamento()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NEW.fechado_por IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) <> 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE
       OR NOT EXISTS (
           SELECT 1 FROM public.chaves_caixa c
           WHERE c.empresa_id = NEW.empresa_id
             AND c.chave_idempotencia = NEW.chave_idempotencia
             AND c.filial_id = NEW.filial_id
             AND c.caixa_id = NEW.caixa_id
             AND c.tipo = 'FECHAR'
             AND c.ator_usuario_id = NEW.fechado_por
       ) THEN
        RAISE EXCEPTION 'Fechamento de caixa não autorizado.'
            USING ERRCODE = '42501';
    END IF;
    PERFORM public.korus_caixa_bloquear_aberto(
        NEW.empresa_id,
        NEW.filial_id,
        NEW.caixa_id
    );
    -- CURRENT_TIMESTAMP é o início da transação, que pode preceder um
    -- movimento concorrente enquanto este bloqueio está aguardando.
    NEW.fechado_em := clock_timestamp();
    RETURN NEW;
END;
$$;
