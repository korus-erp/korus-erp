-- O PostgreSQL exige commit antes do primeiro uso de cada novo valor.
ALTER TYPE public.caixa_movimento_tipo ADD VALUE 'PAGAMENTO_VENDA';
ALTER TYPE public.caixa_comando_tipo ADD VALUE 'PAGAMENTO_VENDA';
