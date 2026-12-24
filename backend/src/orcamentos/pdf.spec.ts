import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { gerarPdf } from './pdf.js';
import type { Documento } from './emissao.js';

const documento: Documento = {
  id: 'interno',
  numero: 'ORC-000123',
  versao: 4,
  versaoComercial: 2,
  versaoAtual: 5,
  revisaoAtiva: false,
  podeCancelar: false,
  estado: 'CANCELADO',
  substituida: true,
  empresa: 'Estação Exemplo',
  filial: 'Centro',
  cnpj: '00000000000000',
  endereco: 'Praça Azul, 20',
  contato: '(11) 0000-0000',
  vendedor: 'João',
  responsavel: 'José',
  clienteVinculado: true,
  cliente: { nome: null, documento: '***.***.***-25' },
  emitidoEm: new Date('2026-12-24T15:00Z'),
  validadeAte: new Date('2027-01-01T02:59:59.999Z'),
  itens: Array.from({ length: 200 }, (_, i) => ({
    nome: 'Cadeira nº ' + (i + 1),
    atributos: ['Aço'],
    quantidade: 2,
    precoUnitario: '12.25',
    total: '24.50',
  })),
  subtotal: '4900.00',
  frete: '0.01',
  total: '4900.01',
  observacoes: 'A'.repeat(1995) + '\nFIM!',
  condicoes: 'Orçamento válido até 31/12/2026.',
};
function texto(pdf: PDFDocument) {
  return pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, obj]) => {
      if (
        !(obj instanceof PDFRawStream) ||
        obj.dict.has(pdf.context.obj('Subtype'))
      )
        return [];
      const comandos = Buffer.from(decodePDFRawStream(obj).decode()).toString();
      return [...comandos.matchAll(/<([\dA-F]+)> Tj/g)].map((m) =>
        Buffer.from(m[1], 'hex').toString('latin1'),
      );
    })
    .join('\n');
}
it('gera A4 paginado com fotografia mascarada, totais, situação e texto completo', async () => {
  const pdf = await PDFDocument.load(await gerarPdf(documento));
  expect(pdf.getPageCount()).toBeGreaterThan(4);
  for (const p of pdf.getPages())
    expect(p.getSize()).toEqual({ width: 595.28, height: 841.89 });
  const t = texto(pdf);
  for (const parte of [
    'Cliente identificado',
    '***.***.***-25',
    'João',
    'José',
    '31/12/2026',
    'ORÇAMENTO CANCELADO',
    'VERSÃO SUBSTITUÍDA',
    'Cadeira nº 200',
    '4.900,01',
    'FIM!',
    'Página 1 de ' + pdf.getPageCount(),
  ])
    expect(t).toContain(parte);
  expect(t).not.toContain('interno');
  expect(t.match(/Descrição/g)!.length).toBeGreaterThan(3);
});

it('usa a publicação da sessão a cada reimpressão e restaura toda a marca se o logo falhar', async () => {
  const { temaPadrao } = await import('../white-label/tema.js');
  const { pdfPublicado } = await import('./pdf.js');
  const tema = { ...temaPadrao, nome: 'Oficina da Serra' };
  const obter = async (nome: string, logo?: Buffer) => {
    const pdf = await PDFDocument.load(
      await pdfPublicado(documento, async () => ({
        tema: { ...tema, nome },
        logo: logo ? { bytes: logo, mime: 'image/png' } : undefined,
      })),
    );
    const t = texto(pdf);
    expect(t).toContain('4.900,01');
    return t;
  };
  expect(await obter('Oficina da Serra')).toContain('Oficina da Serra');
  expect(await obter('Nova marca')).not.toContain('Oficina da Serra');
  expect(await obter('Nova marca', Buffer.from('invalido'))).toEqual(
    texto(await PDFDocument.load(await gerarPdf(documento))),
  );
  expect(
    texto(
      await PDFDocument.load(
        await pdfPublicado(documento, () => Promise.reject(new Error())),
      ),
    ),
  ).toEqual(texto(await PDFDocument.load(await gerarPdf(documento))));
});

it.each([
  ['EXPIRADO', 'ORÇAMENTO EXPIRADO'],
  ['EM_CONVERSAO', 'ORÇAMENTO EM CONVERSÃO'],
  ['CONVERTIDO', 'ORÇAMENTO CONVERTIDO'],
])('sinaliza %s sem presumir vínculo', async (estado, aviso) => {
  const pdf = await PDFDocument.load(
    await gerarPdf({
      ...documento,
      estado,
      substituida: false,
      cliente: null,
      clienteVinculado: false,
      itens: documento.itens.slice(0, 1),
      observacoes: 'olá\n🚚',
    }),
  );
  const t = texto(pdf);
  expect(t).toContain(aviso);
  expect(t).toContain('Cliente não identificado');
  expect(t).toContain('olá');
  expect(t).not.toContain('[U+1F69A]');
});

it('mantém o texto Unicode de marca longa e observações sem executar marcação', async () => {
  const { temaPadrao } = await import('../white-label/tema.js');
  const nome = '東'.repeat(30);
  const pdf = await PDFDocument.load(
    await gerarPdf(
      { ...documento, observacoes: '<b>日本語 🚚</b>' },
      { ...temaPadrao, nome },
    ),
  );
  const conteudo = pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, obj]) =>
      obj instanceof PDFRawStream && !obj.dict.has(pdf.context.obj('Subtype'))
        ? [Buffer.from(decodePDFRawStream(obj).decode()).toString()]
        : [],
    )
    .join('');
  expect(conteudo).toContain('/ActualText');
  expect(conteudo).toContain('6771'.repeat(30));
  expect(conteudo).toContain('65E5672C8A9E');
  expect(conteudo).not.toContain('/JavaScript');
});

it('mantém as divisórias de produtos fora das linhas e da área de condições', async () => {
  const pdf = await PDFDocument.load(await gerarPdf(documento));
  let total = 0;
  for (const [, stream] of pdf.context.enumerateIndirectObjects()) {
    if (
      !(stream instanceof PDFRawStream) ||
      stream.dict.has(pdf.context.obj('Subtype'))
    )
      continue;
    const comandos = Buffer.from(
      decodePDFRawStream(stream).decode(),
    ).toString();
    const textos = [...comandos.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map(
      (m) => Number(m[1]),
    );
    const divisorias = [
      ...comandos.matchAll(/1 0 0 1 36 ([\d.]+) cm\n(?:(?!\nQ)[^])*?0 0\.6 l/g),
    ].map((m) => Number(m[1]));
    total += divisorias.length;
    expect(textos.length).toBeGreaterThan(0);
    for (const y of divisorias) {
      expect(y).toBeGreaterThan(61);
      expect(textos.some((t) => t - 3 < y && t + 10 > y)).toBe(false);
    }
  }
  expect(total).toBe(200);
});
