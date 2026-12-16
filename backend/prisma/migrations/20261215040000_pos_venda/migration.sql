BEGIN;

ALTER TABLE public.pagamentos_venda ADD CONSTRAINT pagamento_estorno_escopo
  UNIQUE(id,venda_id,empresa_id,filial_id,movimento_id,meio);
ALTER TABLE public.itens_venda ADD CONSTRAINT item_pos_venda_escopo UNIQUE(id,empresa_id,filial_id,venda_id,produto_id);

CREATE TABLE public.operacoes_pos_venda (
  id uuid PRIMARY KEY, empresa_id uuid NOT NULL, filial_id uuid NOT NULL, venda_id uuid NOT NULL,
  acao text NOT NULL, versao int NOT NULL, ator_usuario_id uuid NOT NULL,
  ocorrido_em timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  caixa_id uuid, justificativa text, origem_id uuid,
  UNIQUE(venda_id,versao), CONSTRAINT pos_escopo UNIQUE(id,empresa_id,filial_id,venda_id),
  FOREIGN KEY(venda_id,empresa_id,filial_id) REFERENCES public.vendas(id,empresa_id,filial_id),
  FOREIGN KEY(ator_usuario_id,empresa_id) REFERENCES public.usuarios(id,empresa_id),
  FOREIGN KEY(caixa_id,empresa_id,filial_id) REFERENCES public.caixas(id,empresa_id,filial_id),
  FOREIGN KEY(origem_id,empresa_id,filial_id,venda_id) REFERENCES public.operacoes_pos_venda(id,empresa_id,filial_id,venda_id),
  FOREIGN KEY(venda_id,versao) REFERENCES public.chaves_vendas(venda_id,versao) DEFERRABLE INITIALLY DEFERRED,
  CHECK ((acao IN ('CANCELAR_CONCLUIDA','DEVOLVER_VENDA') AND origem_id IS NULL AND caixa_id IS NOT NULL
      AND justificativa IS NOT NULL AND length(btrim(justificativa)) BETWEEN 1 AND 500)
    OR (acao='INSPECIONAR_VENDA' AND origem_id IS NOT NULL AND caixa_id IS NULL AND justificativa IS NULL))
);
CREATE UNIQUE INDEX cancelamento_concluida_unico ON public.operacoes_pos_venda(venda_id) WHERE acao='CANCELAR_CONCLUIDA';

-- Uma linha por UUID vendido ou lote quantitativo. Pendência = quantidade sem resolução.
CREATE TABLE public.itens_pos_venda (
  id uuid PRIMARY KEY, empresa_id uuid NOT NULL, filial_id uuid NOT NULL, venda_id uuid NOT NULL,
  operacao_id uuid NOT NULL,
  FOREIGN KEY(operacao_id,empresa_id,filial_id,venda_id) REFERENCES public.operacoes_pos_venda(id,empresa_id,filial_id,venda_id),
  item_venda_id uuid NOT NULL, produto_id uuid NOT NULL, unidade_id uuid,
  quantidade int NOT NULL CHECK(quantidade>0 AND (unidade_id IS NULL OR quantidade=1)),
  valor numeric(30,2) NOT NULL CHECK(valor>=0 AND valor<>'NaN'),
  UNIQUE(venda_id,unidade_id), CONSTRAINT linha_pos_escopo UNIQUE(id,empresa_id,filial_id,venda_id),
  CONSTRAINT pos_item_fk FOREIGN KEY(item_venda_id,empresa_id,filial_id,venda_id,produto_id)
    REFERENCES public.itens_venda(id,empresa_id,filial_id,venda_id,produto_id),
  FOREIGN KEY(item_venda_id,unidade_id) REFERENCES public.itens_venda_unidades(item_id,unidade_id)
);
CREATE INDEX itens_pos_venda_produto_id_idx ON public.itens_pos_venda(produto_id);
CREATE INDEX itens_pos_venda_operacao_id_idx ON public.itens_pos_venda(operacao_id);

CREATE TABLE public.inspecoes_venda (
  id uuid PRIMARY KEY, empresa_id uuid NOT NULL, filial_id uuid NOT NULL, venda_id uuid NOT NULL,
  operacao_id uuid NOT NULL,
  FOREIGN KEY(operacao_id,empresa_id,filial_id,venda_id) REFERENCES public.operacoes_pos_venda(id,empresa_id,filial_id,venda_id),
  item_pos_venda_id uuid NOT NULL, quantidade int NOT NULL CHECK(quantidade>0),
  resultado text NOT NULL CHECK(resultado IN ('APTO_REVENDA','NAO_APTO_REVENDA')),
  condicao text NOT NULL CHECK(length(btrim(condicao)) BETWEEN 1 AND 500),
  destinacao text NOT NULL CHECK(length(btrim(destinacao)) BETWEEN 1 AND 500),
  local_id uuid, CHECK((resultado='APTO_REVENDA')=(local_id IS NOT NULL)),
  UNIQUE(id,empresa_id,filial_id),
  CONSTRAINT inspecao_item_fk FOREIGN KEY(item_pos_venda_id,empresa_id,filial_id,venda_id)
    REFERENCES public.itens_pos_venda(id,empresa_id,filial_id,venda_id),
  FOREIGN KEY(local_id,empresa_id,filial_id) REFERENCES public.locais_estoque(id,empresa_id,filial_id)
);
CREATE INDEX inspecoes_venda_item_pos_venda_id_idx ON public.inspecoes_venda(item_pos_venda_id);
CREATE INDEX inspecoes_venda_operacao_id_idx ON public.inspecoes_venda(operacao_id);
ALTER TABLE public.movimentos_estoque ADD COLUMN inspecao_venda_id uuid UNIQUE,
  ADD CONSTRAINT entrada_inspecao_fk FOREIGN KEY(inspecao_venda_id,empresa_id,filial_id)
    REFERENCES public.inspecoes_venda(id,empresa_id,filial_id),
  ADD CHECK(inspecao_venda_id IS NULL OR (tipo='ENTRADA' AND classificacao='PROPRIO_LOJA'
    AND operacao_vinculada_id IS NOT DISTINCT FROM inspecao_venda_id AND venda_id IS NULL));

CREATE TABLE public.estornos_venda (
  id uuid PRIMARY KEY, empresa_id uuid NOT NULL, filial_id uuid NOT NULL, venda_id uuid NOT NULL,
  operacao_id uuid NOT NULL,
  FOREIGN KEY(operacao_id,empresa_id,filial_id,venda_id) REFERENCES public.operacoes_pos_venda(id,empresa_id,filial_id,venda_id),
  pagamento_id uuid NOT NULL, movimento_original_id uuid NOT NULL,
  movimento_id uuid NOT NULL UNIQUE, caixa_id uuid NOT NULL, meio public.caixa_meio_pagamento NOT NULL,
  valor numeric(11,2) NOT NULL CHECK(valor>0 AND valor<>'NaN'),
  confirmado_manualmente boolean NOT NULL CHECK(confirmado_manualmente=(meio<>'DINHEIRO')),
  UNIQUE(operacao_id,pagamento_id),
  CONSTRAINT estorno_pagamento_fk FOREIGN KEY(pagamento_id,venda_id,empresa_id,filial_id,movimento_original_id,meio)
    REFERENCES public.pagamentos_venda(id,venda_id,empresa_id,filial_id,movimento_id,meio),
  CONSTRAINT estorno_movimento_fk FOREIGN KEY(movimento_id,venda_id,empresa_id,filial_id,caixa_id,meio,valor)
    REFERENCES public.caixa_movimentos(id,venda_id,empresa_id,filial_id,caixa_id,meio,valor)
);
CREATE INDEX estornos_venda_pagamento_id_idx ON public.estornos_venda(pagamento_id);

DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['operacoes_pos_venda','itens_pos_venda','inspecoes_venda','estornos_venda'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tabela);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tabela);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,korus_runtime',tabela);
    EXECUTE format('GRANT SELECT,INSERT ON public.%I TO korus_runtime',tabela);
    EXECUTE format('CREATE POLICY migrator ON public.%I TO korus_migrator USING(true) WITH CHECK(true)',tabela);
    -- A leitura herda inclusive o recorte READ_ONLY de filiais ativas da venda.
    EXECUTE format('CREATE POLICY leitura ON public.%I FOR SELECT TO korus_runtime USING
      (EXISTS (SELECT FROM public.vendas v WHERE v.id=venda_id))',tabela);
    EXECUTE format($p$CREATE POLICY inserir ON public.%I FOR INSERT TO korus_runtime WITH CHECK (
      empresa_id=(SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
      AND filial_id=(SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
      AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
      AND current_setting('app.current_access',true)='READ_WRITE'
      AND (SELECT public.korus_authorization_contexto_atual_valido()))$p$,tabela);
  END LOOP;
END $$;

ALTER TABLE public.caixa_fechamento_contagens DROP CONSTRAINT caixa_fechamento_contagens_esperado_check,
  ADD CHECK(esperado<>'NaN' AND (meio<>'DINHEIRO' OR esperado>=0));
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT caixa_movimentos_tipo_campos_check,
  ADD CONSTRAINT caixa_movimentos_tipo_campos_check CHECK (
    (tipo IN ('FUNDO','SANGRIA') AND os_id IS NULL AND venda_id IS NULL AND meio='DINHEIRO' AND motivo IS NOT NULL)
    OR (tipo='PAGAMENTO_OS' AND os_id IS NOT NULL AND venda_id IS NULL AND motivo IS NULL)
    OR (tipo IN ('PAGAMENTO_VENDA','ESTORNO_VENDA') AND venda_id IS NOT NULL AND os_id IS NULL AND motivo IS NULL)
  );
ALTER POLICY vinculo_venda ON public.caixa_movimentos WITH CHECK (
  venda_id IS NULL OR (tipo='PAGAMENTO_VENDA' AND public.korus_carrinho_editavel(venda_id))
  OR (tipo='ESTORNO_VENDA' AND current_setting('app.current_perfil',true)='ADMINISTRADOR')
);
CREATE POLICY estornar ON public.caixa_movimentos FOR INSERT TO korus_runtime WITH CHECK (
  tipo='ESTORNO_VENDA' AND empresa_id=(SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
  AND filial_id=(SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
  AND ator_usuario_id=(SELECT nullif(current_setting('app.current_usuario_id',true),'')::uuid)
  AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
  AND current_setting('app.current_access',true)='READ_WRITE'
  AND (SELECT public.korus_authorization_contexto_atual_valido())
);

ALTER TABLE public.vendas DROP CONSTRAINT venda_final_chk,
  ADD CONSTRAINT venda_final_chk CHECK (
    (estado NOT IN ('CONCLUIDA','DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL') AND num_nonnulls(concluida_por,concluida_em,comercial,dinheiro_recebido,troco)=0)
    OR (estado IN ('CONCLUIDA','DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL','CANCELADA') AND num_nonnulls(concluida_por,concluida_em,comercial,dinheiro_recebido,troco,expira_em)=6
      AND concluida_em < expira_em AND NOT ajuste_rejeitado AND dinheiro_recebido <> 'NaN'
      AND troco BETWEEN 0 AND dinheiro_recebido AND jsonb_typeof(comercial)='object'
      AND comercial ?& ARRAY['subtotal','totalLiquido','valorMonetario','ajuste','politica','aprovacaoId',
        'versaoComercial','exigeAprovacao','limite','limiteMonetario','elegivelComercialmente','estadoAprovacao','ajusteRejeitado'])
  );
ALTER TABLE public.chaves_vendas DROP CONSTRAINT chaves_vendas_acao_chk,
  ADD CONSTRAINT chaves_vendas_acao_chk CHECK (
    (acao='INICIAR_VENDA' AND estado='EM_ANDAMENTO' AND versao=1 AND cliente_id IS NULL AND expira_em IS NULL)
    OR (acao='VINCULAR_CLIENTE' AND estado='EM_ANDAMENTO' AND versao>1 AND cliente_id IS NOT NULL)
    OR (acao IN ('INCLUIR_ITEM','ALTERAR_ITEM','REMOVER_ITEM','AJUSTAR_VENDA','APROVAR_AJUSTE','REJEITAR_AJUSTE')
        AND versao>1 AND estado='EM_ANDAMENTO' AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='SOLICITAR_APROVACAO' AND versao>1 AND estado='AGUARDANDO_APROVACAO_DESCONTO'
        AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='CONCLUIR_VENDA' AND estado='CONCLUIDA' AND versao>1
        AND cliente_id IS NOT NULL AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (versao>1 AND resultado IS NOT NULL AND cliente_id IS NOT NULL AND expira_em IS NOT NULL AND (
      (acao='CANCELAR_CONCLUIDA' AND estado='CANCELADA')
      OR (acao='DEVOLVER_VENDA' AND estado IN ('DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL'))
      OR (acao='INSPECIONAR_VENDA' AND estado IN ('DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL','CANCELADA'))))
    OR (acao='CANCELAR_VENDA' AND estado='CANCELADA' AND versao>1)
  );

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
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA')))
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
    IF NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA','ESTORNO_VENDA') THEN NEW.ocorrido_em := clock_timestamp(); END IF;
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
    ELSIF NEW.tipo IN ('PAGAMENTO_VENDA','ESTORNO_VENDA') AND v_tipo_chave::text <> NEW.tipo::text THEN
        RAISE EXCEPTION 'Comando incompatível com venda.' USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'FUNDO' AND v_tipo_chave NOT IN ('ABRIR', 'FUNDO') THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com fundo.'
            USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'SANGRIA' AND v_tipo_chave <> 'SANGRIA' THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com sangria.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo IN ('FUNDO','SANGRIA') AND (NEW.motivo IS NULL OR char_length(btrim(NEW.motivo)) = 0) THEN
        RAISE EXCEPTION 'Fundo e sangria exigem motivo.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo IN ('SANGRIA','ESTORNO_VENDA') AND NEW.meio='DINHEIRO' THEN
        SELECT COALESCE(SUM(
            CASE
                WHEN tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') AND meio = 'DINHEIRO' THEN valor
                WHEN tipo IN ('SANGRIA','ESTORNO_VENDA') AND meio = 'DINHEIRO' THEN -valor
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
        IF NEW.tipo::TEXT = 'ESTORNO_VENDA' THEN
            IF NOT EXISTS (
              SELECT FROM public.chaves_caixa c JOIN public.caixa_movimentos m USING(empresa_id,chave_idempotencia)
              JOIN public.estornos_venda e ON e.movimento_id=m.id
              JOIN public.operacoes_pos_venda o ON o.id=e.operacao_id
              JOIN public.chaves_vendas v ON v.venda_id=o.venda_id AND v.versao=o.versao
              WHERE c.empresa_id=NEW.empresa_id AND c.chave_idempotencia=NEW.chave_idempotencia
                AND c.tipo='ESTORNO_VENDA' AND m.tipo='ESTORNO_VENDA' AND c.hash_conteudo=v.hash_conteudo
                AND m.ator_usuario_id=o.ator_usuario_id AND e.caixa_id=o.caixa_id
                AND c.resultado=jsonb_build_object('pagamentoId',e.pagamento_id,'movimentoId',m.id,
                  'vendaId',o.venda_id,'operacaoId',o.id)
            ) THEN RAISE EXCEPTION 'Estorno sem operação ou recibo' USING ERRCODE='23514'; END IF;
            RETURN NULL;
        END IF;
        IF NEW.tipo::TEXT = 'PAGAMENTO_VENDA' THEN
            IF NOT EXISTS (
              SELECT FROM public.chaves_caixa c JOIN public.caixa_movimentos m USING(empresa_id,chave_idempotencia)
              JOIN public.pagamentos_venda p ON p.movimento_id=m.id
              JOIN public.vendas v ON v.id=p.venda_id
              WHERE c.empresa_id=NEW.empresa_id AND c.chave_idempotencia=NEW.chave_idempotencia
                AND v.estado='CONCLUIDA' AND m.ator_usuario_id=v.concluida_por
                AND c.resultado=jsonb_build_object('pagamentoId',p.id,'movimentoId',m.id,'vendaId',v.id)
            ) THEN RAISE EXCEPTION 'Pagamento sem venda ou recibo' USING ERRCODE='23514'; END IF;
            RETURN NULL;
        END IF;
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
                    WHEN m.tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') THEN m.valor
                    WHEN m.tipo IN ('SANGRIA','ESTORNO_VENDA') THEN -m.valor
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


-- A policy de edição do carrinho continua restrita aos estados anteriores à conclusão.
CREATE POLICY pos_venda ON public.vendas FOR UPDATE TO korus_runtime
  USING (concluida_em IS NOT NULL AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
    AND current_setting('app.current_access',true)='READ_WRITE'
    AND filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid)
  WITH CHECK (concluida_em IS NOT NULL AND current_setting('app.current_perfil',true)='ADMINISTRADOR');
CREATE FUNCTION public.korus_transicao_pos_venda() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF OLD.concluida_em IS NULL THEN
    IF NEW.concluida_em IS NOT NULL AND NEW.estado<>'CONCLUIDA' THEN
      RAISE EXCEPTION 'Conclusão obrigatória' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW)-'estado'-'versao') IS DISTINCT FROM (to_jsonb(OLD)-'estado'-'versao')
    OR NEW.versao<>OLD.versao+1 OR NOT EXISTS (
      SELECT FROM public.operacoes_pos_venda o WHERE o.venda_id=NEW.id AND o.versao=NEW.versao AND (
        (o.acao='CANCELAR_CONCLUIDA' AND OLD.estado='CONCLUIDA' AND NEW.estado='CANCELADA')
        OR (o.acao='DEVOLVER_VENDA' AND OLD.estado IN ('CONCLUIDA','DEVOLVIDA_PARCIAL')
          AND NEW.estado IN ('DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL'))
        OR (o.acao='INSPECIONAR_VENDA' AND OLD.estado=NEW.estado)))
  THEN RAISE EXCEPTION 'Alteração de venda encerrada' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_transicao_pos_venda() FROM PUBLIC;
CREATE TRIGGER transicao_pos_venda BEFORE UPDATE ON public.vendas
  FOR EACH ROW EXECUTE FUNCTION public.korus_transicao_pos_venda();

-- Todos os filhos são inseridos antes do avanço da versão, sob o lock do pai.
-- Isso impede anexar linhas a operações já confirmadas.
CREATE FUNCTION public.korus_inserir_pos_venda() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE atual int; op public.operacoes_pos_venda;
BEGIN
  SELECT versao INTO atual FROM public.vendas WHERE id=NEW.venda_id AND concluida_em IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda incompatível' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='operacoes_pos_venda' THEN
    op:=NEW;
    IF op.origem_id IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.operacoes_pos_venda WHERE id=op.origem_id AND origem_id IS NULL AND versao<=atual
    ) THEN RAISE EXCEPTION 'Origem inválida' USING ERRCODE='23514'; END IF;
    IF op.caixa_id IS NOT NULL THEN
      PERFORM public.korus_caixa_bloquear_aberto(op.empresa_id,op.filial_id,op.caixa_id);
    END IF;
    NEW.ocorrido_em:=clock_timestamp();
  ELSE
    SELECT * INTO STRICT op FROM public.operacoes_pos_venda WHERE id=NEW.operacao_id;
    IF op.origem_id IS NOT NULL AND TG_TABLE_NAME<>'inspecoes_venda' THEN
      RAISE EXCEPTION 'Inspeção sem efeito financeiro' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME='itens_pos_venda' THEN
      PERFORM 1 FROM public.produtos WHERE id=NEW.produto_id FOR UPDATE;
    ELSIF TG_TABLE_NAME='inspecoes_venda' THEN
      IF NOT EXISTS (SELECT FROM public.itens_pos_venda i WHERE i.id=NEW.item_pos_venda_id
        AND i.operacao_id=coalesce(op.origem_id,op.id))
      THEN RAISE EXCEPTION 'Item fora da operação' USING ERRCODE='23514'; END IF;
    END IF;
  END IF;
  IF op.versao<>atual+1 OR op.ator_usuario_id IS DISTINCT FROM nullif(current_setting('app.current_usuario_id',true),'')::uuid
  THEN RAISE EXCEPTION 'Operação fora da versão ou ator' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_inserir_pos_venda() FROM PUBLIC;
DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['operacoes_pos_venda','itens_pos_venda','inspecoes_venda','estornos_venda'] LOOP
    EXECUTE format('CREATE TRIGGER inserir_pos_venda BEFORE INSERT ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.korus_inserir_pos_venda()',tabela);
  END LOOP;
END $$;

CREATE FUNCTION public.korus_commit_pos_venda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE v public.vendas; integral boolean; total numeric;
BEGIN
  SELECT * INTO STRICT v FROM public.vendas WHERE id=NEW.venda_id;
  IF v.versao<>NEW.versao OR NOT EXISTS (
    SELECT FROM public.chaves_vendas c JOIN public.eventos_auditoria a
      ON a.empresa_id=c.empresa_id AND a.filial_id=c.filial_id AND a.ator_usuario_id=c.ator_usuario_id
      AND a.entidade='VENDA' AND a.entidade_id=v.id AND a.acao=c.acao AND a.escopo='OPERACIONAL'
      AND a.resultado='SUCESSO' AND a.depois->>'operacaoId'=NEW.id::text
    WHERE c.venda_id=v.id AND c.versao=NEW.versao AND c.acao=NEW.acao AND c.estado=v.estado
      AND c.ator_usuario_id=NEW.ator_usuario_id AND c.resultado->>'operacaoId'=NEW.id::text
  ) THEN RAISE EXCEPTION 'Versão, recibo ou auditoria ausente' USING ERRCODE='23514'; END IF;

  IF NEW.origem_id IS NULL THEN
    SELECT sum(valor) INTO total FROM public.itens_pos_venda WHERE operacao_id=NEW.id;
    IF total IS NULL OR total<>(SELECT coalesce(sum(valor),0) FROM public.estornos_venda WHERE operacao_id=NEW.id)
      OR EXISTS (SELECT FROM public.estornos_venda e JOIN public.caixa_movimentos m ON m.id=e.movimento_id
        WHERE e.operacao_id=NEW.id AND (m.tipo<>'ESTORNO_VENDA' OR e.caixa_id<>NEW.caixa_id OR NOT EXISTS (
          SELECT FROM public.eventos_auditoria a WHERE a.entidade='ESTORNO_VENDA' AND a.entidade_id=e.id
            AND a.acao='ESTORNO_VENDA' AND a.empresa_id=e.empresa_id AND a.filial_id=e.filial_id
            AND a.ator_usuario_id=NEW.ator_usuario_id AND a.escopo='OPERACIONAL' AND a.resultado='SUCESSO')))
      OR EXISTS (SELECT FROM public.pagamentos_venda p WHERE p.venda_id=v.id AND p.liquido<
        (SELECT sum(e.valor) FROM public.estornos_venda e WHERE e.pagamento_id=p.id))
    THEN RAISE EXCEPTION 'Estorno incompatível' USING ERRCODE='23514'; END IF;

    IF EXISTS (
      SELECT FROM public.itens_pos_venda d JOIN public.itens_venda i ON i.id=d.item_venda_id
      LEFT JOIN public.itens_venda_unidades u ON u.item_id=i.id AND u.unidade_id=d.unidade_id
      WHERE d.operacao_id=NEW.id AND (i.removido_em IS NOT NULL OR i.liquido IS NULL
        OR (i.controle_estoque='UNIDADES')<>(d.unidade_id IS NOT NULL)
        OR (d.unidade_id IS NOT NULL AND (u.liquido IS DISTINCT FROM d.valor OR NOT EXISTS (
          SELECT FROM public.reservas_venda r JOIN public.movimentos_estoque m ON m.item_venda_id=r.item_id
          WHERE r.item_id=i.id AND r.estado='CONSUMIDA' AND r.unidade_id=d.unidade_id AND d.unidade_id=ANY(m.unidades_ids)))))
    ) THEN RAISE EXCEPTION 'Sem consumo correspondente' USING ERRCODE='23514'; END IF;

    IF EXISTS (SELECT FROM public.itens_venda i JOIN public.itens_pos_venda d ON d.item_venda_id=i.id
      WHERE i.venda_id=v.id GROUP BY i.id
      HAVING sum(d.quantidade)>i.quantidade OR sum(d.valor)>i.liquido OR
        (i.controle_estoque='QUANTIDADE' AND sum(d.valor)*100<>
          div(2*i.liquido*100*sum(d.quantidade)+i.quantidade,2::numeric*i.quantidade)))
    THEN RAISE EXCEPTION 'Quantidade ou rateio excedido' USING ERRCODE='23514'; END IF;
    SELECT NOT EXISTS (SELECT FROM public.itens_venda i WHERE i.venda_id=v.id AND i.removido_em IS NULL
      AND i.quantidade IS DISTINCT FROM (SELECT sum(quantidade) FROM public.itens_pos_venda WHERE item_venda_id=i.id))
      INTO integral;
    IF integral<>(v.estado IN ('CANCELADA','DEVOLVIDA_INTEGRAL'))
    THEN RAISE EXCEPTION 'Destinação incompleta' USING ERRCODE='23514'; END IF;
  ELSIF NOT EXISTS (SELECT FROM public.inspecoes_venda WHERE operacao_id=NEW.id) THEN
    RAISE EXCEPTION 'Inspeção vazia' USING ERRCODE='23514';
  END IF;

  IF EXISTS (
    SELECT FROM public.inspecoes_venda s JOIN public.itens_pos_venda i ON i.id=s.item_pos_venda_id
    LEFT JOIN public.movimentos_estoque m ON m.inspecao_venda_id=s.id
    JOIN public.produtos p ON p.id=i.produto_id
    LEFT JOIN public.locais_estoque l ON l.id=s.local_id
    LEFT JOIN public.unidades_fisicas u ON u.id=i.unidade_id
    WHERE s.operacao_id=NEW.id AND (
      NOT EXISTS (SELECT FROM public.eventos_auditoria a WHERE a.empresa_id=s.empresa_id AND a.filial_id=s.filial_id
        AND a.ator_usuario_id=NEW.ator_usuario_id AND a.escopo='OPERACIONAL' AND a.resultado='SUCESSO'
        AND a.entidade='INSPECAO_VENDA' AND a.entidade_id=s.id AND a.acao='INSPECIONAR_ITEM_VENDA')
      OR i.quantidade<(SELECT sum(quantidade) FROM public.inspecoes_venda WHERE item_pos_venda_id=i.id)
      OR (s.resultado='APTO_REVENDA')<>(m.id IS NOT NULL)
      OR (m.id IS NOT NULL AND (m.quantidade<>s.quantidade OR m.produto_id<>i.produto_id
        OR NOT EXISTS (SELECT FROM public.eventos_auditoria a WHERE a.empresa_id=s.empresa_id AND a.filial_id=s.filial_id
          AND a.ator_usuario_id=NEW.ator_usuario_id AND a.escopo='OPERACIONAL' AND a.resultado='SUCESSO'
          AND a.entidade='MOVIMENTO_ESTOQUE' AND a.entidade_id=m.id AND a.acao='REGISTRAR_ENTRADA_ESTOQUE')
        OR p.excluido_em IS NOT NULL OR l.ativo IS NOT TRUE OR m.local_id IS DISTINCT FROM s.local_id
        OR m.ator_usuario_id<>NEW.ator_usuario_id OR m.unidades_ids IS DISTINCT FROM
          CASE WHEN i.unidade_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[i.unidade_id] END
        OR (i.unidade_id IS NOT NULL AND (u.local_atual_id IS DISTINCT FROM s.local_id
          OR u.classificacao_atual IS DISTINCT FROM 'PROPRIO_LOJA')))))
  ) THEN RAISE EXCEPTION 'Reposição ou resolução incompatível' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_commit_pos_venda() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER commit_pos_venda AFTER INSERT ON public.operacoes_pos_venda
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_commit_pos_venda();

-- A baixa pertence ao item daquela venda. Uma aptidão antiga não libera outro ciclo.
CREATE INDEX consumo_unidade_venda ON public.reservas_venda(unidade_id,item_id)
  WHERE estado='CONSUMIDA' AND unidade_id IS NOT NULL;
CREATE FUNCTION public.korus_unidade_vendida(alvo uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.reservas_venda r
    WHERE r.unidade_id=alvo AND r.estado='CONSUMIDA' AND NOT EXISTS (
      SELECT FROM public.itens_pos_venda d JOIN public.inspecoes_venda s ON s.item_pos_venda_id=d.id
      WHERE d.venda_id=r.venda_id AND d.item_venda_id=r.item_id AND d.unidade_id=r.unidade_id
        AND s.resultado='APTO_REVENDA'))
$$;
CREATE FUNCTION public.korus_pendencia_pos_venda(produto uuid) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.itens_pos_venda d WHERE d.produto_id=produto
    AND d.quantidade>(SELECT coalesce(sum(s.quantidade),0) FROM public.inspecoes_venda s WHERE s.item_pos_venda_id=d.id))
$$;
CREATE FUNCTION public.korus_referencia_venda(alvo uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS(SELECT FROM public.vendas WHERE id=alvo)
    OR EXISTS(SELECT FROM public.itens_venda WHERE id=alvo)
    OR EXISTS(SELECT FROM public.operacoes_pos_venda WHERE id=alvo)
    OR EXISTS(SELECT FROM public.itens_pos_venda WHERE id=alvo)
    OR EXISTS(SELECT FROM public.inspecoes_venda WHERE id=alvo)
    OR EXISTS(SELECT FROM public.estornos_venda WHERE id=alvo)
    OR EXISTS(SELECT FROM public.pagamentos_venda WHERE id=alvo)
$$;
REVOKE ALL ON FUNCTION public.korus_unidade_vendida(uuid),public.korus_pendencia_pos_venda(uuid),
  public.korus_referencia_venda(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_unidade_vendida(uuid),public.korus_pendencia_pos_venda(uuid),
  public.korus_referencia_venda(uuid) TO korus_runtime;

CREATE FUNCTION public.korus_guarda_pos_venda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='produtos' THEN
    IF public.korus_pendencia_pos_venda(NEW.id) THEN
      RAISE EXCEPTION 'Inspeção pendente' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='unidades_fisicas' THEN
    IF public.korus_unidade_vendida(NEW.id) THEN
      RAISE EXCEPTION 'Unidade vendida sem inspeção apta' USING ERRCODE='23514';
    END IF;
  ELSE
    IF (NEW.inspecao_venda_id IS NULL AND NEW.operacao_vinculada_id IS NOT NULL
      AND public.korus_referencia_venda(NEW.operacao_vinculada_id))
      OR (NEW.inspecao_venda_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM public.inspecoes_venda s JOIN public.operacoes_pos_venda o ON o.id=s.operacao_id
        JOIN public.vendas v ON v.id=o.venda_id
        WHERE s.id=NEW.inspecao_venda_id AND s.resultado='APTO_REVENDA' AND o.versao=v.versao+1))
      OR (NEW.sentido='AUMENTO' AND EXISTS (SELECT FROM unnest(NEW.unidades_ids) u WHERE public.korus_unidade_vendida(u)))
    THEN RAISE EXCEPTION 'Vínculo de venda incompatível' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_guarda_pos_venda() FROM PUBLIC;
CREATE TRIGGER guarda_exclusao_pos BEFORE UPDATE ON public.produtos
  FOR EACH ROW WHEN (OLD.excluido_em IS NULL AND NEW.excluido_em IS NOT NULL)
  EXECUTE FUNCTION public.korus_guarda_pos_venda();
CREATE TRIGGER guarda_unidade_pos BEFORE UPDATE ON public.unidades_fisicas
  FOR EACH ROW WHEN (NEW.classificacao_atual IS NOT NULL OR NEW.local_atual_id IS NOT NULL)
  EXECUTE FUNCTION public.korus_guarda_pos_venda();
CREATE TRIGGER guarda_movimento_pos BEFORE INSERT ON public.movimentos_estoque
  FOR EACH ROW EXECUTE FUNCTION public.korus_guarda_pos_venda();

COMMIT;
