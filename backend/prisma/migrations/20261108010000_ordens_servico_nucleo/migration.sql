BEGIN;

CREATE TYPE public.ordem_servico_situacao AS ENUM (
    'RECEBIDA',
    'EM_DIAGNOSTICO',
    'AGUARDANDO_DECISAO',
    'AUTORIZADA',
    'EM_EXECUCAO',
    'EM_TERCEIRO',
    'PRONTA_PARA_RETIRADA',
    'RECUSADA_AGUARDANDO_RETIRADA',
    'ENCERRADA'
);

CREATE TYPE public.ordem_servico_motivo_encerramento AS ENUM (
    'REPARO_REALIZADO',
    'ORCAMENTO_RECUSADO'
);

CREATE TYPE public.proposta_situacao AS ENUM (
    'RASCUNHO',
    'AGUARDANDO_DECISAO',
    'AUTORIZADA',
    'RECUSADA',
    'SUBSTITUIDA'
);

CREATE TYPE public.proposta_tipo AS ENUM (
    'ORCAMENTO',
    'PRECO_ACORDADO'
);

CREATE TYPE public.os_identificador_tipo AS ENUM (
    'IMEI',
    'SERIAL'
);

CREATE TYPE public.os_custodia_evento_tipo AS ENUM (
    'RECEBIMENTO_FILIAL',
    'SAIDA_TERCEIRO',
    'RETORNO_FILIAL',
    'ENTREGA_CLIENTE'
);

CREATE TABLE public.ordens_servico (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    situacao public.ordem_servico_situacao NOT NULL,
    motivo_encerramento public.ordem_servico_motivo_encerramento,
    cpf CHAR(11) NOT NULL
        CHECK (cpf ~ '^[0-9]{11}$'),
    nome TEXT NOT NULL
        CHECK (char_length(nome) <= 120 AND btrim(nome) <> ''),
    telefone VARCHAR(11) NOT NULL
        CHECK (telefone ~ '^[1-9][0-9]{9,10}$'),
    marca TEXT
        CHECK (marca IS NULL OR (char_length(marca) <= 60 AND btrim(marca) <> '')),
    modelo TEXT
        CHECK (modelo IS NULL OR (char_length(modelo) <= 60 AND btrim(modelo) <> '')),
    cor TEXT
        CHECK (cor IS NULL OR (char_length(cor) <= 40 AND btrim(cor) <> '')),
    defeito_relatado TEXT NOT NULL
        CHECK (char_length(defeito_relatado) <= 1000 AND btrim(defeito_relatado) <> ''),
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL
        CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    aberta_por UUID NOT NULL,
    criada_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizada_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ordens_servico_empresa_id_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_aberta_por_fkey
        FOREIGN KEY (aberta_por) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_encerramento_check
        CHECK ((situacao = 'ENCERRADA') = (motivo_encerramento IS NOT NULL)),
    CONSTRAINT ordens_servico_empresa_id_chave_idempotencia_key
        UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT ordens_servico_id_empresa_id_filial_id_key
        UNIQUE (id, empresa_id, filial_id)
);

CREATE INDEX ordens_servico_empresa_id_filial_id_criada_em_id_idx
    ON public.ordens_servico (empresa_id, filial_id, criada_em, id);

CREATE TABLE public.ordens_servico_identificadores (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    tipo public.os_identificador_tipo NOT NULL,
    valor TEXT NOT NULL
        CHECK (char_length(valor) <= 100 AND btrim(valor) <> ''),
    CONSTRAINT ordens_servico_identificadores_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_identificadores_imei_check
        CHECK (tipo <> 'IMEI'
            OR (valor ~ '^[0-9]{15}$' AND public.korus_imei_valido(valor))),
    CONSTRAINT ordens_servico_identificadores_os_id_tipo_valor_key
        UNIQUE (os_id, tipo, valor)
);

CREATE INDEX ordens_servico_identificadores_empresa_id_filial_id_os_id_idx
    ON public.ordens_servico_identificadores (empresa_id, filial_id, os_id);

CREATE TABLE public.ordens_servico_checklist_itens (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    sequencia INTEGER NOT NULL
        CHECK (sequencia > 0),
    item TEXT NOT NULL
        CHECK (char_length(item) <= 100 AND btrim(item) <> ''),
    condicao TEXT NOT NULL
        CHECK (char_length(condicao) <= 100 AND btrim(condicao) <> ''),
    observacao TEXT
        CHECK (observacao IS NULL OR (char_length(observacao) <= 500 AND btrim(observacao) <> '')),
    CONSTRAINT ordens_servico_checklist_itens_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_checklist_itens_os_id_sequencia_key
        UNIQUE (os_id, sequencia)
);

CREATE INDEX ordens_servico_checklist_itens_empresa_id_filial_id_os_id_idx
    ON public.ordens_servico_checklist_itens (empresa_id, filial_id, os_id);

CREATE TABLE public.ordens_servico_custodia_eventos (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    tipo public.os_custodia_evento_tipo NOT NULL,
    responsavel_usuario_id UUID NOT NULL,
    observacao TEXT
        CHECK (observacao IS NULL OR (char_length(observacao) <= 500 AND btrim(observacao) <> '')),
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ordens_servico_custodia_eventos_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_custodia_eventos_responsavel_usuario_id_fkey
        FOREIGN KEY (responsavel_usuario_id) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- A custódia abre uma única vez por OS; os demais eventos são cronológicos.
CREATE UNIQUE INDEX ordens_servico_custodia_recebimento_unico_idx
    ON public.ordens_servico_custodia_eventos (os_id)
    WHERE tipo = 'RECEBIMENTO_FILIAL';

CREATE INDEX ordens_servico_custodia_eventos_empresa_id_filial_id_os_id_ocorrido_em_id_idx
    ON public.ordens_servico_custodia_eventos (empresa_id, filial_id, os_id, ocorrido_em, id);

CREATE TABLE public.ordens_servico_propostas (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    numero_versao INTEGER NOT NULL
        CHECK (numero_versao > 0),
    situacao public.proposta_situacao NOT NULL,
    tipo public.proposta_tipo NOT NULL,
    diagnostico TEXT NOT NULL
        CHECK (char_length(diagnostico) <= 2000 AND btrim(diagnostico) <> ''),
    taxa_diagnostico NUMERIC(11, 2)
        CHECK (taxa_diagnostico IS NULL OR taxa_diagnostico >= 0),
    taxa_diagnostico_autorizada_previamente BOOLEAN,
    valor_total NUMERIC(11, 2) NOT NULL
        CHECK (valor_total >= 0),
    condicoes TEXT
        CHECK (condicoes IS NULL OR (char_length(condicoes) <= 2000 AND btrim(condicoes) <> '')),
    condicoes_garantia TEXT
        CHECK (condicoes_garantia IS NULL OR (char_length(condicoes_garantia) <= 1000 AND btrim(condicoes_garantia) <> '')),
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL
        CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    publicada_por UUID NOT NULL,
    criada_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ordens_servico_propostas_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_propostas_publicada_por_fkey
        FOREIGN KEY (publicada_por) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_propostas_taxa_autorizacao_check
        CHECK ((taxa_diagnostico IS NULL) = (taxa_diagnostico_autorizada_previamente IS NULL)),
    CONSTRAINT ordens_servico_propostas_empresa_id_chave_idempotencia_key
        UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT ordens_servico_propostas_os_id_numero_versao_key
        UNIQUE (os_id, numero_versao),
    CONSTRAINT ordens_servico_propostas_id_empresa_id_filial_id_os_id_key
        UNIQUE (id, empresa_id, filial_id, os_id)
);

CREATE INDEX ordens_servico_propostas_empresa_id_filial_id_os_id_numero_versao_idx
    ON public.ordens_servico_propostas (empresa_id, filial_id, os_id, numero_versao);

CREATE TABLE public.ordens_servico_proposta_itens (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    proposta_id UUID NOT NULL,
    sequencia INTEGER NOT NULL
        CHECK (sequencia > 0),
    descricao TEXT NOT NULL
        CHECK (char_length(descricao) <= 500 AND btrim(descricao) <> ''),
    quantidade INTEGER NOT NULL
        CHECK (quantidade >= 1 AND quantidade <= 2147483647),
    valor_unitario NUMERIC(11, 2) NOT NULL
        CHECK (valor_unitario >= 0),
    CONSTRAINT ordens_servico_proposta_itens_proposta_fkey
        FOREIGN KEY (proposta_id, empresa_id, filial_id, os_id)
        REFERENCES public.ordens_servico_propostas(id, empresa_id, filial_id, os_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_proposta_itens_proposta_id_sequencia_key
        UNIQUE (proposta_id, sequencia)
);

CREATE INDEX ordens_servico_proposta_itens_empresa_id_filial_id_os_id_proposta_id_idx
    ON public.ordens_servico_proposta_itens (empresa_id, filial_id, os_id, proposta_id);

CREATE TABLE public.ordens_servico_recibo_eventos (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    versao INTEGER NOT NULL
        CHECK (versao > 0),
    conteudo JSONB NOT NULL,
    gerado_por UUID NOT NULL,
    gerado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ordens_servico_recibo_eventos_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_recibo_eventos_gerado_por_fkey
        FOREIGN KEY (gerado_por) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_recibo_eventos_os_id_versao_key
        UNIQUE (os_id, versao)
);

CREATE INDEX ordens_servico_recibo_eventos_empresa_id_filial_id_os_id_versao_idx
    ON public.ordens_servico_recibo_eventos (empresa_id, filial_id, os_id, versao);

-- Unicidade da chave de idempotência entre recepção e proposta (e entre filiais).
CREATE TABLE public.chaves_os (
    empresa_id UUID NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
    chave UUID NOT NULL,
    PRIMARY KEY (empresa_id, chave)
);

ALTER TABLE public.ordens_servico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_identificadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_identificadores FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_checklist_itens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_checklist_itens FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_custodia_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_custodia_eventos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_propostas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_propostas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_proposta_itens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_proposta_itens FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_recibo_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_recibo_eventos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chaves_os ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chaves_os FORCE ROW LEVEL SECURITY;

CREATE POLICY ordens_servico_migrator ON public.ordens_servico TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY ordens_servico_identificadores_migrator ON public.ordens_servico_identificadores TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY ordens_servico_checklist_itens_migrator ON public.ordens_servico_checklist_itens TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY ordens_servico_custodia_eventos_migrator ON public.ordens_servico_custodia_eventos TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY ordens_servico_propostas_migrator ON public.ordens_servico_propostas TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY ordens_servico_proposta_itens_migrator ON public.ordens_servico_proposta_itens TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY ordens_servico_recibo_eventos_migrator ON public.ordens_servico_recibo_eventos TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY chaves_os_migrator ON public.chaves_os TO korus_migrator
    USING (true) WITH CHECK (true);

CREATE POLICY ordens_servico_select ON public.ordens_servico FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_insert ON public.ordens_servico FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND aberta_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_update ON public.ordens_servico FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_identificadores_select ON public.ordens_servico_identificadores FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_identificadores_insert ON public.ordens_servico_identificadores FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_checklist_itens_select ON public.ordens_servico_checklist_itens FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_checklist_itens_insert ON public.ordens_servico_checklist_itens FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_custodia_eventos_select ON public.ordens_servico_custodia_eventos FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_custodia_eventos_insert ON public.ordens_servico_custodia_eventos FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND responsavel_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_propostas_select ON public.ordens_servico_propostas FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_propostas_insert ON public.ordens_servico_propostas FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_proposta_itens_select ON public.ordens_servico_proposta_itens FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_proposta_itens_insert ON public.ordens_servico_proposta_itens FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_recibo_eventos_select ON public.ordens_servico_recibo_eventos FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY ordens_servico_recibo_eventos_insert ON public.ordens_servico_recibo_eventos FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND gerado_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

REVOKE ALL ON public.ordens_servico, public.ordens_servico_identificadores,
    public.ordens_servico_checklist_itens, public.ordens_servico_custodia_eventos,
    public.ordens_servico_propostas, public.ordens_servico_proposta_itens,
    public.ordens_servico_recibo_eventos, public.chaves_os
    FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT, UPDATE ON public.ordens_servico TO korus_runtime;
GRANT SELECT, INSERT ON public.ordens_servico_identificadores,
    public.ordens_servico_checklist_itens, public.ordens_servico_custodia_eventos,
    public.ordens_servico_propostas, public.ordens_servico_proposta_itens,
    public.ordens_servico_recibo_eventos TO korus_runtime;

-- Reserva única da chave de idempotência entre recepção e publicação de
-- proposta, na mesma transação (padrão de chaves_estoque).
CREATE FUNCTION public.korus_reservar_chave_os() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
    INSERT INTO public.chaves_os (empresa_id, chave) VALUES (NEW.empresa_id, NEW.chave_idempotencia)
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'duplicate key value violates unique constraint' USING ERRCODE = '23505', CONSTRAINT = 'chaves_os_pkey';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_reservar_chave_os() FROM PUBLIC, korus_runtime;
CREATE TRIGGER ordens_servico_chave BEFORE INSERT ON public.ordens_servico FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_os();
CREATE TRIGGER ordens_servico_propostas_chave BEFORE INSERT ON public.ordens_servico_propostas FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_os();

-- Matriz de transições da S04-01 e invariante de autorização vigente.
-- Somente situacao e motivo_encerramento podem ser alterados no runtime.
CREATE FUNCTION public.korus_os_validar_transicao() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.empresa_id <> OLD.empresa_id
        OR NEW.filial_id <> OLD.filial_id
        OR NEW.cpf <> OLD.cpf
        OR NEW.nome <> OLD.nome
        OR NEW.telefone <> OLD.telefone
        OR NEW.marca IS DISTINCT FROM OLD.marca
        OR NEW.modelo IS DISTINCT FROM OLD.modelo
        OR NEW.cor IS DISTINCT FROM OLD.cor
        OR NEW.defeito_relatado <> OLD.defeito_relatado
        OR NEW.chave_idempotencia <> OLD.chave_idempotencia
        OR NEW.hash_conteudo <> OLD.hash_conteudo
        OR NEW.aberta_por <> OLD.aberta_por
    THEN
        RAISE EXCEPTION 'ordens_servico: somente situacao e motivo de encerramento podem ser alterados' USING ERRCODE = '23514';
    END IF;

    IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN
        IF NOT (
            (OLD.situacao = 'RECEBIDA' AND NEW.situacao IN ('EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO'))
            OR (OLD.situacao = 'EM_DIAGNOSTICO' AND NEW.situacao = 'AGUARDANDO_DECISAO')
            OR (OLD.situacao = 'AGUARDANDO_DECISAO' AND NEW.situacao IN ('AUTORIZADA', 'RECUSADA_AGUARDANDO_RETIRADA'))
            OR (OLD.situacao = 'AUTORIZADA' AND NEW.situacao IN ('EM_EXECUCAO', 'EM_TERCEIRO', 'AGUARDANDO_DECISAO'))
            OR (OLD.situacao = 'EM_EXECUCAO' AND NEW.situacao IN ('EM_TERCEIRO', 'PRONTA_PARA_RETIRADA', 'AGUARDANDO_DECISAO'))
            OR (OLD.situacao = 'EM_TERCEIRO' AND NEW.situacao = 'EM_EXECUCAO')
            OR (OLD.situacao = 'PRONTA_PARA_RETIRADA' AND NEW.situacao = 'ENCERRADA')
            OR (OLD.situacao = 'RECUSADA_AGUARDANDO_RETIRADA' AND NEW.situacao = 'ENCERRADA')
        ) THEN
            RAISE EXCEPTION 'transição de situação da OS não permitida' USING ERRCODE = '23514';
        END IF;

        IF NEW.situacao IN ('EM_EXECUCAO', 'EM_TERCEIRO', 'PRONTA_PARA_RETIRADA') THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.ordens_servico_propostas AS p
                WHERE p.os_id = NEW.id
                    AND p.empresa_id = NEW.empresa_id
                    AND p.filial_id = NEW.filial_id
                    AND p.situacao = 'AUTORIZADA'
            ) THEN
                RAISE EXCEPTION 'execução exige proposta autorizada vigente' USING ERRCODE = '23514';
            END IF;
        END IF;

        IF NEW.situacao = 'AUTORIZADA' THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.ordens_servico_propostas AS p
                WHERE p.os_id = NEW.id
                    AND p.empresa_id = NEW.empresa_id
                    AND p.filial_id = NEW.filial_id
                    AND p.situacao = 'AGUARDANDO_DECISAO'
            ) THEN
                RAISE EXCEPTION 'autorização exige proposta em decisão' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_transicao() FROM PUBLIC, korus_runtime;
CREATE TRIGGER ordens_servico_transicao BEFORE UPDATE ON public.ordens_servico FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_transicao();

COMMIT;
