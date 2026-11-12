import { ApplicationError } from '../common/errors/application-error.js';
import {
  foraDoHashIgual,
  hashDoComando,
  normalizarRecepcao,
  type ComandoRecepcao,
} from './recepcao.js';

const CHAVE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FILIAL = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const IMEI = '490154203237518';

type ClienteExtra = {
  cpf?: unknown;
  nome?: unknown;
  telefone?: unknown;
};

type AparelhoExtra = {
  marca?: unknown;
  modelo?: unknown;
  cor?: unknown;
  identificadores?: unknown;
};

type ChecklistExtra = unknown[];

type RecepcaoExtra = {
  cliente?: ClienteExtra;
  aparelho?: AparelhoExtra;
  checklist?: ChecklistExtra;
  chaveIdempotencia?: unknown;
  defeitoRelatado?: unknown;
};

function recepcao(extra: RecepcaoExtra = {}): Record<string, unknown> {
  const cliente = {
    cpf: '529.982.247-25',
    nome: '  João da Silva  ',
    telefone: '(11) 98888-7777',
    ...extra.cliente,
  };
  const aparelho = {
    marca: '  Samsung  ',
    modelo: 'Galaxy A15',
    identificadores: [{ tipo: 'IMEI', valor: IMEI }],
    ...extra.aparelho,
  };
  const checklist = extra.checklist ?? [
    { item: 'Tela', condicao: 'Trincada', observacao: ' Canto direito ' },
  ];
  return {
    chaveIdempotencia: CHAVE,
    cliente,
    aparelho,
    defeitoRelatado: '  Tela trincada  ',
    checklist,
    ...(extra.chaveIdempotencia !== undefined
      ? { chaveIdempotencia: extra.chaveIdempotencia }
      : {}),
    ...(extra.defeitoRelatado !== undefined
      ? { defeitoRelatado: extra.defeitoRelatado }
      : {}),
  };
}

function normalizada(extra: RecepcaoExtra = {}): ComandoRecepcao {
  return normalizarRecepcao(recepcao(extra));
}

describe('normalizarRecepcao', () => {
  it('normaliza CPF, telefone, textos e identificadores', () => {
    const comando = normalizada();
    expect(comando.cliente.cpf).toBe('52998224725');
    expect(comando.cliente.nome).toBe('João da Silva');
    expect(comando.cliente.telefone).toBe('11988887777');
    expect(comando.aparelho.marca).toBe('Samsung');
    expect(comando.aparelho.modelo).toBe('Galaxy A15');
    expect(comando.aparelho.cor).toBeNull();
    expect(comando.aparelho.identificadores).toEqual([
      { tipo: 'IMEI', valor: IMEI },
    ]);
    expect(comando.defeitoRelatado).toBe('Tela trincada');
    expect(comando.checklist[0].observacao).toBe('Canto direito');
  });

  it('canonicaliza a chave de idempotência em minúsculas', () => {
    expect(
      normalizada({ chaveIdempotencia: CHAVE.toUpperCase() }).chaveIdempotencia,
    ).toBe(CHAVE);
  });

  it('aceita aparelho sem identificador quando há marca ou modelo', () => {
    expect(
      normalizada({ aparelho: { identificadores: [] } }).aparelho
        .identificadores,
    ).toEqual([]);
    expect(
      normalizada({
        aparelho: {
          marca: undefined,
          modelo: 'Galaxy A15',
          identificadores: [],
        },
      }).aparelho.modelo,
    ).toBe('Galaxy A15');
  });

  it('aceita número de série como identificador', () => {
    const comando = normalizada({
      aparelho: {
        marca: undefined,
        modelo: undefined,
        identificadores: [{ tipo: 'SERIAL', valor: ' F2LN4QK ' }],
      },
    });
    expect(comando.aparelho.identificadores).toEqual([
      { tipo: 'SERIAL', valor: 'F2LN4QK' },
    ]);
  });

  it('rejeita IMEI inválido', () => {
    expect(() =>
      normalizada({
        aparelho: {
          identificadores: [{ tipo: 'IMEI', valor: '123456789012345' }],
        },
      }),
    ).toThrow(ApplicationError);
  });

  it('rejeita CPF inválido', () => {
    expect(() => normalizada({ cliente: { cpf: '529.982.247-26' } })).toThrow(
      ApplicationError,
    );
  });

  it('rejeita CPF ausente ou de tipo incorreto como validação', () => {
    for (const cpf of [undefined, null, 52998224725, {}]) {
      expect(() => normalizada({ cliente: { cpf } })).toThrowError(
        expect.objectContaining({ category: 'VALIDATION' }),
      );
    }
  });

  it('rejeita telefone inválido', () => {
    expect(() => normalizada({ cliente: { telefone: '123' } })).toThrow(
      ApplicationError,
    );
  });

  it('rejeita campos obrigatórios ausentes', () => {
    expect(() =>
      normalizarRecepcao({
        ...recepcao(),
        cliente: { cpf: '529.982.247-25' },
      }),
    ).toThrow(ApplicationError);
    expect(() => normalizada({ defeitoRelatado: '  ' })).toThrow(
      ApplicationError,
    );
    expect(() => normalizada({ checklist: [] })).toThrow(ApplicationError);
  });

  it('rejeita aparelho sem marca, modelo ou identificador', () => {
    expect(() =>
      normalizada({
        aparelho: {
          marca: '',
          modelo: '',
          identificadores: [],
        },
      }),
    ).toThrow(ApplicationError);
  });

  it('rejeita campos desconhecidos', () => {
    expect(() =>
      normalizarRecepcao({ ...recepcao(), observacaoGeral: 'x' }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarRecepcao({
        ...recepcao(),
        cliente: {
          cpf: '529.982.247-25',
          nome: 'Ana',
          telefone: '11999999999',
          extra: 1,
        },
      }),
    ).toThrow(ApplicationError);
  });

  it('rejeita checklist com campos inválidos', () => {
    expect(() => normalizada({ checklist: [{ item: 'Tela' }] })).toThrow(
      ApplicationError,
    );
    expect(() =>
      normalizada({ checklist: [{ item: 'Tela', condicao: 'OK', extra: 1 }] }),
    ).toThrow(ApplicationError);
  });
});

describe('hashDoComando', () => {
  it('não inclui CPF, nome, telefone, identificadores nem observações', () => {
    const base = normalizada();
    const comCpfDiferente = normalizada({ cliente: { cpf: '111.444.777-35' } });
    const comNomeDiferente = normalizada({ cliente: { nome: 'Maria Souza' } });
    const comTelefoneDiferente = normalizada({
      cliente: { telefone: '(21) 99999-0000' },
    });
    const comImeiDiferente = normalizada({
      aparelho: {
        identificadores: [{ tipo: 'SERIAL', valor: 'ABC123' }],
      },
    });
    const comObservacaoDiferente = normalizada({
      checklist: [
        { item: 'Tela', condicao: 'Trincada', observacao: 'Outra observação' },
      ],
    });
    expect(hashDoComando(FILIAL, comCpfDiferente)).toBe(
      hashDoComando(FILIAL, base),
    );
    expect(hashDoComando(FILIAL, comNomeDiferente)).toBe(
      hashDoComando(FILIAL, base),
    );
    expect(hashDoComando(FILIAL, comTelefoneDiferente)).toBe(
      hashDoComando(FILIAL, base),
    );
    expect(hashDoComando(FILIAL, comImeiDiferente)).toBe(
      hashDoComando(FILIAL, base),
    );
    expect(hashDoComando(FILIAL, comObservacaoDiferente)).toBe(
      hashDoComando(FILIAL, base),
    );
  });

  it('muda quando defeito, aparelho ou item do checklist mudam', () => {
    const base = normalizada();
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(FILIAL, normalizada({ defeitoRelatado: 'Não liga' })),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(FILIAL, normalizada({ aparelho: { modelo: 'A25' } })),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(
        FILIAL,
        normalizada({
          checklist: [{ item: 'Tela', condicao: 'Sem danos' }],
        }),
      ),
    );
  });
});

describe('foraDoHashIgual', () => {
  it('detecta diferença de CPF, telefone, identificador e observação', () => {
    const base = normalizada();
    expect(foraDoHashIgual(base, base)).toBe(true);
    expect(
      foraDoHashIgual(
        base,
        normalizada({ cliente: { cpf: '111.444.777-35' } }),
      ),
    ).toBe(false);
    expect(
      foraDoHashIgual(
        base,
        normalizada({ cliente: { telefone: '(21) 99999-0000' } }),
      ),
    ).toBe(false);
    expect(
      foraDoHashIgual(
        base,
        normalizada({
          aparelho: {
            identificadores: [{ tipo: 'SERIAL', valor: 'ABC123' }],
          },
        }),
      ),
    ).toBe(false);
    expect(
      foraDoHashIgual(
        base,
        normalizada({
          checklist: [
            { item: 'Tela', condicao: 'Trincada', observacao: 'Outra' },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('ignora a ordem de identificadores e itens do checklist', () => {
    const base = normalizada({
      aparelho: {
        identificadores: [
          { tipo: 'IMEI', valor: IMEI },
          { tipo: 'SERIAL', valor: 'ABC123' },
        ],
      },
      checklist: [
        { item: 'Tela', condicao: 'Trincada' },
        { item: 'Bateria', condicao: 'OK' },
      ],
    });
    const invertido = normalizada({
      aparelho: {
        identificadores: [
          { tipo: 'SERIAL', valor: 'ABC123' },
          { tipo: 'IMEI', valor: IMEI },
        ],
      },
      checklist: [
        { item: 'Bateria', condicao: 'OK' },
        { item: 'Tela', condicao: 'Trincada' },
      ],
    });
    expect(foraDoHashIgual(base, invertido)).toBe(true);
  });
});
