import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  hashDoComando,
  normalizarProposta,
  type ComandoProposta,
} from './proposta.js';

const CHAVE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FILIAL = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

type TaxaExtra = {
  valor?: unknown;
  autorizadaPreviamente?: unknown;
};

type PropostaExtra = {
  chaveIdempotencia?: unknown;
  tipo?: unknown;
  diagnostico?: unknown;
  taxaDiagnostico?: TaxaExtra | null;
  itens?: unknown;
  terceirizacoes?: unknown;
  valorTotal?: unknown;
  condicoes?: unknown;
  condicoesGarantia?: unknown;
};

function orcamento(extra: PropostaExtra = {}): Record<string, unknown> {
  return {
    chaveIdempotencia: CHAVE,
    tipo: 'ORCAMENTO',
    diagnostico: '  Tela trincada; substituição recomendada.  ',
    itens: [
      {
        descricao: '  Tela original  ',
        quantidade: 1,
        valorUnitario: ' 299.90 ',
      },
      { descricao: 'Mão de obra', quantidade: 2, valorUnitario: '49.90' },
    ],
    condicoes: ' Peça com garantia do fornecedor ',
    ...extra,
  };
}

function precoAcordado(extra: PropostaExtra = {}): Record<string, unknown> {
  return {
    chaveIdempotencia: CHAVE,
    tipo: 'PRECO_ACORDADO',
    diagnostico: 'Troca de tela com preço previamente acordado.',
    valorTotal: '399.70',
    condicoesGarantia: '90 dias a partir da retirada.',
    ...extra,
  };
}

function normalizada(extra: PropostaExtra = {}): ComandoProposta {
  return normalizarProposta(orcamento(extra));
}

describe('normalizarProposta', () => {
  it('calcula o total exato do orçamento discriminado em centavos', () => {
    const comando = normalizada();
    expect(comando.valorTotal).toBe('399.70');
    expect(comando.itens).toEqual([
      { descricao: 'Tela original', quantidade: 1, valorUnitario: '299.90' },
      { descricao: 'Mão de obra', quantidade: 2, valorUnitario: '49.90' },
    ]);
    expect(comando.diagnostico).toBe(
      'Tela trincada; substituição recomendada.',
    );
    expect(comando.condicoes).toBe('Peça com garantia do fornecedor');
    expect(comando.taxaDiagnostico).toBeNull();
    expect(comando.condicoesGarantia).toBeNull();
  });

  it('aceita preço acordado sem itens e com valor total informado', () => {
    const comando = normalizarProposta(precoAcordado());
    expect(comando.tipo).toBe('PRECO_ACORDADO');
    expect(comando.itens).toEqual([]);
    expect(comando.valorTotal).toBe('399.70');
    expect(comando.condicoesGarantia).toBe('90 dias a partir da retirada.');
  });

  it('rejeita taxa de diagnóstico sem evidência anterior à avaliação', () => {
    for (const autorizadaPreviamente of [true, false]) {
      expect(() =>
        normalizarProposta(
          precoAcordado({
            taxaDiagnostico: { valor: '49.90', autorizadaPreviamente },
          }),
        ),
      ).toThrowError(expect.objectContaining({ category: 'CONFLICT' }));
    }
  });

  it('canonicaliza a chave de idempotência em minúsculas', () => {
    expect(
      normalizada({ chaveIdempotencia: CHAVE.toUpperCase() }).chaveIdempotencia,
    ).toBe(CHAVE);
  });

  it('rejeita valor total informado no orçamento discriminado', () => {
    expect(() => normalizada({ valorTotal: '399.70' })).toThrow(
      ApplicationError,
    );
  });

  it('rejeita itens no preço acordado', () => {
    expect(() =>
      normalizarProposta(
        precoAcordado({
          itens: [{ descricao: 'Tela', quantidade: 1, valorUnitario: '50.00' }],
        }),
      ),
    ).toThrow(ApplicationError);
  });

  it('rejeita preço acordado sem valor total', () => {
    expect(() =>
      normalizarProposta({ ...precoAcordado(), valorTotal: undefined }),
    ).toThrow(ApplicationError);
  });

  it('rejeita orçamento sem itens', () => {
    expect(() => normalizada({ itens: [] })).toThrow(ApplicationError);
  });

  it('rejeita taxa de diagnóstico sem autorização prévia', () => {
    expect(() => normalizada({ taxaDiagnostico: { valor: '49.90' } })).toThrow(
      ApplicationError,
    );
  });

  it('rejeita valores monetários inválidos', () => {
    expect(() =>
      normalizada({
        itens: [{ descricao: 'Tela', quantidade: 1, valorUnitario: '10.999' }],
      }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizada({
        itens: [{ descricao: 'Tela', quantidade: 0, valorUnitario: '10.00' }],
      }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizada({
        itens: [{ descricao: 'Tela', quantidade: 1, valorUnitario: 'abc' }],
      }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarProposta(precoAcordado({ valorTotal: '1.000' })),
    ).toThrow(ApplicationError);
  });

  it('rejeita campos obrigatórios ausentes ou desconhecidos', () => {
    expect(() =>
      normalizarProposta({ ...orcamento(), diagnostico: ' ' }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarProposta({ ...orcamento(), observacao: 'x' }),
    ).toThrow(ApplicationError);
  });
});

describe('hashDoComando', () => {
  it('varia com o conteúdo normalizado da proposta', () => {
    const base = normalizada();
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(FILIAL, normalizada({ diagnostico: 'Outro diagnóstico' })),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(
        FILIAL,
        normalizada({
          itens: [
            {
              descricao: 'Tela original',
              quantidade: 1,
              valorUnitario: '300.00',
            },
            { descricao: 'Mão de obra', quantidade: 2, valorUnitario: '49.90' },
          ],
        }),
      ),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(FILIAL, normalizada({ condicoes: 'Outras condições' })),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        normalizada({ chaveIdempotencia: CHAVE }),
      ),
    );
  });
});

describe('terceirizações versionadas', () => {
  const prevista = { id: CHAVE, escopo: 'Reparo da placa', prestadorAcordado: 'Oficina Alfa' };

  it.each([null, {}, [null], [{ ...prevista, id: 'invalido' }],
    [{ ...prevista, escopo: '   ' }], [{ ...prevista, prestadorAcordado: '' }],
    [prevista, prevista], [{ ...prevista, extra: true }],
  ])('rejeita contrato ambíguo ou malformado %#', (terceirizacoes) => {
    expect(() => normalizada({ terceirizacoes })).toThrow(ApplicationError);
  });

  it('exige outro hash para inclusão, alteração de escopo ou prestador', () => {
    const base = normalizada({ terceirizacoes: [prevista] });
    for (const terceirizacoes of [[], [{ ...prevista, escopo: 'Outro reparo' }],
      [{ ...prevista, prestadorAcordado: 'Oficina Beta' }]]) {
      expect(hashDoComando(FILIAL, base)).not.toBe(hashDoComando(FILIAL, normalizada({ terceirizacoes })));
    }
  });

  it('mantém o hash histórico quando não há terceirização prevista', () => {
    const comando = normalizada();
    const antigo = createHash('sha256').update(JSON.stringify({
      filialId: FILIAL, chaveIdempotencia: comando.chaveIdempotencia,
      tipo: comando.tipo, diagnostico: comando.diagnostico,
      taxaDiagnostico: comando.taxaDiagnostico, itens: comando.itens,
      valorTotal: comando.valorTotal, condicoes: comando.condicoes,
      condicoesGarantia: comando.condicoesGarantia,
    })).digest('hex');
    expect(hashDoComando(FILIAL, comando)).toBe(antigo);
    expect(hashDoComando(FILIAL, normalizada({ terceirizacoes: [] }))).toBe(antigo);
  });
});
