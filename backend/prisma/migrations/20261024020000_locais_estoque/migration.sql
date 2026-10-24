BEGIN;

ALTER TABLE public.produtos ADD COLUMN controle_estoque TEXT;
UPDATE public.produtos p SET controle_estoque = CASE WHEN EXISTS (
    SELECT 1 FROM public.unidades_fisicas u WHERE u.produto_id = p.id
) THEN 'UNIDADES' ELSE 'QUANTIDADE' END;
ALTER TABLE public.produtos ALTER COLUMN controle_estoque SET NOT NULL;
ALTER TABLE public.produtos ADD CONSTRAINT produtos_controle_check
    CHECK (controle_estoque IN ('QUANTIDADE', 'UNIDADES'));

CREATE TABLE public.locais_estoque (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    codigo TEXT NOT NULL CHECK (codigo ~ '^[A-Z0-9_-]{1,30}$'),
    descricao TEXT NOT NULL CHECK (char_length(descricao) BETWEEN 1 AND 120 AND descricao = btrim(descricao)),
    ativo BOOLEAN NOT NULL DEFAULT true,
    protegido BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (id, empresa_id, filial_id),
    UNIQUE (empresa_id, filial_id, codigo),
    CONSTRAINT locais_filial_fkey FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id) ON DELETE RESTRICT,
    CHECK (NOT protegido OR (ativo AND codigo = 'NAO_ALOCADO' AND descricao = 'Não alocado')),
    CHECK (protegido = (codigo = 'NAO_ALOCADO'))
);
CREATE TABLE public.saldos_locais (
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    produto_id UUID NOT NULL,
    local_id UUID NOT NULL,
    quantidade INTEGER NOT NULL CHECK (quantidade >= 0),
    PRIMARY KEY (empresa_id, filial_id, produto_id, local_id),
    CONSTRAINT saldo_local_produto_fkey FOREIGN KEY (produto_id, empresa_id, filial_id) REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT saldo_local_local_fkey FOREIGN KEY (local_id, empresa_id, filial_id) REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT
);
CREATE INDEX saldos_locais_local_idx ON public.saldos_locais (empresa_id, filial_id, local_id, produto_id);
CREATE TABLE public.movimentos_locais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    produto_id UUID NOT NULL,
    origem_local_id UUID NOT NULL,
    destino_local_id UUID NOT NULL,
    quantidade INTEGER NOT NULL CHECK (quantidade > 0),
    movimento_original_id UUID,
    justificativa TEXT CHECK (char_length(btrim(justificativa)) BETWEEN 1 AND 500),
    observacao TEXT CHECK (char_length(btrim(observacao)) BETWEEN 1 AND 1000),
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL,
    ator_usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
    origem_anterior INTEGER NOT NULL CHECK (origem_anterior >= 0),
    origem_posterior INTEGER NOT NULL CHECK (origem_posterior >= 0),
    destino_anterior INTEGER NOT NULL CHECK (destino_anterior >= 0),
    destino_posterior INTEGER NOT NULL CHECK (destino_posterior >= 0),
    UNIQUE (empresa_id, chave_idempotencia),
    UNIQUE (id, empresa_id, filial_id, produto_id),
    CONSTRAINT movimento_local_produto_fkey FOREIGN KEY (produto_id, empresa_id, filial_id) REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT movimento_local_origem_fkey FOREIGN KEY (origem_local_id, empresa_id, filial_id) REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT movimento_local_destino_fkey FOREIGN KEY (destino_local_id, empresa_id, filial_id) REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT movimento_local_original_fkey FOREIGN KEY (movimento_original_id, empresa_id, filial_id, produto_id) REFERENCES public.movimentos_locais(id, empresa_id, filial_id, produto_id) ON DELETE RESTRICT,
    CHECK (origem_local_id <> destino_local_id),
    CHECK ((movimento_original_id IS NULL) = (justificativa IS NULL)),
    CHECK (origem_posterior::bigint = origem_anterior::bigint - quantidade AND destino_posterior::bigint = destino_anterior::bigint + quantidade)
);
CREATE INDEX movimentos_locais_origem_idx ON public.movimentos_locais (empresa_id, filial_id, origem_local_id, ocorrido_em, id);
CREATE INDEX movimentos_locais_destino_idx ON public.movimentos_locais (empresa_id, filial_id, destino_local_id, ocorrido_em, id);
CREATE INDEX movimentos_locais_produto_idx ON public.movimentos_locais (empresa_id, filial_id, produto_id, ocorrido_em, id);
CREATE INDEX movimentos_locais_original_idx ON public.movimentos_locais (movimento_original_id, empresa_id, filial_id, produto_id);
CREATE INDEX movimentos_locais_ator_idx ON public.movimentos_locais (ator_usuario_id);

ALTER TABLE public.movimentos_estoque ADD COLUMN local_id UUID;
ALTER TABLE public.movimentos_estoque ADD CONSTRAINT movimentos_estoque_local_fkey
    FOREIGN KEY (local_id, empresa_id, filial_id) REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT;
CREATE INDEX movimentos_estoque_local_idx ON public.movimentos_estoque (empresa_id, filial_id, local_id, ocorrido_em, id);

-- Unicidade da chave também entre os dois tipos de movimento e entre filiais.
CREATE TABLE public.chaves_estoque (
    empresa_id UUID NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
    chave UUID NOT NULL,
    PRIMARY KEY (empresa_id, chave)
);
ALTER TABLE public.chaves_estoque ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chaves_estoque FORCE ROW LEVEL SECURITY;
CREATE POLICY migrator ON public.chaves_estoque TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.chaves_estoque FROM PUBLIC, korus_runtime;
INSERT INTO public.chaves_estoque SELECT empresa_id, chave_idempotencia FROM public.movimentos_estoque;
CREATE FUNCTION public.korus_reservar_chave_estoque() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
    INSERT INTO public.chaves_estoque (empresa_id, chave) VALUES (NEW.empresa_id, NEW.chave_idempotencia)
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'duplicate key value violates unique constraint' USING ERRCODE = '23505', CONSTRAINT = 'chaves_estoque_pkey';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_reservar_chave_estoque() FROM PUBLIC, korus_runtime;
CREATE TRIGGER movimentos_estoque_chave BEFORE INSERT ON public.movimentos_estoque FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_estoque();
CREATE TRIGGER movimentos_locais_chave BEFORE INSERT ON public.movimentos_locais FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_estoque();

-- Migração não produz entradas nem atribui local a movimentos históricos.
INSERT INTO public.locais_estoque (empresa_id, filial_id, codigo, descricao, protegido)
    SELECT empresa_id, id, 'NAO_ALOCADO', 'Não alocado', true FROM public.filiais;
INSERT INTO public.saldos_locais (empresa_id, filial_id, produto_id, local_id, quantidade)
    SELECT s.empresa_id, s.filial_id, s.produto_id, l.id, s.quantidade_disponivel
    FROM public.saldos_estoque s JOIN public.locais_estoque l
    ON l.empresa_id = s.empresa_id AND l.filial_id = s.filial_id AND l.protegido
    WHERE s.classificacao = 'PROPRIO_LOJA';
INSERT INTO public.eventos_auditoria (id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    SELECT gen_random_uuid(), 'SISTEMA', 'korus.migration.62', 'ALOCAR_ESTOQUE_INICIAL', 'LOCAL_ESTOQUE', l.id,
    'SUCESSO', 'OPERACIONAL', l.empresa_id, l.filial_id,
    jsonb_build_object('codigo', l.codigo, 'saldos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('produtoId', s.produto_id, 'quantidade', s.quantidade))
      FROM public.saldos_locais s WHERE s.local_id = l.id), '[]'::jsonb))
    FROM public.locais_estoque l WHERE l.protegido;
INSERT INTO public.eventos_auditoria (id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    SELECT gen_random_uuid(), 'SISTEMA', 'korus.migration.62', 'DEFINIR_CONTROLE_ESTOQUE', 'PRODUTO', p.id,
    'SUCESSO', 'OPERACIONAL', p.empresa_id, p.filial_id,
    jsonb_build_object('controleEstoque', p.controle_estoque) FROM public.produtos p;

-- Escrita técnica estritamente vinculada à nova filial, sem API privilegiada.
CREATE FUNCTION public.korus_criar_local_padrao() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE local_id uuid;
BEGIN
    INSERT INTO public.locais_estoque (empresa_id, filial_id, codigo, descricao, protegido)
    VALUES (NEW.empresa_id, NEW.id, 'NAO_ALOCADO', 'Não alocado', true) RETURNING id INTO local_id;
    INSERT INTO public.eventos_auditoria (id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.locais.padrao', 'CRIAR_LOCAL_PADRAO', 'LOCAL_ESTOQUE', local_id,
        'SUCESSO', 'OPERACIONAL', NEW.empresa_id, NEW.id, jsonb_build_object('codigo', 'NAO_ALOCADO'));
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_criar_local_padrao() FROM PUBLIC, korus_runtime;
CREATE TRIGGER filiais_local_padrao AFTER INSERT ON public.filiais FOR EACH ROW EXECUTE FUNCTION public.korus_criar_local_padrao();

CREATE FUNCTION public.korus_proteger_local() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(OLD.empresa_id::text), hashtext('local:' || OLD.id::text));
    IF (NEW.id, NEW.empresa_id, NEW.filial_id, NEW.codigo, NEW.protegido)
       IS DISTINCT FROM (OLD.id, OLD.empresa_id, OLD.filial_id, OLD.codigo, OLD.protegido)
       OR (OLD.protegido AND NEW IS DISTINCT FROM OLD) THEN
       RAISE EXCEPTION 'local immutable' USING ERRCODE = '23514';
    END IF;
    IF NOT NEW.ativo AND EXISTS (SELECT 1 FROM public.saldos_locais WHERE local_id = OLD.id AND quantidade > 0) THEN
       RAISE EXCEPTION 'local has stock' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER locais_protecao BEFORE UPDATE ON public.locais_estoque FOR EACH ROW EXECUTE FUNCTION public.korus_proteger_local();
CREATE FUNCTION public.korus_proteger_controle_produto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.controle_estoque IS DISTINCT FROM OLD.controle_estoque THEN
       RAISE EXCEPTION 'stock control immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER produtos_controle_imutavel BEFORE UPDATE ON public.produtos FOR EACH ROW EXECUTE FUNCTION public.korus_proteger_controle_produto();

CREATE FUNCTION public.korus_validar_saldo_local() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(NEW.empresa_id::text), hashtext('local:' || NEW.local_id::text));
    IF NOT EXISTS (SELECT 1 FROM public.locais_estoque WHERE id = NEW.local_id
        AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id AND ativo) THEN
      RAISE EXCEPTION 'local unavailable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER saldos_locais_validacao BEFORE INSERT OR UPDATE ON public.saldos_locais FOR EACH ROW EXECUTE FUNCTION public.korus_validar_saldo_local();

DO $rls$
DECLARE tabela text;
BEGIN
    FOREACH tabela IN ARRAY ARRAY['locais_estoque', 'saldos_locais', 'movimentos_locais'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tabela);
        EXECUTE format('CREATE POLICY migrator ON public.%I TO korus_migrator USING (true) WITH CHECK (true)', tabela);
        EXECUTE format('CREATE POLICY leitura ON public.%I FOR SELECT TO korus_runtime USING (
            empresa_id = (SELECT NULLIF(current_setting(''app.current_empresa_id'', true), '''')::uuid)
            AND filial_id = (SELECT NULLIF(current_setting(''app.current_filial_id'', true), '''')::uuid)
            AND (SELECT current_setting(''app.current_access'', true)) IN (''READ_ONLY'', ''READ_WRITE'')
            AND (SELECT public.korus_authorization_contexto_atual_valido()))', tabela);
        EXECUTE format('CREATE POLICY insercao ON public.%I FOR INSERT TO korus_runtime WITH CHECK (
            empresa_id = (SELECT NULLIF(current_setting(''app.current_empresa_id'', true), '''')::uuid)
            AND filial_id = (SELECT NULLIF(current_setting(''app.current_filial_id'', true), '''')::uuid)
            AND (SELECT current_setting(''app.current_access'', true)) = ''READ_WRITE''
            AND (SELECT current_setting(''app.current_perfil'', true)) IN (''ADMINISTRADOR'', ''OPERACIONAL'')
            AND (SELECT public.korus_authorization_contexto_atual_valido()) %s)', tabela,
            CASE WHEN tabela = 'locais_estoque' THEN 'AND NOT protegido AND (SELECT current_setting(''app.current_perfil'', true)) = ''ADMINISTRADOR'''
                 WHEN tabela = 'movimentos_locais' THEN 'AND ator_usuario_id = (SELECT NULLIF(current_setting(''app.current_usuario_id'', true), '''')::uuid)' ELSE '' END);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, korus_runtime', tabela);
        EXECUTE format('GRANT SELECT, INSERT ON public.%I TO korus_runtime', tabela);
        IF tabela <> 'movimentos_locais' THEN
            EXECUTE format('CREATE POLICY alteracao ON public.%I FOR UPDATE TO korus_runtime USING (
                empresa_id = (SELECT NULLIF(current_setting(''app.current_empresa_id'', true), '''')::uuid)
                AND filial_id = (SELECT NULLIF(current_setting(''app.current_filial_id'', true), '''')::uuid)
                AND (SELECT current_setting(''app.current_access'', true)) = ''READ_WRITE''
                AND (SELECT public.korus_authorization_contexto_atual_valido()) %s) WITH CHECK (
                empresa_id = (SELECT NULLIF(current_setting(''app.current_empresa_id'', true), '''')::uuid)
                AND filial_id = (SELECT NULLIF(current_setting(''app.current_filial_id'', true), '''')::uuid)
                AND (SELECT current_setting(''app.current_access'', true)) = ''READ_WRITE''
                AND (SELECT public.korus_authorization_contexto_atual_valido()) %s)', tabela,
                CASE WHEN tabela = 'locais_estoque' THEN 'AND NOT protegido AND (SELECT current_setting(''app.current_perfil'', true)) = ''ADMINISTRADOR''' ELSE '' END,
                CASE WHEN tabela = 'locais_estoque' THEN 'AND NOT protegido AND (SELECT current_setting(''app.current_perfil'', true)) = ''ADMINISTRADOR''' ELSE '' END);
            EXECUTE format('GRANT UPDATE ON public.%I TO korus_runtime', tabela);
        END IF;
    END LOOP;
END $rls$;

COMMIT;
