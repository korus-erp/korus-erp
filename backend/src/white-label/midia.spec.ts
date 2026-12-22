import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { limitesMidia, validarMidia } from './midia.js';

describe('mídia de marca', () => {
  it('normaliza um favicon PNG quadrado e recusa mídia com tipo ou dimensões fora do contrato', async () => {
    const dimensoes = { width: 32, height: 32, channels: 4 as const, background: '#135C30' };
    const favicon = await sharp({ create: dimensoes }).png().toBuffer();
    const webp = await sharp({ create: dimensoes }).webp().toBuffer();
    const retangular = await sharp({ create: { ...dimensoes, width: 64 } }).png().toBuffer();
    await expect(validarMidia('favicon', favicon, 'image/png')).resolves.toMatchObject({
      mime: 'image/png',
      largura: 32,
      altura: 32,
    });
    await expect(validarMidia('favicon', webp, 'image/webp')).rejects.toThrow();
    await expect(validarMidia('favicon', retangular, 'image/png')).rejects.toThrow();
    await expect(validarMidia('logo', favicon, 'image/webp')).rejects.toThrow();
    await expect(validarMidia('logo', webp.subarray(0, 18), 'image/webp')).rejects.toThrow();
  });

  it('aceita um favicon PNG indexado mesmo quando a saída em cores completas ultrapassa o limite', async () => {
    const raw = { width: 512, height: 512, channels: 3 as const };
    const pixels = Buffer.alloc(raw.width * raw.height * raw.channels);
    let estado = 1;
    for (let i = 0; i < pixels.length; i += raw.channels) {
      estado = (Math.imul(estado, 1_664_525) + 1_013_904_223) >>> 0;
      const cor = estado >>> 25;
      pixels[i] = cor * 2;
      pixels[i + 1] = (cor * 53) % 256;
      pixels[i + 2] = (cor * 91) % 256;
    }
    const favicon = await sharp(pixels, { raw })
      .png({ palette: true, colours: 128, dither: 0 })
      .withExif({ IFD0: { Artist: 'Imagem sintética' } })
      .toBuffer();
    const coresCompletas = await sharp(favicon).png().toBuffer();
    expect(favicon.length).toBeLessThanOrEqual(limitesMidia.favicon);
    expect(coresCompletas.length).toBeGreaterThan(limitesMidia.favicon);
    expect((await sharp(favicon).metadata()).exif).toBeDefined();

    const normalizado = await validarMidia('favicon', favicon, 'image/png');
    expect(normalizado).toMatchObject({ mime: 'image/png', largura: 512, altura: 512 });
    expect(normalizado.dados.length).toBeLessThanOrEqual(limitesMidia.favicon);
    expect((await sharp(normalizado.dados).metadata()).exif).toBeUndefined();
  }, 15_000);

  it('recodifica um WebP válido cuja versão sem perdas ultrapassaria o limite', async () => {
    const raw = { width: 1152, height: 1152, channels: 3 as const };
    const pixels = Buffer.alloc(raw.width * raw.height * raw.channels);
    let estado = 1;
    for (let i = 0; i < pixels.length; i++) {
      estado = (Math.imul(estado, 1_664_525) + 1_013_904_223) >>> 0;
      pixels[i] = estado >>> 24;
    }
    const logo = await sharp(pixels, { raw }).webp({ quality: 60, effort: 0 }).toBuffer();
    const semPerdas = await sharp(logo).webp({ lossless: true, effort: 2 }).toBuffer();
    expect(logo.length).toBeLessThanOrEqual(limitesMidia.logo);
    expect(semPerdas.length).toBeGreaterThan(limitesMidia.logo);

    const normalizado = await validarMidia('logo', logo, 'image/webp');
    expect(normalizado).toMatchObject({ mime: 'image/webp', largura: raw.width, altura: raw.height });
    expect(normalizado.dados.length).toBeLessThanOrEqual(limitesMidia.logo);
  }, 15_000);

  it('preserva um favicon PNG em tons de cinza que ultrapassaria o limite em RGB', async () => {
    const raw = { width: 500, height: 500, channels: 1 as const };
    const pixels = Buffer.alloc(raw.width * raw.height);
    let estado = 1;
    for (let i = 0; i < pixels.length; i++) {
      estado = (Math.imul(estado, 1_664_525) + 1_013_904_223) >>> 0;
      pixels[i] = estado >>> 24;
    }
    const favicon = await sharp(pixels, { raw }).toColourspace('b-w').png().toBuffer();
    expect(favicon.length).toBeLessThanOrEqual(limitesMidia.favicon);

    const normalizado = await validarMidia('favicon', favicon, 'image/png');
    expect(normalizado).toMatchObject({ mime: 'image/png', largura: 500, altura: 500 });
    expect(normalizado.dados.length).toBeLessThanOrEqual(limitesMidia.favicon);
    expect(await sharp(normalizado.dados).toColourspace('b-w').raw().toBuffer()).toEqual(pixels);
  });
});
