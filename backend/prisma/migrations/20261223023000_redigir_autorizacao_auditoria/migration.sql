BEGIN;

CREATE OR REPLACE FUNCTION public.korus_auditoria_texto(p_texto TEXT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
DECLARE t TEXT := p_texto;
BEGIN
  t := regexp_replace(t, $re$\mauthorization[[:space:]]*[:=][[:space:]]*(?:"[^"\r\n]*"|'[^'\r\n]*'|(?:bearer|basic|negotiate|ntlm)[[:blank:]]+[^[:space:],;]+)$re$, '[SEGREDO OMITIDO]', 'gi');
  t := regexp_replace(t, '\m(senha|password|token|cookie|authorization|segredo|secret|api[_ -]?key|cvv|cvc)[[:space:]]*[:=][[:space:]]*[^[:space:],;]+', '[SEGREDO OMITIDO]', 'gi');
  t := regexp_replace(t, '[A-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}', '[EMAIL OMITIDO]', 'gi');
  t := regexp_replace(t, '\m[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\M', '[CPF OMITIDO]', 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_-])(\+?55[ .-]?)?\(?[0-9]{2}\)?[ .-]?[0-9]{4,5}[ .-][0-9]{4}(?![[:alnum:]_-])', '[TELEFONE OMITIDO]', 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_-])[0-9]{10,11}(?![[:alnum:]_-])', '[DADO PESSOAL OMITIDO]', 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_-])[0-9]{15,19}(?![[:alnum:]_-])', '[IDENTIFICADOR OMITIDO]', 'g');
  RETURN t;
END $$;

COMMIT;
