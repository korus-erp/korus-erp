import {
  CAMPOS_CSV,
  CsvInvalido,
  celulaCsv,
  lerCsv,
  textoCsv,
} from './produtos-csv.js';

describe('CSV de produtos', () => {
  it('lê BOM, CRLF, preços com vírgula e campos multilinha com aspas escapadas', () => {
    const r = lerCsv(
      '\uFEFFnome;precoVenda\r\n"Capa; ""Azul""\nNova";12,50\r\n',
    );
    expect(r.cabecalhos).toEqual(['nome', 'precoVenda']);
    expect(r.registros).toEqual([
      { linha: 2, valores: ['Capa; "Azul"\nNova', '12,50'] },
    ]);
  });
  it('aceita vírgula como delimitador e ignora separador em campo entre aspas', () => {
    expect(
      lerCsv('nome,precoVenda\n"Capa; Azul",10.00').registros[0].valores,
    ).toEqual(['Capa; Azul', '10.00']);
  });
  it.each([
    'nome;nome\na;b',
    'nome;precoVenda\n"ab;1',
    'nome;precoVenda\na;1;2',
    'nome\n"a"b',
    'nome\n',
    'nome\na\u0000',
  ])('rejeita arquivo inválido com motivo e linha', (csv) => {
    expect(() => lerCsv(csv)).toThrow(CsvInvalido);
  });
  it('limita bytes e linhas', () => {
    expect(() => lerCsv('nome\n' + 'a'.repeat(1_000_001))).toThrow(CsvInvalido);
    expect(() => lerCsv('nome\n' + 'a\n'.repeat(501))).toThrow(CsvInvalido);
    expect(lerCsv('nome\n' + 'a\n'.repeat(500)).registros).toHaveLength(500);
  });
  it('conta quebras CR isoladas inclusive dentro de campos com aspas', () => {
    expect(
      lerCsv('nome;precoVenda\r"capa\razul";1\rinvalido;abc').registros.map(
        (r) => r.linha,
      ),
    ).toEqual([2, 4]);
  });
  it.each([
    '=HYPERLINK("url")',
    ' \t+1',
    '-1',
    '@SUM(A1)',
    "'=literal",
    "'texto",
    '000123',
  ])(
    'exporta texto sem executar fórmulas e permite ida e volta: %s',
    (value) => {
      const encoded = celulaCsv(value);
      expect(encoded.startsWith('"')).toBe(true);
      if (/^[\s]*[=+@-]/.test(value)) expect(encoded[1]).toBe("'");
      const decoded = lerCsv('nome\n' + encoded).registros[0].valores[0];
      expect(textoCsv(decoded)).toBe(value);
    },
  );
  it('não exporta identificadores individuais ou campos de estoque', () => {
    expect(CAMPOS_CSV).not.toContain('imei');
    expect(CAMPOS_CSV).not.toContain('quantidade');
  });
});
