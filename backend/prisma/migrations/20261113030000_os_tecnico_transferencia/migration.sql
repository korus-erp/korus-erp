BEGIN;

-- O vínculo à filial é validado na atribuição. A FK sobre a filial atual do
-- usuário impediria a transferência autorizada pela S04-02 e a revogação da
-- sessão correspondente; o ID do técnico continua preservado na OS.
ALTER TABLE public.ordens_servico
    DROP CONSTRAINT ordens_servico_tecnico_empresa_filial_fkey,
    ADD CONSTRAINT ordens_servico_tecnico_usuario_id_fkey
        FOREIGN KEY (tecnico_usuario_id) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE public.usuarios
    DROP CONSTRAINT usuarios_id_empresa_id_filial_id_key;

COMMIT;
