BEGIN;
ALTER TABLE public.movimentos_estoque ADD COLUMN unidades_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE public.movimentos_locais ADD COLUMN unidades_ids UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE public.unidades_fisicas
  ADD COLUMN conferida BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN classificacao_atual public.estoque_classificacao,
  ADD COLUMN local_atual_id UUID,
  ADD COLUMN versao_estoque UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD CONSTRAINT unidade_local_atual_fkey FOREIGN KEY (local_atual_id, empresa_id, filial_id)
    REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT,
  ADD CONSTRAINT unidade_posicao_check CHECK (
    (classificacao_atual IS NULL AND local_atual_id IS NULL) OR
    (classificacao_atual IS NOT NULL AND conferida AND classificacao_atual = 'PROPRIO_LOJA' AND local_atual_id IS NOT NULL) OR
    (classificacao_atual IS NOT NULL AND conferida AND classificacao_atual = 'PROPRIO_TERCEIRO' AND local_atual_id IS NULL));
CREATE INDEX unidades_local_atual_idx ON public.unidades_fisicas (empresa_id, filial_id, local_atual_id, produto_id);
ALTER TABLE public.locais_estoque ADD COLUMN versao UUID NOT NULL DEFAULT gen_random_uuid();
CREATE FUNCTION public.korus_versionar_local() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.versao := gen_random_uuid(); RETURN NEW; END $$;
CREATE TRIGGER locais_versao BEFORE UPDATE ON public.locais_estoque FOR EACH ROW EXECUTE FUNCTION public.korus_versionar_local();

CREATE TABLE public.reconciliacoes_estoque (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  produto_id UUID NOT NULL,
  chave_idempotencia UUID NOT NULL,
  hash_conteudo CHAR(64) NOT NULL,
  ator_usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  resultado JSONB NOT NULL,
  UNIQUE (empresa_id, chave_idempotencia),
  FOREIGN KEY (produto_id, empresa_id, filial_id) REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT
);
CREATE INDEX reconciliacoes_produto_idx ON public.reconciliacoes_estoque (empresa_id, filial_id, produto_id, ocorrido_em, id);
CREATE INDEX reconciliacoes_ator_idx ON public.reconciliacoes_estoque (ator_usuario_id);
CREATE TRIGGER reconciliacoes_chave BEFORE INSERT ON public.reconciliacoes_estoque
  FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_estoque();
ALTER TABLE public.reconciliacoes_estoque ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliacoes_estoque FORCE ROW LEVEL SECURITY;
CREATE POLICY migrator ON public.reconciliacoes_estoque TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY leitura ON public.reconciliacoes_estoque FOR SELECT TO korus_runtime USING (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id', true), '')::uuid)
  AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
  AND (SELECT public.korus_authorization_contexto_atual_valido()));
CREATE POLICY insercao ON public.reconciliacoes_estoque FOR INSERT TO korus_runtime WITH CHECK (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id', true), '')::uuid)
  AND ator_usuario_id = (SELECT nullif(current_setting('app.current_usuario_id', true), '')::uuid)
  AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
  AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
  AND (SELECT public.korus_authorization_contexto_atual_valido()));
REVOKE ALL ON public.reconciliacoes_estoque FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.reconciliacoes_estoque TO korus_runtime;
GRANT UPDATE (conferida, classificacao_atual, local_atual_id, versao_estoque) ON public.unidades_fisicas TO korus_runtime;
CREATE POLICY composicao ON public.unidades_fisicas FOR UPDATE TO korus_runtime USING (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id', true), '')::uuid)
  AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
  AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
  AND (SELECT public.korus_authorization_contexto_atual_valido())) WITH CHECK (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id', true), '')::uuid)
  AND (SELECT public.korus_authorization_contexto_atual_valido()));

-- Identidade continua imutável; mesma ordem do motor também nas escritas diretas.
CREATE FUNCTION public.korus_proteger_composicao_unidade() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM public.produtos WHERE id = NEW.produto_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id FOR UPDATE;
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.empresa_id, NEW.filial_id, NEW.produto_id, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.empresa_id, OLD.filial_id, OLD.produto_id, OLD.created_at) THEN
    RAISE EXCEPTION 'unit identity immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.local_atual_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(NEW.empresa_id::text), hashtext('local:' || NEW.local_atual_id::text));
    IF NOT EXISTS (SELECT 1 FROM public.locais_estoque WHERE id = NEW.local_atual_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id AND ativo) THEN
      RAISE EXCEPTION 'local unavailable' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.versao_estoque := gen_random_uuid();
  RETURN NEW;
END $$;
CREATE TRIGGER unidades_composicao BEFORE INSERT OR UPDATE ON public.unidades_fisicas FOR EACH ROW EXECUTE FUNCTION public.korus_proteger_composicao_unidade();
CREATE FUNCTION public.korus_proteger_exclusao_produto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.excluido_em IS NULL AND NEW.excluido_em IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.saldos_estoque WHERE produto_id = OLD.id AND
      (quantidade_disponivel > 0 OR quantidade_reservada > 0 OR quantidade_em_transito > 0)) OR
    EXISTS (SELECT 1 FROM public.unidades_fisicas WHERE produto_id = OLD.id AND (NOT conferida OR classificacao_atual IS NOT NULL))) THEN
    RAISE EXCEPTION 'product has pending stock' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER produtos_exclusao_estoque BEFORE UPDATE ON public.produtos FOR EACH ROW EXECUTE FUNCTION public.korus_proteger_exclusao_produto();
COMMIT;
