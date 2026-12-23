import { Prisma } from '../generated/prisma/client.js';
import type { EnderecoCliente } from './cliente-dados.js';

export async function inserirCliente(
  tx: Prisma.TransactionClient,
  empresaId: string,
  dados: {
    cpf?: string;
    cnpj?: string;
    nome: string | null;
    telefone: string | null;
    endereco?: EnderecoCliente | null;
  },
) {
  const { cpf, cnpj, nome, telefone, endereco } = dados;
  const [cliente] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO public.clientes (id, empresa_id, cpf, cnpj, nome, telefone,
      endereco_cep, endereco_logradouro, endereco_numero, endereco_complemento,
      endereco_bairro, endereco_cidade, endereco_uf)
    VALUES (gen_random_uuid(), ${empresaId}::uuid, ${cpf ?? null}, ${cnpj ?? null}, ${nome}, ${telefone},
      ${endereco?.cep ?? null}, ${endereco?.logradouro ?? null}, ${endereco?.numero ?? null},
      ${endereco?.complemento ?? null}, ${endereco?.bairro ?? null}, ${endereco?.cidade ?? null}, ${endereco?.uf ?? null})
    ON CONFLICT (empresa_id, ${cpf === undefined ? Prisma.sql`cnpj` : Prisma.sql`cpf`}) DO NOTHING
    RETURNING id`;
  return cliente;
}
