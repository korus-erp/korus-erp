BEGIN;

-- Incremental replacement: preserve the original migration and function grants.
-- Each call still visits at most p_lote candidates per table. Remaining work is
-- checked explicitly with the expiry indexes, independently of deletion counts.
CREATE OR REPLACE FUNCTION public.korus_login_expurgar(p_lote INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  c RECORD;
  agora TIMESTAMPTZ(3) := clock_timestamp();
  contadores INTEGER := 0;
  recibos INTEGER;
  metricas INTEGER;
  n INTEGER;
  bytes BIGINT;
  estimativa BIGINT;
  restam_contadores BOOLEAN;
  restam_recibos BOOLEAN;
  restam_metricas BOOLEAN;
  contencao BOOLEAN := false;
BEGIN
  IF p_lote IS NULL OR p_lote NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Lote inválido' USING ERRCODE='K0400';
  END IF;
  -- Same lock order as admission/reset; never wait for a busy advisory lock.
  FOR c IN SELECT dimensao,chave FROM public.login_limites
    WHERE expira_em <= agora-INTERVAL '24 hours'
    ORDER BY expira_em,dimensao,chave LIMIT p_lote LOOP
    IF pg_try_advisory_xact_lock(public.korus_login_lock_id(c.dimensao,c.chave)) THEN
      DELETE FROM public.login_limites
        WHERE dimensao=c.dimensao AND chave=c.chave
          AND expira_em<=agora-INTERVAL '24 hours';
      GET DIAGNOSTICS n=ROW_COUNT;
      contadores:=contadores+n;
    ELSE
      contencao:=true;
    END IF;
  END LOOP;
  WITH lote AS (
    SELECT id FROM public.login_admissoes
    WHERE expira_em<=agora-INTERVAL '24 hours'
    ORDER BY expira_em,id LIMIT p_lote FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.login_admissoes r USING lote WHERE r.id=lote.id;
  GET DIAGNOSTICS recibos=ROW_COUNT;
  WITH lote AS (
    SELECT hora,evento FROM public.login_telemetria
    WHERE hora<=agora-INTERVAL '30 days'
    ORDER BY hora,evento LIMIT p_lote FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.login_telemetria m USING lote WHERE m.hora=lote.hora AND m.evento=lote.evento;
  GET DIAGNOSTICS metricas=ROW_COUNT;

  SELECT EXISTS(SELECT 1 FROM public.login_limites WHERE expira_em<=agora-INTERVAL '24 hours'),
    EXISTS(SELECT 1 FROM public.login_admissoes WHERE expira_em<=agora-INTERVAL '24 hours'),
    EXISTS(SELECT 1 FROM public.login_telemetria WHERE hora<=agora-INTERVAL '30 days')
    INTO restam_contadores,restam_recibos,restam_metricas;
  contencao:=contencao OR (recibos<p_lote AND restam_recibos) OR (metricas<p_lote AND restam_metricas);

  bytes:=pg_total_relation_size('public.login_limites')+pg_total_relation_size('public.login_admissoes')+pg_total_relation_size('public.login_telemetria');
  SELECT greatest(0,reltuples)::bigint INTO estimativa FROM pg_class WHERE oid='public.login_limites'::regclass;
  INSERT INTO public.login_telemetria(hora,evento,quantidade,total_ms,max_ms,armazenamento_bytes,linhas_estimadas)
    VALUES(date_trunc('hour',agora),'storage',1,0,0,bytes,estimativa)
    ON CONFLICT(hora,evento) DO UPDATE SET quantidade=public.login_telemetria.quantidade+1,
      armazenamento_bytes=EXCLUDED.armazenamento_bytes,linhas_estimadas=EXCLUDED.linhas_estimadas;
  RETURN jsonb_build_object('counters',contadores,'receipts',recibos,'telemetry',metricas,
    'bytes',bytes,'estimatedRows',estimativa,
    'remaining',restam_contadores OR restam_recibos OR restam_metricas,'contended',contencao);
END $$;

REVOKE ALL ON FUNCTION public.korus_login_expurgar(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_login_expurgar(INTEGER) TO korus_runtime;
COMMIT;
