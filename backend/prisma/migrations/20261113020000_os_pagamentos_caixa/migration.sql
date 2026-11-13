BEGIN;

-- Bloqueio não concede UPDATE da OS ao Operacional. Identidade/contexto reais
-- são revalidados antes de qualquer lock; nenhuma linha é alterada pela função.
CREATE FUNCTION public.korus_os_bloquear_para_recebimento(p_empresa UUID,p_filial UUID,p_os UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id UUID;
BEGIN
  IF p_empresa IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id',true),'')::UUID
    OR p_filial IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id',true),'')::UUID
    OR current_setting('app.current_perfil',true) NOT IN ('ADMINISTRADOR','OPERACIONAL')
    OR current_setting('app.current_access',true) IS DISTINCT FROM 'READ_WRITE'
    OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
    RAISE EXCEPTION 'Contexto de OS não autorizado.' USING ERRCODE='42501';
  END IF;
  SELECT id INTO v_id FROM public.ordens_servico WHERE id=p_os AND empresa_id=p_empresa
    AND filial_id=p_filial FOR UPDATE;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_bloquear_para_recebimento(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_bloquear_para_recebimento(UUID,UUID,UUID) TO korus_runtime;

-- Reaproveita o ledger imutável. Não cria um segundo lançamento por pagamento.
LOCK TABLE public.caixa_movimentos, public.chaves_caixa, public.ordens_servico_propostas IN SHARE ROW EXCLUSIVE MODE;
CREATE INDEX caixa_movimentos_os_pagamentos_idx ON public.caixa_movimentos
  (empresa_id, filial_id, os_id, ocorrido_em, id) WHERE tipo = 'PAGAMENTO_OS';

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_chave()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo = 'PAGAMENTO_OS'))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para comando de caixa.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_resultado()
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
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo = 'PAGAMENTO_OS'))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Resultado idempotente só pode ser gravado uma vez no comando autorizado.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_bloquear_aberto(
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
       OR current_setting('app.current_perfil', true) NOT IN ('ADMINISTRADOR', 'OPERACIONAL')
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

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_movimento()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_tipo_chave public.caixa_comando_tipo;
    v_saldo_dinheiro NUMERIC(30, 2);
    v_total NUMERIC;
    v_pago NUMERIC;
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo = 'PAGAMENTO_OS'))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para movimento de caixa.'
            USING ERRCODE = '42501';
    END IF;
    IF NEW.tipo = 'PAGAMENTO_OS' THEN
        -- Ordem única: chave (no comando), OS, caixa; serializa o teto entre caixas.
        PERFORM public.korus_os_bloquear_para_recebimento(NEW.empresa_id,NEW.filial_id,NEW.os_id);
        PERFORM 1 FROM public.ordens_servico
          WHERE id = NEW.os_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND situacao IN ('AUTORIZADA','EM_EXECUCAO','EM_TERCEIRO','PRONTA_PARA_RETIRADA');
        IF NOT FOUND THEN
          RAISE EXCEPTION 'OS indisponível para pagamento.' USING ERRCODE = '23514';
        END IF;
        SELECT valor_total INTO v_total FROM public.ordens_servico_propostas
          WHERE os_id = NEW.os_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND situacao = 'AUTORIZADA' ORDER BY numero_versao DESC LIMIT 1;
        SELECT COALESCE(sum(valor),0) INTO v_pago FROM public.caixa_movimentos
          WHERE empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND os_id = NEW.os_id AND tipo = 'PAGAMENTO_OS';
        IF v_total IS NULL OR v_pago + NEW.valor > v_total THEN
          RAISE EXCEPTION 'Pagamento excede saldo autorizado.' USING ERRCODE = '23514';
        END IF;
    END IF;
    PERFORM public.korus_caixa_bloquear_aberto(
        NEW.empresa_id,
        NEW.filial_id,
        NEW.caixa_id
    );
    -- O momento representa o recebimento após adquirir os locks, não o início da espera.
    IF NEW.tipo = 'PAGAMENTO_OS' THEN NEW.ocorrido_em := clock_timestamp(); END IF;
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
        IF v_tipo_chave <> 'PAGAMENTO_OS' THEN
          RAISE EXCEPTION 'Comando incompatível com pagamento.' USING ERRCODE = '23514';
        END IF;
    ELSIF NEW.tipo = 'FUNDO' AND v_tipo_chave NOT IN ('ABRIR', 'FUNDO') THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com fundo.'
            USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'SANGRIA' AND v_tipo_chave <> 'SANGRIA' THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com sangria.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo <> 'PAGAMENTO_OS' AND (NEW.motivo IS NULL OR char_length(btrim(NEW.motivo)) = 0) THEN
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

CREATE FUNCTION public.korus_os_verificar_pagamento_commit(p_empresa UUID, p_chave UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  m public.caixa_movimentos%ROWTYPE;
  c public.chaves_caixa%ROWTYPE;
  p public.ordens_servico_propostas%ROWTYPE;
  v_pago NUMERIC;
  v_resultado JSONB;
BEGIN
  SELECT * INTO c FROM public.chaves_caixa WHERE empresa_id = p_empresa AND chave_idempotencia = p_chave;
  SELECT * INTO m FROM public.caixa_movimentos WHERE empresa_id = p_empresa AND chave_idempotencia = p_chave;
  SELECT * INTO p FROM public.ordens_servico_propostas
    WHERE id = NULLIF(c.resultado #>> '{pagamento,propostaId}','')::UUID;
  SELECT COALESCE(sum(valor),0) INTO v_pago FROM public.caixa_movimentos
    WHERE empresa_id = m.empresa_id AND filial_id = m.filial_id AND os_id = m.os_id AND tipo = 'PAGAMENTO_OS';
  v_resultado := jsonb_build_object('pagamento',jsonb_build_object(
    'id',m.id,'osId',m.os_id,'caixaId',m.caixa_id,'valor',m.valor::TEXT,'meio',m.meio,
    'atorUsuarioId',m.ator_usuario_id,'ocorridoEm',c.resultado #>> '{pagamento,ocorridoEm}',
    'propostaId',p.id,'numeroVersao',p.numero_versao),
    'valorTotal',p.valor_total::TEXT,'totalPago',v_pago::TEXT,'saldoRestante',(p.valor_total-v_pago)::TEXT);
  IF m.id IS NULL OR c.tipo IS DISTINCT FROM 'PAGAMENTO_OS' OR m.tipo IS DISTINCT FROM 'PAGAMENTO_OS'
     OR p.os_id IS DISTINCT FROM m.os_id OR p.empresa_id IS DISTINCT FROM m.empresa_id
     OR p.filial_id IS DISTINCT FROM m.filial_id OR p.situacao <> 'AUTORIZADA'
     OR c.caixa_id IS DISTINCT FROM m.caixa_id OR c.filial_id IS DISTINCT FROM m.filial_id
     OR c.ator_usuario_id IS DISTINCT FROM m.ator_usuario_id
     OR NOT EXISTS (SELECT 1 FROM public.caixa_movimentos WHERE id = m.id AND xmin::TEXT = pg_current_xact_id()::TEXT)
     OR NOT EXISTS (SELECT 1 FROM public.chaves_caixa WHERE empresa_id = p_empresa AND chave_idempotencia = p_chave AND xmin::TEXT = pg_current_xact_id()::TEXT)
     OR c.resultado IS DISTINCT FROM v_resultado
     OR (c.resultado #>> '{pagamento,ocorridoEm}')::TIMESTAMPTZ IS DISTINCT FROM m.ocorrido_em
     OR v_pago > p.valor_total THEN
    RAISE EXCEPTION 'Pagamento, saldo e comando inconsistentes.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
    WHERE a.empresa_id = m.empresa_id AND a.filial_id = m.filial_id
      AND a.entidade = 'CAIXA_MOVIMENTO' AND a.entidade_id = m.id AND a.acao = 'RECEBER_PAGAMENTO_OS'
      AND a.ator_tipo = 'USUARIO' AND a.ator_usuario_id = m.ator_usuario_id
      AND a.escopo = 'OPERACIONAL' AND a.resultado = 'SUCESSO'
      AND a.antes = jsonb_build_object('totalPago',(v_pago-m.valor)::TEXT)
      AND a.depois = v_resultado AND a.xmin::TEXT = pg_current_xact_id()::TEXT) THEN
    RAISE EXCEPTION 'Pagamento exige auditoria atômica.' USING ERRCODE = '23514';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_verificar_pagamento_commit(UUID,UUID) FROM PUBLIC,korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_caixa_verificar_commit()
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
    IF TG_TABLE_NAME IN ('chaves_caixa', 'caixa_movimentos') THEN
        IF NEW.tipo::TEXT = 'PAGAMENTO_OS' THEN
            PERFORM public.korus_os_verificar_pagamento_commit(NEW.empresa_id, NEW.chave_idempotencia);
            RETURN NULL;
        END IF;
    END IF;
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

CREATE POLICY chaves_caixa_pagamento_select ON public.chaves_caixa FOR SELECT TO korus_runtime USING (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND tipo = 'PAGAMENTO_OS');
CREATE POLICY chaves_caixa_pagamento_insert ON public.chaves_caixa FOR INSERT TO korus_runtime WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_OS');

CREATE POLICY caixa_movimentos_pagamento_select ON public.caixa_movimentos FOR SELECT TO korus_runtime USING (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND tipo = 'PAGAMENTO_OS');
CREATE POLICY caixa_movimentos_pagamento_insert ON public.caixa_movimentos FOR INSERT TO korus_runtime WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_OS');
CREATE POLICY chaves_caixa_pagamento_resultado ON public.chaves_caixa FOR UPDATE TO korus_runtime
 USING (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_OS') WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_OS');
CREATE POLICY auditoria_pagamento_os_insert ON public.eventos_auditoria FOR INSERT TO korus_runtime
 WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND ator_tipo = 'USUARIO' AND escopo = 'OPERACIONAL'
 AND resultado = 'SUCESSO' AND entidade = 'CAIXA_MOVIMENTO' AND acao = 'RECEBER_PAGAMENTO_OS');

CREATE FUNCTION public.korus_os_validar_preco_pago() RETURNS TRIGGER
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.ordens_servico WHERE id = NEW.os_id FOR UPDATE;
  IF NEW.valor_total < (SELECT COALESCE(sum(valor),0) FROM public.caixa_movimentos
      WHERE empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
        AND os_id = NEW.os_id AND tipo = 'PAGAMENTO_OS') THEN
    RAISE EXCEPTION 'Nova proposta inferior ao total pago.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_validar_preco_pago() FROM PUBLIC,korus_runtime;
CREATE TRIGGER os_proposta_preco_pago BEFORE INSERT ON public.ordens_servico_propostas
 FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_preco_pago();
COMMIT;
