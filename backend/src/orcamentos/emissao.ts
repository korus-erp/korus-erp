import { calcular, campos, comando, conflito } from './rascunho.js';
import type { Detalhe } from './orcamentos.repository.js';
import type { Captura } from './precos.js';
import { PublicValidationError } from '../common/errors/application-error.js';

const brasilia = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
});

export function janelaValidade(agora: Date) {
  const minima = brasilia.format(agora);
  const somar = (dias: number) => {
    const data = new Date(minima);
    data.setUTCDate(data.getUTCDate() + dias);
    return data.toISOString().slice(0, 10);
  };
  return { minima, sugerida: somar(7), maxima: somar(90) };
}

export function validarValidade(data: string, agora: Date) {
  const { minima, maxima } = janelaValidade(agora);
  // Primeiro milissegundo do dia seguinte em Brasília menos um.
  const dia = Date.parse(data);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(data) ||
    !Number.isFinite(dia) ||
    data < minima ||
    data > maxima ||
    new Date(dia).toISOString().slice(0, 10) !== data
  )
    throw new PublicValidationError(
      'Informe uma validade entre hoje e 90 dias, no horário de Brasília.',
    );
  let inicio = dia;
  let fim = dia + 2 * 86400000;
  while (inicio + 1 < fim) {
    const meio = Math.floor((inicio + fim) / 2);
    if (brasilia.format(meio) > data) fim = meio;
    else inicio = meio;
  }
  return new Date(inicio);
}

export function situacao(validadeAte: Date, agora: Date) {
  return agora > validadeAte ? 'EXPIRADO' : 'EMITIDO';
}

export function comandoEmissao(input: unknown) {
  const { validade, itens, ...resto } = campos(input, [
    'validade',
    'chaveIdempotencia',
    'versaoEsperada',
    'itens',
    'justificativaPreco',
  ]);
  if (typeof validade !== 'string' || !Array.isArray(itens))
    throw new PublicValidationError('Confira os produtos e a validade.');
  const dados = comando(
    {
      ...resto,
      itens: itens.map((item: unknown) => ({
        ...campos(item, ['produtoId', 'referencia', 'escolhaPreco']),
        quantidade: 1,
      })),
    },
    true,
  );
  if (dados.itens.length !== itens.length)
    throw new PublicValidationError('Confira os produtos da proposta.');
  return { ...dados, validade };
}

export type ProdutoComercial = Captura & { atributos: string[] };
export type Emissor = {
  empresa: string;
  filial: string;
  cnpj: string;
  endereco: string;
  contato: string;
  responsavel: string;
};

export function formalizar(
  detalhe: Detalhe,
  dados: ReturnType<typeof comandoEmissao>,
  catalogo: ProdutoComercial[],
  agora: Date,
  administrador: boolean,
) {
  const validadeAte = validarValidade(dados.validade, agora);
  if (dados.itens.length !== detalhe.itens.length) conflito();
  const linhas = detalhe.itens.map((item) => {
    const escolha = dados.itens.find((i) => i.produtoId === item.produtoId);
    if (!escolha) conflito();
    return { ...escolha, quantidade: item.quantidade };
  });
  const calculo = calcular(
    {
      ...dados,
      itens: linhas,
      frete: detalhe.frete,
      observacoes: detalhe.observacoes,
    },
    catalogo,
    detalhe.itens,
    { etapa: 'EMISSAO', agora, administrador, validadeAte },
  );
  const data = dados.validade.split('-').reverse().join('/');
  return {
    ...calculo,
    emitidoEm: agora,
    validadeAte,
    condicoes:
      'Orçamento válido até ' +
      data +
      '. A disponibilidade dos produtos será confirmada no momento da compra. O frete apresentado é estimado e está sujeito à confirmação. Este orçamento não representa reserva de estoque, confirmação de pagamento ou documento fiscal.',
    itens: calculo.itens.map((item, i) => ({
      ...item,
      atributos: catalogo.find((p) => p.produtoId === item.produtoId)!
        .atributos,
      autorizadoAte: item.autorizadoAte ?? validadeAte,
      origem: linhas[i].escolhaPreco ?? 'VIGENTE',
    })),
  };
}
export type Emissao = Omit<ReturnType<typeof formalizar>, 'excecoes'> &
  Emissor & {
    vendedor: string;
    clienteNome: string | null;
    documentoMascarado: string | null;
  };
export type Documento = Omit<
  Emissao,
  'itens' | 'clienteNome' | 'documentoMascarado'
> & {
  id: string;
  numero: string;
  versao: number;
  versaoComercial: number;
  versaoAtual: number;
  revisaoAtiva: boolean;
  estado: string;
  tentativas?: Array<{
    criadaEm: Date;
    estado: string;
    vendaId?: string;
    podeRetomar?: boolean;
    situacaoVenda?: string;
  }>;
  podeCancelar: boolean;
  substituida?: boolean;
  clienteVinculado: boolean;
  cliente: { nome: string | null; documento: string } | null;
  itens: Array<{
    nome: string;
    atributos: string[];
    quantidade: number;
    precoUnitario: string;
    total: string;
  }>;
};
