BEGIN;

CREATE TABLE public.login_limites (
  dimensao SMALLINT NOT NULL CHECK (dimensao BETWEEN 1 AND 3),
  chave CHAR(64) NOT NULL CHECK (chave ~ '^[0-9a-f]{64}$'),
  geracao UUID NOT NULL,
  inicio TIMESTAMPTZ(3) NOT NULL,
  expira_em TIMESTAMPTZ(3) NOT NULL CHECK (expira_em > inicio),
  sequencia BIGINT NOT NULL CHECK (sequencia > 0),
  reset_ate BIGINT NOT NULL DEFAULT 0 CHECK (reset_ate >= 0 AND reset_ate <= sequencia),
  admissoes INTEGER NOT NULL CHECK (admissoes BETWEEN 0 AND 100000 AND admissoes = sequencia - reset_ate),
  PRIMARY KEY (dimensao, chave),
  CHECK (dimensao <> 1 OR reset_ate = 0)
);
CREATE INDEX login_limites_expiracao_idx ON public.login_limites(expira_em);

-- Unpredictable server-only receipts, never sessions or credential material.
-- No FK to counters: a later generation/physical purge cannot create ABA.
CREATE TABLE public.login_admissoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conta_chave CHAR(64) NOT NULL CHECK (conta_chave ~ '^[0-9a-f]{64}$'),
  par_chave CHAR(64) NOT NULL CHECK (par_chave ~ '^[0-9a-f]{64}$'),
  conta_geracao UUID NOT NULL,
  par_geracao UUID NOT NULL,
  conta_sequencia BIGINT NOT NULL CHECK (conta_sequencia > 0),
  par_sequencia BIGINT NOT NULL CHECK (par_sequencia > 0),
  expira_em TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX login_admissoes_expiracao_idx ON public.login_admissoes(expira_em);

CREATE TABLE public.login_telemetria (
  hora TIMESTAMPTZ(3) NOT NULL,
  evento TEXT NOT NULL CHECK (evento IN ('admitted','success','failure','limited','unavailable','origin_failure','latency','purge_failure','storage')),
  quantidade BIGINT NOT NULL CHECK (quantidade > 0),
  total_ms DOUBLE PRECISION NOT NULL CHECK (total_ms >= 0 AND total_ms < 'Infinity'::float8),
  max_ms DOUBLE PRECISION NOT NULL CHECK (max_ms >= 0 AND max_ms <= total_ms),
  armazenamento_bytes BIGINT CHECK (armazenamento_bytes >= 0),
  linhas_estimadas BIGINT CHECK (linhas_estimadas >= 0),
  CHECK ((evento='storage') = (armazenamento_bytes IS NOT NULL AND linhas_estimadas IS NOT NULL)),
  PRIMARY KEY (hora, evento)
);

ALTER TABLE public.login_limites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_limites FORCE ROW LEVEL SECURITY;
CREATE POLICY login_limites_migrator ON public.login_limites TO korus_migrator USING (true) WITH CHECK (true);
ALTER TABLE public.login_admissoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_admissoes FORCE ROW LEVEL SECURITY;
CREATE POLICY login_admissoes_migrator ON public.login_admissoes TO korus_migrator USING (true) WITH CHECK (true);
ALTER TABLE public.login_telemetria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_telemetria FORCE ROW LEVEL SECURITY;
CREATE POLICY login_telemetria_migrator ON public.login_telemetria TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.login_limites, public.login_admissoes, public.login_telemetria FROM PUBLIC, korus_runtime;

-- Private helper. All blocking advisory locks are acquired by their signed
-- bigint ID, including hash collisions; different logical key order cannot
-- invert the physical lock order. No global lock. Purge uses try-lock only.
CREATE FUNCTION public.korus_login_lock_id(p_dim INTEGER, p_key TEXT) RETURNS BIGINT
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
  SELECT hashtextextended('korus.login.v1:' || p_dim::text || ':' || p_key, 0)
$$;
REVOKE ALL ON FUNCTION public.korus_login_lock_id(INTEGER,TEXT) FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_login_admitir(p_keys TEXT[], p_limits INTEGER[], p_windows INTEGER[])
RETURNS TABLE(receipt UUID, retry_after INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i INTEGER; lock_id BIGINT; agora TIMESTAMPTZ(3); espera INTEGER := 0;
  c public.login_limites%ROWTYPE; conta public.login_limites%ROWTYPE; par public.login_limites%ROWTYPE;
  recibo UUID;
BEGIN
  IF array_length(p_keys,1) IS DISTINCT FROM 3 OR array_length(p_limits,1) IS DISTINCT FROM 3
     OR array_length(p_windows,1) IS DISTINCT FROM 3 OR array_ndims(p_keys) <> 1
     OR array_ndims(p_limits) <> 1 OR array_ndims(p_windows) <> 1
     OR array_lower(p_keys,1) <> 1 OR array_lower(p_limits,1) <> 1 OR array_lower(p_windows,1) <> 1
  THEN RAISE EXCEPTION 'Configuração inválida' USING ERRCODE='K0400'; END IF;
  FOR i IN 1..3 LOOP
    IF p_keys[i] IS NULL OR p_keys[i] !~ '^[0-9a-f]{64}$' OR p_limits[i] IS NULL
       OR p_limits[i] NOT BETWEEN 1 AND 100000 OR p_windows[i] IS NULL OR p_windows[i] NOT BETWEEN 1 AND 86400
    THEN RAISE EXCEPTION 'Configuração inválida' USING ERRCODE='K0400'; END IF;
  END LOOP;
  FOR lock_id IN SELECT DISTINCT public.korus_login_lock_id(n,p_keys[n]) FROM generate_series(1,3) n ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(lock_id);
  END LOOP;
  -- The authoritative time is sampled AFTER all waits. Rejections do no DML.
  agora := clock_timestamp();
  FOR i IN 1..3 LOOP
    SELECT * INTO c FROM public.login_limites WHERE dimensao=i AND chave=p_keys[i];
    IF FOUND AND c.expira_em > agora AND c.admissoes >= p_limits[i] THEN
      espera := greatest(espera, ceil(extract(epoch FROM c.expira_em-agora))::integer);
    END IF;
  END LOOP;
  IF espera > 0 THEN RETURN QUERY SELECT NULL::UUID, espera; RETURN; END IF;
  FOR i IN 1..3 LOOP
    SELECT * INTO c FROM public.login_limites WHERE dimensao=i AND chave=p_keys[i];
    IF NOT FOUND OR c.expira_em <= agora OR c.admissoes=0 THEN
      INSERT INTO public.login_limites(dimensao,chave,geracao,inicio,expira_em,sequencia,reset_ate,admissoes)
      VALUES(i,p_keys[i],gen_random_uuid(),agora,agora+make_interval(secs=>p_windows[i]),1,0,1)
      ON CONFLICT(dimensao,chave) DO UPDATE SET geracao=EXCLUDED.geracao,inicio=EXCLUDED.inicio,
        expira_em=EXCLUDED.expira_em,sequencia=1,reset_ate=0,admissoes=1
      RETURNING * INTO c;
    ELSE
      UPDATE public.login_limites SET sequencia=sequencia+1,admissoes=admissoes+1
      WHERE dimensao=i AND chave=p_keys[i] RETURNING * INTO c;
    END IF;
    IF i=2 THEN conta:=c; END IF;
    IF i=3 THEN par:=c; END IF;
  END LOOP;
  INSERT INTO public.login_admissoes(conta_chave,par_chave,conta_geracao,par_geracao,conta_sequencia,par_sequencia,expira_em)
  VALUES(p_keys[2],p_keys[3],conta.geracao,par.geracao,conta.sequencia,par.sequencia,greatest(conta.expira_em,par.expira_em))
  RETURNING id INTO recibo;
  RETURN QUERY SELECT recibo, 0;
END $$;

-- Reset and session replacement share the transaction/connection. A missing or
-- replayed receipt cannot create another session. The existing function retains
-- credential revision, eligibility locks, session uniqueness and LOGIN event.
CREATE FUNCTION public.korus_auth_login_limitado(p_usuario UUID,p_versao UUID,p_token_hash TEXT,p_recibo UUID)
RETURNS TABLE(usuario_id UUID,perfil TEXT,empresa_id UUID,filial_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r public.login_admissoes%ROWTYPE; identity_row RECORD; lock_id BIGINT;
BEGIN
  SELECT * INTO r FROM public.login_admissoes WHERE id=p_recibo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Admissão indisponível' USING ERRCODE='K0503'; END IF;
  FOR lock_id IN SELECT DISTINCT public.korus_login_lock_id(d,k) FROM
    (VALUES(2,r.conta_chave::text),(3,r.par_chave::text)) v(d,k) ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(lock_id);
  END LOOP;
  SELECT * INTO identity_row FROM public.korus_auth_login(p_usuario,p_versao,p_token_hash);
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.login_limites SET reset_ate=greatest(reset_ate,r.conta_sequencia),
    admissoes=(sequencia-greatest(reset_ate,r.conta_sequencia))::integer
    WHERE dimensao=2 AND chave=r.conta_chave AND geracao=r.conta_geracao;
  UPDATE public.login_limites SET reset_ate=greatest(reset_ate,r.par_sequencia),
    admissoes=(sequencia-greatest(reset_ate,r.par_sequencia))::integer
    WHERE dimensao=3 AND chave=r.par_chave AND geracao=r.par_geracao;
  DELETE FROM public.login_admissoes WHERE id=p_recibo;
  RETURN QUERY SELECT identity_row.usuario_id,identity_row.perfil,identity_row.empresa_id,identity_row.filial_id;
END $$;

CREATE FUNCTION public.korus_login_telemetria(p_values JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v JSONB; agora TIMESTAMPTZ(3):=date_trunc('hour',clock_timestamp());
BEGIN
  IF jsonb_typeof(p_values) IS DISTINCT FROM 'array' OR jsonb_array_length(p_values)>8 THEN
    RAISE EXCEPTION 'Métricas inválidas' USING ERRCODE='K0400'; END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(p_values) ORDER BY value->>'event' LOOP
    INSERT INTO public.login_telemetria(hora,evento,quantidade,total_ms,max_ms)
      VALUES(agora,v->>'event',(v->>'count')::bigint,(v->>'totalMs')::float8,(v->>'maxMs')::float8)
      ON CONFLICT(hora,evento) DO UPDATE SET quantidade=public.login_telemetria.quantidade+EXCLUDED.quantidade,
        total_ms=public.login_telemetria.total_ms+EXCLUDED.total_ms,max_ms=greatest(public.login_telemetria.max_ms,EXCLUDED.max_ms);
  END LOOP;
END $$;

CREATE FUNCTION public.korus_login_expurgar(p_lote INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE c RECORD; agora TIMESTAMPTZ(3):=clock_timestamp(); contadores INTEGER:=0; recibos INTEGER; metricas INTEGER; n INTEGER; bytes BIGINT; estimativa BIGINT;
BEGIN
  IF p_lote IS NULL OR p_lote NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Lote inválido' USING ERRCODE='K0400'; END IF;
  -- Never row-lock first: admissions hold advisory then row locks. A concurrent
  -- admission/reset makes try-lock fail, leaving the row for the next cycle.
  FOR c IN SELECT dimensao,chave FROM public.login_limites WHERE expira_em <= agora-INTERVAL '24 hours'
    ORDER BY expira_em,dimensao,chave LIMIT p_lote LOOP
    IF pg_try_advisory_xact_lock(public.korus_login_lock_id(c.dimensao,c.chave)) THEN
      DELETE FROM public.login_limites WHERE dimensao=c.dimensao AND chave=c.chave AND expira_em<=agora-INTERVAL '24 hours';
      GET DIAGNOSTICS n=ROW_COUNT; contadores:=contadores+n;
    END IF;
  END LOOP;
  WITH lote AS (SELECT id FROM public.login_admissoes WHERE expira_em<=agora-INTERVAL '24 hours'
    ORDER BY expira_em,id LIMIT p_lote FOR UPDATE SKIP LOCKED)
  DELETE FROM public.login_admissoes r USING lote WHERE r.id=lote.id;
  GET DIAGNOSTICS recibos=ROW_COUNT;
  WITH lote AS (SELECT hora,evento FROM public.login_telemetria WHERE hora<=agora-INTERVAL '30 days'
    ORDER BY hora,evento LIMIT p_lote FOR UPDATE SKIP LOCKED)
  DELETE FROM public.login_telemetria m USING lote WHERE m.hora=lote.hora AND m.evento=lote.evento;
  GET DIAGNOSTICS metricas=ROW_COUNT;
  bytes:=pg_total_relation_size('public.login_limites')+pg_total_relation_size('public.login_admissoes')+pg_total_relation_size('public.login_telemetria');
  SELECT greatest(0,reltuples)::bigint INTO estimativa FROM pg_class WHERE oid='public.login_limites'::regclass;
  INSERT INTO public.login_telemetria(hora,evento,quantidade,total_ms,max_ms,armazenamento_bytes,linhas_estimadas)
    VALUES(date_trunc('hour',agora),'storage',1,0,0,bytes,estimativa)
    ON CONFLICT(hora,evento) DO UPDATE SET quantidade=public.login_telemetria.quantidade+1,armazenamento_bytes=EXCLUDED.armazenamento_bytes,linhas_estimadas=EXCLUDED.linhas_estimadas;
  RETURN jsonb_build_object('counters',contadores,'receipts',recibos,'telemetry',metricas,'bytes',bytes,'estimatedRows',estimativa);
END $$;

REVOKE ALL ON FUNCTION public.korus_login_admitir(TEXT[],INTEGER[],INTEGER[]),
  public.korus_auth_login_limitado(UUID,UUID,TEXT,UUID),public.korus_login_telemetria(JSONB),public.korus_login_expurgar(INTEGER) FROM PUBLIC,korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_login_admitir(TEXT[],INTEGER[],INTEGER[]),
  public.korus_auth_login_limitado(UUID,UUID,TEXT,UUID),public.korus_login_telemetria(JSONB),public.korus_login_expurgar(INTEGER) TO korus_runtime;
COMMIT;
