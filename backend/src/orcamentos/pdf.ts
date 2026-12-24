import sharp from 'sharp';
import { validarMidia, type MimeMarca } from '../white-label/midia.js';
import {
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  PDFHexString,
  endMarkedContent,
  type PDFImage,
  PageSizes,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import {
  temaPadrao,
  tokensDoTema,
  type TemaVisual,
} from '../white-label/tema.js';
import type { Documento } from './emissao.js';
import { logoKorus } from './logo-korus.js';

const titulo = 'Orçamento — documento não fiscal';
const data = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
});
function moeda(valor: string) {
  const [inteiro, decimal] = valor.split('.');
  return 'R$ ' + BigInt(inteiro).toLocaleString('pt-BR') + ',' + decimal;
}
function cor(hex: string) {
  const canal = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16) / 255;
  return rgb(canal(1), canal(3), canal(5));
}
const tinta = cor('#0F172A'),
  cinza = cor('#475569'),
  branco = cor('#FFFFFF');
function situacao(d: Documento) {
  const estados = new Map([
    ['EXPIRADO', 'ORÇAMENTO EXPIRADO'],
    ['CANCELADO', 'ORÇAMENTO CANCELADO'],
    ['EM_CONVERSAO', 'ORÇAMENTO EM CONVERSÃO'],
    ['CONVERTIDO', 'ORÇAMENTO CONVERTIDO'],
  ]);
  return [
    estados.get(d.estado),
    d.substituida || d.estado === 'SUBSTITUIDA' ? 'VERSÃO SUBSTITUÍDA' : null,
  ]
    .filter(Boolean)
    .join('   /   ');
}

// Letras fora de WinAnsi usam uma célula de largura conservadora.
// A marcação do Pango nunca recebe texto comercial sem escape.
function escapar(texto: string) {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function quebrar(
  texto: string,
  fonte: PDFFont,
  tamanho: number,
  largura: number,
) {
  const suportados = new Set(fonte.getCharacterSet());
  const medir = (letra: string) =>
    suportados.has(letra.codePointAt(0)!)
      ? fonte.widthOfTextAtSize(letra, tamanho)
      : tamanho * 1.1;
  const linhas: string[] = [];
  for (const paragrafo of texto
    .normalize('NFC')
    .replace(/(?![\t\n])\p{Cc}/gu, ' ')
    .replace(/\t/g, '    ')
    .split('\n')) {
    let linha = '';
    let ocupado = 0;
    for (const letra of paragrafo) {
      const medida = medir(letra);
      if (ocupado + medida > largura) {
        const corte = linha.lastIndexOf(' ') + 1 || linha.length;
        linhas.push(linha.slice(0, corte));
        linha = linha.slice(corte);
        ocupado = Array.from(linha).reduce((s, c) => s + medir(c), 0);
        if (ocupado + medida > largura) {
          linhas.push(linha);
          linha = '';
          ocupado = 0;
        }
      }
      linha += letra;
      ocupado += medida;
    }
    linhas.push(linha);
  }
  return linhas;
}

export async function gerarPdf(
  d: Documento,
  tema: TemaVisual = temaPadrao,
  imagem: Buffer = logoKorus,
) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(titulo);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(imagem);
  const tokens = tokensDoTema(tema);
  const marca = tema === temaPadrao ? [] : quebrar(tema.nome, negrito, 10, 340);
  const aviso = situacao(d);
  const [largura, altura] = PageSizes.A4;
  const inicio = 36,
    fim = largura - inicio;
  const winAnsi = new Set(normal.getCharacterSet());
  const imagens = new Map<string, PDFImage>();
  const pendentes: Array<() => Promise<void>> = [];
  let pagina: PDFPage;
  let y = 0;
  function escrever(
    text: string,
    x: number,
    size = 10,
    font = normal,
    color = tinta,
    direita = false,
  ) {
    if (Array.from(text).some((c) => !winAnsi.has(c.codePointAt(0)!))) {
      const alvo = pagina,
        base = y;
      const larguraMax =
        x === inicio + 7 ? 202 : x === inicio ? fim - inicio : 340;
      const corTexto = x === inicio + 117 ? tokens.textoCabecalho : '#0F172A';
      const fonte = font === negrito ? 'sans bold 12' : 'sans 12';
      pendentes.push(async () => {
        const chave = fonte + corTexto + text;
        let img = imagens.get(chave);
        if (!img) {
          const texto =
            '<span foreground="' + corTexto + '">' + escapar(text) + '</span>';
          const png = await sharp({
            text: { text: texto, font: fonte, rgba: true, dpi: 216 },
          })
            .png()
            .toBuffer();
          img = await pdf.embedPng(png);
          imagens.set(chave, img);
        }
        const { width, height } = img.scaleToFit(larguraMax, size);
        alvo.pushOperators(
          PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
            PDFName.of('Span'),
            pdf.context.obj({ ActualText: PDFHexString.fromText(text) }).toString(),
          ]),
        );
        alvo.drawImage(img, { x, y: base - 1, width, height });
        alvo.pushOperators(endMarkedContent());
      });
      return;
    }
    if (text)
      pagina.drawText(text, {
        x: direita ? x - font.widthOfTextAtSize(text, size) : x,
        y,
        size,
        font,
        color,
      });
  }
  function faixa(h: number, color = tinta) {
    pagina.drawRectangle({
      x: inicio,
      y: y - 7,
      width: fim - inicio,
      height: h,
      color,
    });
  }
  function novaPagina() {
    pagina = pdf.addPage(PageSizes.A4);
    const alturaMarca = Math.max(44, marca.length * 12 + 12);
    y = altura - 28 - alturaMarca;
    faixa(alturaMarca, cor(tokens.fundoCabecalho));
    pagina.drawRectangle({
      x: inicio + 5,
      y: y - 3,
      width: 96,
      height: 36,
      color: branco,
    });
    const { width, height } = logo.scaleToFit(90, 32);
    pagina.drawImage(logo, {
      x: inicio + 53 - width / 2,
      y: y + 15 - height / 2,
      width,
      height,
    });
    y += (alturaMarca + marca.length * 12) / 2 - 17;
    for (const nome of marca) {
      escrever(nome, inicio + 117, 10, negrito, cor(tokens.textoCabecalho));
      y -= 12;
    }
    y = altura - 39 - alturaMarca;
    faixa(4, cor(tema.primaria));
    y -= 34;
    escrever(titulo, inicio, 16, negrito);
    escrever(
      d.numero + '   /   v' + d.versaoComercial,
      fim,
      11,
      negrito,
      tinta,
      true,
    );
    y -= 21;
    escrever(
      'Emissão em ' +
        data.format(d.emitidoEm) +
        '     •     Validade até ' +
        data.format(d.validadeAte),
      inicio,
      10,
      normal,
      cinza,
    );
    y -= 23;
    if (aviso) {
      escrever(aviso, inicio, 11, negrito);
      y -= 21;
    }
  }
  const rodape = quebrar(d.condicoes, normal, 9, fim - inicio);
  const limite = 61 + 12 * rodape.length;
  function bloco(texto: string, tamanho = 10, fonte = normal) {
    for (const linha of quebrar(texto, fonte, tamanho, fim - inicio)) {
      if (y < limite) novaPagina();
      escrever(linha, inicio, tamanho, fonte);
      y -= tamanho + 5;
    }
  }
  novaPagina();
  bloco(d.empresa + '   /   ' + d.filial, 11, negrito);
  bloco('CNPJ ' + d.cnpj + '   •   ' + d.contato);
  bloco(d.endereco);
  y -= 7;
  bloco(
    'Vendedor original: ' + d.vendedor + '     •     Emissor: ' + d.responsavel,
  );
  bloco(
    'Cliente: ' +
      (d.cliente
        ? (d.cliente.nome || 'Cliente identificado') +
          '   •   ' +
          d.cliente.documento
        : 'Cliente não identificado'),
  );
  y -= 15;
  const qtd = 311,
    unitario = 421;
  function tabela() {
    faixa(24, cor(tema.primaria));
    const texto = cor(tokens.textoPrimario);
    escrever('Descrição', inicio + 7, 10, negrito, texto);
    for (const [nome, x] of [
      ['Qtd.', qtd],
      ['Unitário', unitario],
      ['Total', fim - 7],
    ] as const)
      escrever(nome, x, 10, negrito, texto, true);
    y -= 25;
  }
  if (y < limite + 40) novaPagina();
  tabela();
  for (const item of d.itens) {
    const linhas = quebrar(
      [item.nome, ...item.atributos].join(' · '),
      normal,
      10,
      202,
    );
    if (y < limite + Math.min(linhas.length - 1, 35) * 14) {
      novaPagina();
      tabela();
    }
    escrever(String(item.quantidade), qtd, 9, normal, tinta, true);
    escrever(moeda(item.precoUnitario), unitario, 9, normal, tinta, true);
    escrever(moeda(item.total), fim - 7, 9, normal, tinta, true);
    for (const linha of linhas) {
      if (y < limite) {
        novaPagina();
        tabela();
      }
      escrever(linha, inicio + 7);
      y -= 14;
    }
    // A divisória fica 6 pt abaixo da última linha, inclusive junto ao rodapé.
    y += 15;
    faixa(0.6, cor('#CBD5E1'));
    y -= 26;
  }
  if (y < limite + 65) novaPagina();
  for (const [rotulo, valor] of [
    ['Subtotal', d.subtotal],
    ['Frete estimado', d.frete],
    ['Total', d.total],
  ]) {
    const destaque = rotulo === 'Total';
    if (destaque) faixa(24, cor('#F1F5F9'));
    escrever(rotulo, unitario, destaque ? 12 : 10, negrito, tinta, true);
    escrever(moeda(valor), fim - 7, destaque ? 11 : 10, negrito, tinta, true);
    y -= 23;
  }
  if (d.observacoes) {
    if (y < limite + 20) novaPagina();
    bloco('Observações para o cliente', 11, negrito);
    bloco(d.observacoes);
  }
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    pagina = p;
    y = limite - 19;
    for (const linha of rodape) {
      escrever(linha, inicio, 9, normal, cinza);
      y -= 12;
    }
    y = 29;
    escrever(d.numero + '   /   v' + d.versaoComercial, inicio, 9, negrito);
    escrever(
      'Página ' + (i + 1) + ' de ' + paginas.length,
      fim,
      9,
      normal,
      tinta,
      true,
    );
  });
  for (const desenhar of pendentes) await desenhar();
  return Buffer.from(await pdf.save());
}

type Marca = { tema: TemaVisual; logo?: { bytes: Buffer; mime: MimeMarca } };
export async function pdfPublicado(
  d: Documento,
  consultar: () => Promise<Marca | null>,
) {
  let tema = temaPadrao;
  let imagem = logoKorus;
  try {
    const marca = await consultar();
    if (marca?.logo) {
      const { dados } = await validarMidia(
        'logo',
        marca.logo.bytes,
        marca.logo.mime,
      );
      imagem = await sharp(dados)
        .resize({
          width: 480,
          height: 180,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .png()
        .toBuffer();
    }
    if (marca) tema = marca.tema;
  } catch {
    // A identidade visual é opcional. A fotografia comercial já foi autorizada.
    return gerarPdf(d);
  }
  return gerarPdf(d, tema, imagem);
}
