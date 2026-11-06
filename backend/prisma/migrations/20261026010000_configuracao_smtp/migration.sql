BEGIN;

CREATE TABLE public.configuracao_smtp (
  id UUID PRIMARY KEY CHECK (id = '00000000-0000-0000-0000-000000000061'),
  dados_cifrados TEXT NOT NULL CHECK (length(dados_cifrados) BETWEEN 1 AND 16384),
  versao INTEGER NOT NULL CHECK (versao > 0),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.configuracao_smtp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracao_smtp FORCE ROW LEVEL SECURITY;
CREATE POLICY configuracao_smtp_migrator ON public.configuracao_smtp TO korus_migrator
  USING (true) WITH CHECK (true);
REVOKE ALL ON public.configuracao_smtp FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_admin_consultar_smtp() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  RETURN (SELECT jsonb_build_object('dadosCifrados', dados_cifrados, 'versao', versao)
    FROM public.configuracao_smtp);
END $$;

CREATE FUNCTION public.korus_admin_salvar_smtp(p_dados TEXT, p_versao INTEGER) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_anterior INTEGER; v_nova INTEGER;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_dados IS NULL OR length(p_dados) NOT BETWEEN 1 AND 16384
    OR p_versao IS NULL OR p_versao < 0 THEN
    RAISE EXCEPTION 'Configuração inválida' USING ERRCODE = 'K0400';
  END IF;
  -- Serializa inclusive a primeira gravação, sem last-write-wins silencioso.
  PERFORM pg_advisory_xact_lock(61, 1);
  SELECT versao INTO v_anterior FROM public.configuracao_smtp;
  IF COALESCE(v_anterior, 0) <> p_versao THEN
    RAISE EXCEPTION 'Configuração alterada por outro administrador' USING ERRCODE = 'K0409';
  END IF;
  v_nova := p_versao + 1;
  INSERT INTO public.configuracao_smtp(id, dados_cifrados, versao, updated_at)
    VALUES ('00000000-0000-0000-0000-000000000061', p_dados, v_nova, clock_timestamp())
    ON CONFLICT (id) DO UPDATE SET dados_cifrados = EXCLUDED.dados_cifrados,
      versao = EXCLUDED.versao, updated_at = EXCLUDED.updated_at;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade,
    entidade_id, resultado, escopo, empresa_id, antes, depois)
    VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID,
      'ALTERAR_CONFIGURACAO_SMTP', 'CONFIGURACAO_SMTP', '00000000-0000-0000-0000-000000000061',
      'SUCESSO', 'ADMINISTRATIVO', NULL,
      jsonb_build_object('versao', COALESCE(v_anterior, 0)), jsonb_build_object('versao', v_nova));
  RETURN v_nova;
END $$;

-- Porta interna do processador: nunca é exposta em controller; retorna somente ciphertext.
CREATE FUNCTION public.korus_smtp_para_envio() RETURNS JSONB
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('dadosCifrados', dados_cifrados, 'versao', versao)
    FROM public.configuracao_smtp
$$;

REVOKE ALL ON FUNCTION public.korus_admin_consultar_smtp(), public.korus_admin_salvar_smtp(TEXT, INTEGER),
  public.korus_smtp_para_envio() FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_consultar_smtp(), public.korus_admin_salvar_smtp(TEXT, INTEGER),
  public.korus_smtp_para_envio() TO korus_runtime;

COMMIT;
