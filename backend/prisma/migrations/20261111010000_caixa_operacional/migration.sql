BEGIN;

CREATE TYPE public.caixa_meio_pagamento AS ENUM (
    'DINHEIRO',
    'PIX',
    'CARTAO_DEBITO',
    'CARTAO_CREDITO'
);

CREATE TYPE public.caixa_movimento_tipo AS ENUM (
    'FUNDO',
    'SANGRIA',
    'PAGAMENTO_OS'
);

CREATE TYPE public.caixa_comando_tipo AS ENUM (
    'ABRIR',
    'FUNDO',
    'SANGRIA',
    'FECHAR'
);

CREATE TABLE public.caixas (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    aberta_por UUID NOT NULL,
    aberta_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fechado_em TIMESTAMPTZ(3),
    fundo_inicial NUMERIC(11, 2) NOT NULL DEFAULT 0 CHECK (fundo_inicial >= 0),
    CONSTRAINT caixas_id_empresa_filial_key UNIQUE (id, empresa_id, filial_id),
    CONSTRAINT caixas_empresa_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixas_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixas_aberta_por_fkey
        FOREIGN KEY (aberta_por) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX caixas_empresa_filial_aberta_em_idx
    ON public.caixas (empresa_id, filial_id, aberta_em, id);

CREATE TABLE public.chaves_caixa (
    empresa_id UUID NOT NULL,
    chave_idempotencia UUID NOT NULL,
    filial_id UUID NOT NULL,
    caixa_id UUID NOT NULL,
    tipo public.caixa_comando_tipo NOT NULL,
    hash_conteudo CHAR(64) NOT NULL CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    resultado JSONB CHECK (resultado IS NULL OR jsonb_typeof(resultado) = 'object'),
    ator_usuario_id UUID NOT NULL,
    criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chaves_caixa_pkey PRIMARY KEY (empresa_id, chave_idempotencia),
    CONSTRAINT chaves_caixa_empresa_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chaves_caixa_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chaves_caixa_caixa_fkey
        FOREIGN KEY (caixa_id, empresa_id, filial_id)
        REFERENCES public.caixas(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT chaves_caixa_ator_fkey
        FOREIGN KEY (ator_usuario_id) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX chaves_caixa_empresa_filial_caixa_idx
    ON public.chaves_caixa (empresa_id, filial_id, caixa_id, criado_em);

CREATE TABLE public.caixa_movimentos (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    caixa_id UUID NOT NULL,
    os_id UUID,
    tipo public.caixa_movimento_tipo NOT NULL,
    meio public.caixa_meio_pagamento NOT NULL,
    valor NUMERIC(11, 2) NOT NULL CHECK (valor > 0),
    motivo TEXT CHECK (motivo IS NULL OR (char_length(motivo) <= 500 AND btrim(motivo) <> '')),
    chave_idempotencia UUID NOT NULL,
    ator_usuario_id UUID NOT NULL,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT caixa_movimentos_id_empresa_filial_caixa_key
        UNIQUE (id, empresa_id, filial_id, caixa_id),
    CONSTRAINT caixa_movimentos_empresa_chave_key UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT caixa_movimentos_empresa_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_movimentos_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_movimentos_caixa_fkey
        FOREIGN KEY (caixa_id, empresa_id, filial_id)
        REFERENCES public.caixas(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_movimentos_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_movimentos_ator_fkey
        FOREIGN KEY (ator_usuario_id) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_movimentos_chave_fkey
        FOREIGN KEY (empresa_id, chave_idempotencia)
        REFERENCES public.chaves_caixa(empresa_id, chave_idempotencia)
        ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT caixa_movimentos_tipo_campos_check CHECK (
        (tipo IN ('FUNDO', 'SANGRIA') AND os_id IS NULL AND meio = 'DINHEIRO' AND motivo IS NOT NULL)
        OR (tipo = 'PAGAMENTO_OS' AND os_id IS NOT NULL AND motivo IS NULL)
    )
);

CREATE INDEX caixa_movimentos_empresa_filial_caixa_ocorrido_idx
    ON public.caixa_movimentos (empresa_id, filial_id, caixa_id, ocorrido_em, id);
CREATE INDEX caixa_movimentos_empresa_filial_caixa_meio_idx
    ON public.caixa_movimentos (empresa_id, filial_id, caixa_id, meio, ocorrido_em);

CREATE TABLE public.caixa_fechamentos (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    caixa_id UUID NOT NULL,
    chave_idempotencia UUID NOT NULL,
    fechado_por UUID NOT NULL,
    fechado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT caixa_fechamentos_caixa_key UNIQUE (caixa_id),
    CONSTRAINT caixa_fechamentos_caixa_empresa_filial_key
        UNIQUE (caixa_id, empresa_id, filial_id),
    CONSTRAINT caixa_fechamentos_id_empresa_filial_caixa_key
        UNIQUE (id, empresa_id, filial_id, caixa_id),
    CONSTRAINT caixa_fechamentos_empresa_chave_key UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT caixa_fechamentos_empresa_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_fechamentos_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_fechamentos_caixa_fkey
        FOREIGN KEY (caixa_id, empresa_id, filial_id)
        REFERENCES public.caixas(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT caixa_fechamentos_chave_fkey
        FOREIGN KEY (empresa_id, chave_idempotencia)
        REFERENCES public.chaves_caixa(empresa_id, chave_idempotencia)
        ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT caixa_fechamentos_ator_fkey
        FOREIGN KEY (fechado_por) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX caixa_fechamentos_empresa_filial_fechado_idx
    ON public.caixa_fechamentos (empresa_id, filial_id, fechado_em, id);

CREATE TABLE public.caixa_fechamento_contagens (
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    caixa_id UUID NOT NULL,
    fechamento_id UUID NOT NULL,
    meio public.caixa_meio_pagamento NOT NULL,
    esperado NUMERIC(30, 2) NOT NULL CHECK (esperado >= 0),
    contado NUMERIC(11, 2) NOT NULL CHECK (contado >= 0),
    diferenca NUMERIC(30, 2) NOT NULL CHECK (diferenca = contado - esperado),
    CONSTRAINT caixa_fechamento_contagens_pkey PRIMARY KEY (fechamento_id, meio),
    CONSTRAINT caixa_fechamento_contagens_fechamento_fkey
        FOREIGN KEY (fechamento_id, empresa_id, filial_id, caixa_id)
        REFERENCES public.caixa_fechamentos(id, empresa_id, filial_id, caixa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX caixa_fechamento_contagens_empresa_filial_caixa_idx
    ON public.caixa_fechamento_contagens (empresa_id, filial_id, caixa_id);

ALTER TABLE public.caixas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caixas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chaves_caixa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chaves_caixa FORCE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_movimentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_movimentos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_fechamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_fechamentos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_fechamento_contagens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_fechamento_contagens FORCE ROW LEVEL SECURITY;

CREATE POLICY caixas_migrator ON public.caixas TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY chaves_caixa_migrator ON public.chaves_caixa TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY caixa_movimentos_migrator ON public.caixa_movimentos TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY caixa_fechamentos_migrator ON public.caixa_fechamentos TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY caixa_fechamento_contagens_migrator ON public.caixa_fechamento_contagens TO korus_migrator USING (true) WITH CHECK (true);

CREATE POLICY caixas_select ON public.caixas FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY caixas_insert ON public.caixas FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND aberta_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND fechado_em IS NULL
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY chaves_caixa_select ON public.chaves_caixa FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY chaves_caixa_update_resultado ON public.chaves_caixa FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY chaves_caixa_insert ON public.chaves_caixa FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY caixa_movimentos_select ON public.caixa_movimentos FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY caixa_movimentos_insert ON public.caixa_movimentos FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND tipo IN ('FUNDO', 'SANGRIA')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY caixa_fechamentos_select ON public.caixa_fechamentos FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY caixa_fechamentos_insert ON public.caixa_fechamentos FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND fechado_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY caixa_fechamento_contagens_select ON public.caixa_fechamento_contagens FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY caixa_fechamento_contagens_insert ON public.caixa_fechamento_contagens FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY eventos_auditoria_caixa_admin_insert ON public.eventos_auditoria
    FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_tipo = 'USUARIO'
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND escopo = 'OPERACIONAL'
        AND resultado = 'SUCESSO'
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (
            (entidade = 'CAIXA' AND acao IN ('ABRIR_CAIXA', 'FECHAR_CAIXA'))
            OR (entidade = 'CAIXA_MOVIMENTO' AND acao IN ('REGISTRAR_FUNDO_CAIXA', 'REGISTRAR_SANGRIA_CAIXA'))
        )
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

REVOKE ALL ON public.caixas, public.chaves_caixa, public.caixa_movimentos,
    public.caixa_fechamentos, public.caixa_fechamento_contagens
    FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.caixas TO korus_runtime;
GRANT SELECT, INSERT ON public.chaves_caixa TO korus_runtime;
GRANT UPDATE (resultado) ON public.chaves_caixa TO korus_runtime;
GRANT SELECT, INSERT ON public.caixa_movimentos TO korus_runtime;
GRANT SELECT, INSERT ON public.caixa_fechamentos TO korus_runtime;
GRANT SELECT, INSERT ON public.caixa_fechamento_contagens TO korus_runtime;
GRANT USAGE ON TYPE public.caixa_meio_pagamento,
    public.caixa_movimento_tipo, public.caixa_comando_tipo TO korus_runtime;

CREATE FUNCTION public.korus_caixa_validar_chave()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) <> 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para comando de caixa.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_validar_resultado()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF OLD.resultado IS NOT NULL
       OR NEW.resultado IS NULL
       OR jsonb_typeof(NEW.resultado) <> 'object'
       OR (to_jsonb(NEW) - 'resultado') IS DISTINCT FROM (to_jsonb(OLD) - 'resultado')
       OR NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) <> 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Resultado idempotente só pode ser gravado uma vez no comando autorizado.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_validar_abertura()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NEW.fechado_em IS NOT NULL
       OR NEW.aberta_por IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT EXISTS (
           SELECT 1 FROM public.chaves_caixa c
           WHERE c.empresa_id = NEW.empresa_id
             AND c.filial_id = NEW.filial_id
             AND c.caixa_id = NEW.id
             AND c.tipo = 'ABRIR'
             AND c.ator_usuario_id = NEW.aberta_por
       ) THEN
        RAISE EXCEPTION 'Abertura de caixa inválida.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_bloquear_abertura()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF OLD.fechado_em IS NOT NULL
       OR NEW.fechado_em IS NULL
       OR (to_jsonb(NEW) - 'fechado_em') IS DISTINCT FROM (to_jsonb(OLD) - 'fechado_em')
       OR NOT EXISTS (
           SELECT 1 FROM public.caixa_fechamentos f
           WHERE f.caixa_id = OLD.id
             AND f.empresa_id = OLD.empresa_id
             AND f.filial_id = OLD.filial_id
             AND f.fechado_em = NEW.fechado_em
       ) THEN
        RAISE EXCEPTION 'Caixa não pode ser alterado após a abertura.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_bloquear_aberto(
    p_empresa_id UUID,
    p_filial_id UUID,
    p_caixa_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF p_empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR p_filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) <> 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para bloqueio de caixa.'
            USING ERRCODE = '42501';
    END IF;
    PERFORM 1
    FROM public.caixas
    WHERE id = p_caixa_id
      AND empresa_id = p_empresa_id
      AND filial_id = p_filial_id
      AND fechado_em IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Caixa não encontrado ou fechado.'
            USING ERRCODE = 'PCA01';
    END IF;
    RETURN TRUE;
END;
$$;

CREATE FUNCTION public.korus_caixa_preparar_fechamento()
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
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_marcar_fechamento()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    UPDATE public.caixas
    SET fechado_em = NEW.fechado_em
    WHERE id = NEW.caixa_id
      AND empresa_id = NEW.empresa_id
      AND filial_id = NEW.filial_id
      AND fechado_em IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Caixa já fechado.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_validar_movimento()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_tipo_chave public.caixa_comando_tipo;
    v_saldo_dinheiro NUMERIC(30, 2);
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) <> 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para movimento de caixa.'
            USING ERRCODE = '42501';
    END IF;
    PERFORM public.korus_caixa_bloquear_aberto(
        NEW.empresa_id,
        NEW.filial_id,
        NEW.caixa_id
    );
    SELECT tipo INTO v_tipo_chave
    FROM public.chaves_caixa
    WHERE empresa_id = NEW.empresa_id
      AND chave_idempotencia = NEW.chave_idempotencia
      AND filial_id = NEW.filial_id
      AND caixa_id = NEW.caixa_id
      AND ator_usuario_id = NEW.ator_usuario_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Chave de idempotência não corresponde ao movimento.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo = 'PAGAMENTO_OS' THEN
        RAISE EXCEPTION 'Recebimentos de OS serão habilitados pela S04-12.'
            USING ERRCODE = '0A000';
    ELSIF NEW.tipo = 'FUNDO' AND v_tipo_chave NOT IN ('ABRIR', 'FUNDO') THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com fundo.'
            USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'SANGRIA' AND v_tipo_chave <> 'SANGRIA' THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com sangria.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.motivo IS NULL OR char_length(btrim(NEW.motivo)) = 0 THEN
        RAISE EXCEPTION 'Fundo e sangria exigem motivo.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo = 'SANGRIA' THEN
        SELECT COALESCE(SUM(
            CASE
                WHEN tipo IN ('FUNDO', 'PAGAMENTO_OS') AND meio = 'DINHEIRO' THEN valor
                WHEN tipo = 'SANGRIA' AND meio = 'DINHEIRO' THEN -valor
                ELSE 0
            END
        ), 0)
        INTO v_saldo_dinheiro
        FROM public.caixa_movimentos
        WHERE empresa_id = NEW.empresa_id
          AND filial_id = NEW.filial_id
          AND caixa_id = NEW.caixa_id;
        IF NEW.valor > v_saldo_dinheiro THEN
            RAISE EXCEPTION 'Saldo em dinheiro insuficiente para sangria.'
                USING ERRCODE = 'PCA02';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_validar_contagem()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) <> 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE
       OR NOT EXISTS (
           SELECT 1 FROM public.caixa_fechamentos f
           WHERE f.id = NEW.fechamento_id
             AND f.empresa_id = NEW.empresa_id
             AND f.filial_id = NEW.filial_id
             AND f.caixa_id = NEW.caixa_id
       ) THEN
        RAISE EXCEPTION 'Contagem de caixa não autorizada.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.korus_caixa_verificar_commit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_caixa_id UUID;
    v_empresa_id UUID;
    v_filial_id UUID;
    v_movimento_id UUID;
    v_fechamento_id UUID;
    v_usuario_id UUID;
    v_tipo public.caixa_comando_tipo;
    v_acao TEXT;
    v_entidade TEXT;
    v_entidade_id UUID;
    v_count INTEGER;
    v_meio public.caixa_meio_pagamento;
    v_esperado NUMERIC(30, 2);
    v_countado NUMERIC(11, 2);
    v_dinheiro NUMERIC(30, 2);
    v_resultado JSONB;
BEGIN
    IF TG_TABLE_NAME = 'chaves_caixa' THEN
        SELECT resultado INTO STRICT v_resultado
        FROM public.chaves_caixa
        WHERE empresa_id = NEW.empresa_id
          AND chave_idempotencia = NEW.chave_idempotencia;
        IF v_resultado IS NULL THEN
            RAISE EXCEPTION 'Comando de caixa sem resultado idempotente.'
                USING ERRCODE = '23514';
        END IF;
        IF NEW.tipo = 'ABRIR' THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixas c
            WHERE c.id = NEW.caixa_id
              AND c.empresa_id = NEW.empresa_id
              AND c.filial_id = NEW.filial_id
              AND c.aberta_por = NEW.ator_usuario_id;
        ELSIF NEW.tipo IN ('FUNDO', 'SANGRIA') THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_movimentos m
            WHERE m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.caixa_id = NEW.caixa_id
              AND m.chave_idempotencia = NEW.chave_idempotencia
              AND m.ator_usuario_id = NEW.ator_usuario_id
              AND (
                  (NEW.tipo = 'FUNDO' AND m.tipo = 'FUNDO')
                  OR (NEW.tipo = 'SANGRIA' AND m.tipo = 'SANGRIA')
              );
        ELSE
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_fechamentos f
            WHERE f.empresa_id = NEW.empresa_id
              AND f.filial_id = NEW.filial_id
              AND f.caixa_id = NEW.caixa_id
              AND f.chave_idempotencia = NEW.chave_idempotencia
              AND f.fechado_por = NEW.ator_usuario_id;
        END IF;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Chave idempotente sem resultado de comando correspondente.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NULL;
    ELSIF TG_TABLE_NAME = 'caixas' THEN
        v_caixa_id := NEW.id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.aberta_por;
        IF NEW.fundo_inicial > 0 THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_movimentos m
            JOIN public.chaves_caixa c
              ON c.empresa_id = m.empresa_id
             AND c.chave_idempotencia = m.chave_idempotencia
            WHERE m.caixa_id = NEW.id
              AND m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.tipo = 'FUNDO'
              AND m.valor = NEW.fundo_inicial
              AND c.tipo = 'ABRIR';
            IF v_count <> 1 THEN
                RAISE EXCEPTION 'Fundo inicial não foi registrado integralmente.'
                    USING ERRCODE = '23514';
            END IF;
        ELSIF EXISTS (
            SELECT 1 FROM public.caixa_movimentos m
            JOIN public.chaves_caixa c
              ON c.empresa_id = m.empresa_id
             AND c.chave_idempotencia = m.chave_idempotencia
            WHERE m.caixa_id = NEW.id AND c.tipo = 'ABRIR'
        ) THEN
            RAISE EXCEPTION 'Abertura sem fundo inicial não aceita movimento de abertura.'
                USING ERRCODE = '23514';
        END IF;
        v_acao := 'ABRIR_CAIXA';
        v_entidade := 'CAIXA';
        v_entidade_id := v_caixa_id;
    ELSIF TG_TABLE_NAME = 'caixa_movimentos' THEN
        v_movimento_id := NEW.id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.ator_usuario_id;
        IF NEW.tipo = 'FUNDO' THEN
            v_acao := 'REGISTRAR_FUNDO_CAIXA';
        ELSIF NEW.tipo = 'SANGRIA' THEN
            v_acao := 'REGISTRAR_SANGRIA_CAIXA';
        ELSE
            RAISE EXCEPTION 'Pagamento de OS não habilitado na S04-11.'
                USING ERRCODE = '0A000';
        END IF;
        v_entidade := 'CAIXA_MOVIMENTO';
        v_entidade_id := v_movimento_id;
    ELSIF TG_TABLE_NAME = 'caixa_fechamentos' THEN
        v_fechamento_id := NEW.id;
        v_caixa_id := NEW.caixa_id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.fechado_por;
        SELECT COUNT(*) INTO v_count
        FROM public.caixa_fechamento_contagens c
        WHERE c.fechamento_id = NEW.id
          AND c.empresa_id = NEW.empresa_id
          AND c.filial_id = NEW.filial_id
          AND c.caixa_id = NEW.caixa_id;
        IF v_count <> 4 THEN
            RAISE EXCEPTION 'Fechamento exige as quatro contagens.'
                USING ERRCODE = '23514';
        END IF;
        FOR v_meio IN SELECT unnest(enum_range(NULL::public.caixa_meio_pagamento)) LOOP
            SELECT COALESCE(SUM(
                CASE
                    WHEN m.tipo IN ('FUNDO', 'PAGAMENTO_OS') THEN m.valor
                    WHEN m.tipo = 'SANGRIA' THEN -m.valor
                    ELSE 0
                END
            ), 0)
            INTO v_esperado
            FROM public.caixa_movimentos m
            WHERE m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.caixa_id = NEW.caixa_id
              AND m.meio = v_meio;
            SELECT contado, esperado INTO v_countado, v_dinheiro
            FROM public.caixa_fechamento_contagens c
            WHERE c.fechamento_id = NEW.id AND c.meio = v_meio;
            IF v_dinheiro IS DISTINCT FROM v_esperado THEN
                RAISE EXCEPTION 'Total esperado da contagem não corresponde ao ledger.'
                    USING ERRCODE = '23514';
            END IF;
        END LOOP;
        v_acao := 'FECHAR_CAIXA';
        v_entidade := 'CAIXA';
        v_entidade_id := v_caixa_id;
    ELSE
        RAISE EXCEPTION 'Tabela sem verificação transacional de caixa.'
            USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.eventos_auditoria a
        WHERE a.empresa_id = v_empresa_id
          AND a.filial_id = v_filial_id
          AND a.ator_tipo = 'USUARIO'
          AND a.ator_usuario_id = v_usuario_id
          AND a.acao = v_acao
          AND a.entidade = v_entidade
          AND a.entidade_id = v_entidade_id
          AND a.escopo = 'OPERACIONAL'
          AND a.resultado = 'SUCESSO'
    ) THEN
        RAISE EXCEPTION 'Mutação de caixa exige auditoria na mesma transação.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_TABLE_NAME = 'caixas' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.caixa_id = v_caixa_id
          AND c.tipo = 'ABRIR'
          AND c.ator_usuario_id = v_usuario_id;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Abertura exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'caixa_movimentos' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.chave_idempotencia = NEW.chave_idempotencia
          AND c.caixa_id = NEW.caixa_id
          AND c.ator_usuario_id = v_usuario_id
          AND (
              (NEW.tipo = 'FUNDO' AND c.tipo IN ('ABRIR', 'FUNDO'))
              OR (NEW.tipo = 'SANGRIA' AND c.tipo = 'SANGRIA')
          );
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Movimento exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'caixa_fechamentos' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.chave_idempotencia = NEW.chave_idempotencia
          AND c.caixa_id = v_caixa_id
          AND c.tipo = 'FECHAR'
          AND c.ator_usuario_id = v_usuario_id;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Fechamento exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER caixas_validar_abertura
    BEFORE INSERT ON public.caixas
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_validar_abertura();
CREATE TRIGGER caixas_bloquear_abertura
    BEFORE UPDATE ON public.caixas
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_bloquear_abertura();
CREATE TRIGGER chaves_caixa_validar
    BEFORE INSERT ON public.chaves_caixa
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_validar_chave();
CREATE TRIGGER chaves_caixa_validar_resultado
    BEFORE UPDATE ON public.chaves_caixa
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_validar_resultado();
CREATE TRIGGER caixa_movimentos_validar
    BEFORE INSERT ON public.caixa_movimentos
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_validar_movimento();
CREATE TRIGGER caixa_fechamentos_preparar
    BEFORE INSERT ON public.caixa_fechamentos
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_preparar_fechamento();
CREATE TRIGGER caixa_fechamentos_marcar
    AFTER INSERT ON public.caixa_fechamentos
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_marcar_fechamento();
CREATE TRIGGER caixa_fechamento_contagens_validar
    BEFORE INSERT ON public.caixa_fechamento_contagens
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_validar_contagem();

CREATE CONSTRAINT TRIGGER caixas_integridade_deferred
    AFTER INSERT ON public.caixas DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_verificar_commit();
CREATE CONSTRAINT TRIGGER chaves_caixa_integridade_deferred
    AFTER INSERT ON public.chaves_caixa DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_verificar_commit();
CREATE CONSTRAINT TRIGGER caixa_movimentos_integridade_deferred
    AFTER INSERT ON public.caixa_movimentos DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_verificar_commit();
CREATE CONSTRAINT TRIGGER caixa_fechamentos_integridade_deferred
    AFTER INSERT ON public.caixa_fechamentos DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.korus_caixa_verificar_commit();

REVOKE ALL ON FUNCTION public.korus_caixa_validar_chave() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_resultado() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_abertura() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_bloquear_abertura() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_bloquear_aberto(UUID, UUID, UUID)
    FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_caixa_bloquear_aberto(UUID, UUID, UUID)
    TO korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_preparar_fechamento() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_marcar_fechamento() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_movimento() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_contagem() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_verificar_commit() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_chave() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_resultado() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_abertura() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_bloquear_abertura() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_preparar_fechamento() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_marcar_fechamento() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_movimento() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_validar_contagem() FROM korus_runtime;
REVOKE ALL ON FUNCTION public.korus_caixa_verificar_commit() FROM korus_runtime;

COMMIT;
