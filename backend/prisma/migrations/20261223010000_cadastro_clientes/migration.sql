BEGIN;

ALTER TABLE public.clientes
  ADD COLUMN versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
  ADD COLUMN endereco_cep varchar(8),
  ADD COLUMN endereco_logradouro varchar(120),
  ADD COLUMN endereco_numero varchar(20),
  ADD COLUMN endereco_complemento varchar(120),
  ADD COLUMN endereco_bairro varchar(80),
  ADD COLUMN endereco_cidade varchar(80),
  ADD COLUMN endereco_uf varchar(2),
  ADD CONSTRAINT clientes_endereco_completo_chk CHECK (
    num_nonnulls(endereco_cep, endereco_logradouro, endereco_numero, endereco_complemento,
                 endereco_bairro, endereco_cidade, endereco_uf) = 0
    OR (
      num_nonnulls(endereco_cep, endereco_logradouro, endereco_bairro, endereco_cidade, endereco_uf) = 5
      AND endereco_cep ~ '^[0-9]{8}$'
      AND btrim(endereco_logradouro) <> '' AND btrim(endereco_bairro) <> '' AND btrim(endereco_cidade) <> ''
      AND endereco_uf IN ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
                          'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')
      AND (endereco_numero IS NULL OR btrim(endereco_numero) <> '')
      AND (endereco_complemento IS NULL OR btrim(endereco_complemento) <> '')
    )
  );

REVOKE INSERT ON public.clientes FROM korus_runtime;
GRANT INSERT (id, empresa_id, cpf, cnpj, nome, telefone, endereco_cep, endereco_logradouro,
  endereco_numero, endereco_complemento, endereco_bairro, endereco_cidade, endereco_uf)
  ON public.clientes TO korus_runtime;

CREATE INDEX clientes_empresa_nome_id_idx ON public.clientes (empresa_id, nome, id);

DROP POLICY escopo ON public.clientes;
CREATE POLICY escopo ON public.clientes AS RESTRICTIVE TO korus_runtime USING (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND (SELECT public.korus_authorization_contexto_atual_valido())
  AND (
    ((SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
      AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL'))
    OR ((SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
      AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
      AND (SELECT nullif(current_setting('app.current_filial_id', true), '') IS NULL))
  )
);
ALTER POLICY cadastro ON public.clientes WITH CHECK (
  (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
);
ALTER POLICY complementar ON public.clientes
  USING ((SELECT current_setting('app.current_access', true)) = 'READ_WRITE')
  WITH CHECK ((SELECT current_setting('app.current_access', true)) = 'READ_WRITE');

CREATE OR REPLACE FUNCTION public.korus_clientes_apenas_complementar()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id
     OR NEW.cpf IS DISTINCT FROM OLD.cpf
     OR NEW.cnpj IS DISTINCT FROM OLD.cnpj THEN
    RAISE EXCEPTION 'A identidade do cadastro é imutável.' USING ERRCODE = '23514';
  END IF;
  IF current_user = 'korus_runtime' AND (
       (OLD.nome IS NOT NULL AND NEW.nome IS DISTINCT FROM OLD.nome)
       OR (OLD.telefone IS NOT NULL AND NEW.telefone IS DISTINCT FROM OLD.telefone)
     ) THEN
    RAISE EXCEPTION 'Dados existentes do cliente exigem edição cadastral.' USING ERRCODE = '23514';
  END IF;
  IF ROW(NEW.nome, NEW.telefone, NEW.endereco_cep, NEW.endereco_logradouro, NEW.endereco_numero,
         NEW.endereco_complemento, NEW.endereco_bairro, NEW.endereco_cidade, NEW.endereco_uf)
     IS DISTINCT FROM
     ROW(OLD.nome, OLD.telefone, OLD.endereco_cep, OLD.endereco_logradouro, OLD.endereco_numero,
         OLD.endereco_complemento, OLD.endereco_bairro, OLD.endereco_cidade, OLD.endereco_uf) THEN
    NEW.versao := OLD.versao + 1;
  ELSE
    NEW.versao := OLD.versao;
  END IF;
  RETURN NEW;
END $$;

-- A edição cadastral usa os dados já validados e a versão observada pela aplicação.
-- Os grants diretos do PDV continuam limitados à complementação dos contatos.
CREATE FUNCTION public.korus_editar_cliente(
  alvo uuid, versao_esperada integer, novo_nome text, novo_telefone text,
  cep text, logradouro text, numero text, complemento text, bairro text, cidade text, uf text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE empresa_contexto uuid := nullif(current_setting('app.current_empresa_id', true), '')::uuid;
BEGIN
  IF current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
     OR COALESCE(current_setting('app.current_perfil', true), '') NOT IN ('ADMINISTRADOR', 'OPERACIONAL')
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'Edição cadastral fora do contexto autorizado.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.clientes
  SET nome = novo_nome, telefone = novo_telefone, endereco_cep = cep, endereco_logradouro = logradouro,
      endereco_numero = numero, endereco_complemento = complemento, endereco_bairro = bairro,
      endereco_cidade = cidade, endereco_uf = uf
  WHERE id = alvo AND empresa_id = empresa_contexto AND versao = versao_esperada;
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.korus_editar_cliente(uuid, integer, text, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_editar_cliente(uuid, integer, text, text, text, text, text, text, text, text, text) TO korus_runtime;

ALTER TABLE public.vendas
  ADD COLUMN cliente_nome_conclusao text,
  ADD COLUMN cliente_documento_conclusao varchar(14),
  ADD CONSTRAINT vendas_identificacao_comprovante_chk CHECK (
    (cliente_nome_conclusao IS NULL AND cliente_documento_conclusao IS NULL)
    OR (
      cliente_documento_conclusao IS NOT NULL
      AND cliente_id IS NOT NULL AND concluida_em IS NOT NULL
      AND cliente_documento_conclusao ~ '^([0-9]{11}|[A-Z0-9]{12}[0-9]{2})$'
    )
  );

CREATE FUNCTION public.korus_fotografar_cliente_na_conclusao()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  SELECT c.nome, COALESCE(c.cpf::text, c.cnpj::text)
    INTO NEW.cliente_nome_conclusao, NEW.cliente_documento_conclusao
    FROM public.clientes c
    WHERE c.id = NEW.cliente_id AND c.empresa_id = NEW.empresa_id;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.korus_fotografar_cliente_na_conclusao() FROM PUBLIC;
CREATE TRIGGER fotografar_cliente_na_conclusao BEFORE UPDATE OF estado ON public.vendas
  FOR EACH ROW WHEN (NEW.estado = 'CONCLUIDA' AND OLD.estado <> 'CONCLUIDA' AND NEW.cliente_id IS NOT NULL)
  EXECUTE FUNCTION public.korus_fotografar_cliente_na_conclusao();

COMMIT;
