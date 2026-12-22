import sharp from 'sharp';
import { TemaInvalidoError } from './tema.js';

export type TipoMidia = 'logo' | 'favicon';
export type MimeMarca = 'image/png' | 'image/webp';
export const limitesMidia = { logo: 2 * 1024 * 1024, favicon: 256 * 1024 };

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const arquivoInvalido = () =>
  new TemaInvalidoError('Envie uma imagem válida no formato e nas dimensões permitidos.');

export async function validarMidia(tipo: TipoMidia, bytes: Buffer, mime: string) {
  const limite = limitesMidia[tipo];
  if (!bytes.length || bytes.length > limite) {
    throw new TemaInvalidoError('A imagem excede o tamanho permitido ou está vazia.');
  }
  const formato = bytes.subarray(0, 8).equals(png)
    ? 'png'
    : bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
        bytes.subarray(8, 12).toString('ascii') === 'WEBP'
      ? 'webp'
      : null;
  if (!formato || mime !== `image/${formato}` || (tipo === 'favicon' && formato !== 'png')) {
    throw arquivoInvalido();
  }
  const ladoMaximo = tipo === 'favicon' ? 512 : 2048;
  try {
    const imagem = sharp(bytes, { limitInputPixels: ladoMaximo ** 2, failOn: 'warning' })
      .timeout({ seconds: 5 });
    const { width, height, pages, format, isPalette, bitsPerSample, space } = await imagem.metadata();
    if (
      format !== formato || !width || !height || width > ladoMaximo || height > ladoMaximo ||
      (pages ?? 1) !== 1 ||
      (tipo === 'favicon' && (width !== height || width < 32))
    ) {
      throw arquivoInvalido();
    }
    const cinza = space === 'b-w' || space === 'grey16';
    const normalizada = imagem.autoOrient().toColourspace(formato === 'png' && cinza ? space : 'srgb');
    let { data, info } = await (formato === 'webp'
      ? normalizada.webp({ lossless: true, effort: 2 })
      : normalizada.png()
    ).toBuffer({ resolveWithObject: true });
    if (formato === 'png' && data.length > limite) {
      const paleta = isPalette ? { palette: true, colours: 2 ** (bitsPerSample ?? 8), dither: 0 } : {};
      ({ data, info } = await normalizada.png({
        compressionLevel: 9, adaptiveFiltering: true, ...paleta,
      }).toBuffer({ resolveWithObject: true }));
    }
    if (formato === 'webp' && data.length > limite) {
      for (const qualidade of [80, 60, 40]) {
        ({ data, info } = await normalizada.webp({
          lossless: false, quality: qualidade, alphaQuality: qualidade, effort: 2,
        }).toBuffer({ resolveWithObject: true }));
        if (data.length <= limite) break;
      }
    }
    if (data.length > limite) {
      throw new TemaInvalidoError('A imagem normalizada excede o tamanho permitido.');
    }
    return { dados: data, mime: `image/${formato}` as MimeMarca, largura: info.width, altura: info.height };
  } catch (erro) {
    if (erro instanceof TemaInvalidoError) throw erro;
    throw arquivoInvalido();
  }
}
