import sharp from 'sharp';
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName } from 'pdf-lib';
import { deflateSync } from 'node:zlib';
import { processar, MAX_BYTES, LimiteProcessamento } from './arquivo.js';
import { R2Storage } from '../../infraestrutura/object-storage.js';
import { createHash } from 'node:crypto';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, fork: vi.fn(actual.fork) };
});

afterEach(() => vi.mocked(fork).mockClear());

const source = () =>
  sharp({
    create: { width: 32, height: 20, channels: 3, background: '#358bcc' },
  });
const pixels = (b: Buffer) =>
  sharp(b).autoOrient().ensureAlpha().raw().toBuffer();
describe('Processamento isolado de anexos sintéticos', () => {
  it('mede RSS nativo sob carga serializada e recusa PNG 16 bits de 25 MP', async () => {
    const pequeno = await sharp({
      create: { width: 2500, height: 2500, channels: 3, background: 'blue' },
    })
      .toColourspace('rgb16')
      .png()
      .toBuffer();
    const grande = await sharp({
      create: { width: 5000, height: 5000, channels: 3, background: 'blue' },
    })
      .toColourspace('rgb16')
      .png()
      .toBuffer();
    expect((await sharp(grande).metadata()).bitsPerSample).toBe(16);
    const limite = new LimiteProcessamento();
    const picos: number[] = [];
    await Promise.all(
      ['tenant-a', 'tenant-b'].map((empresa) =>
        limite.receber(empresa, () =>
          limite.executar(empresa, empresa, () =>
            processar(pequeno, 'image/png', (p) => picos.push(p)),
          ),
        ),
      ),
    );
    await expect(
      processar(grande, 'image/png', (p) => picos.push(p)),
    ).rejects.toThrow();
    expect(picos.length).toBe(3);
    expect(Math.max(...picos)).toBeLessThan(384 * 1024 * 1024);
    console.info('Issue66 RSS máximo dos workers (bytes):', Math.max(...picos));
  }, 45000);
  it.each([3, 6])(
    'normaliza fotografia texturizada P3 com orientação %s e informa perdas',
    async (orientation) => {
      const width = 3000,
        height = 2000,
        raw = Buffer.alloc(width * height * 3);
      let seed = 9371;
      for (let i = 0; i < raw.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        raw[i] = seed >>> 24;
      }
      const bytes = await sharp(raw, { raw: { width, height, channels: 3 } })
        .withIccProfile('p3')
        .withMetadata({ orientation })
        .jpeg({ quality: 85 })
        .toBuffer();
      let peak = 0;
      const result = await processar(bytes, 'image/jpeg', (value) => {
        peak = value;
      });
      expect(peak).toBeGreaterThan(0);
      expect(peak).toBeLessThan(384 * 1024 * 1024);
      console.info('P3 orientação / RSS máximo (bytes):', orientation, peak);
      expect(result.compressaoComPerdas).toBe(true);
      expect(result.bytes.length).toBeLessThanOrEqual(MAX_BYTES);
      const meta = await sharp(result.bytes).metadata();
      expect([meta.width, meta.height]).toEqual(
        orientation === 6 ? [height, width] : [width, height],
      );
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      const expected = await sharp(bytes)
        .autoOrient()
        .toColourspace('srgb')
        .raw()
        .toBuffer();
      const actual = await sharp(result.bytes).raw().toBuffer();
      let total = 0;
      for (let i = 0; i < actual.length; i++)
        total += Math.abs(actual[i] - expected[i]);
      expect(total / actual.length).toBeLessThan(8);
    },
    45000,
  );
  it('recodifica JPEG com imagem auxiliar e não conserva segmentos ou cauda arbitrária', async () => {
    const primary = await source().jpeg().toBuffer();
    const auxiliary = await source().jpeg().toBuffer();
    const result = await processar(
      Buffer.concat([primary, auxiliary]),
      'image/jpeg',
    );
    expect(result.bytes.includes(auxiliary)).toBe(false);
    await expect(
      processar(
        Buffer.concat([primary, Buffer.from('<script>teste</script>')]),
        'image/jpeg',
      ),
    ).rejects.toThrow();
  });
  it('aceita Tagged PDF com atributo A e bookmarks com Prev', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const structure = doc.context.obj({
      Type: 'StructElem',
      S: 'P',
      A: { O: 'Layout' },
    });
    doc.catalog.set(
      PDFName.of('StructTreeRoot'),
      doc.context.obj({
        Type: 'StructTreeRoot',
        K: [doc.context.register(structure)],
      }),
    );
    const first = doc.context.register(doc.context.obj({ Title: 'Primeiro' }));
    doc.context.register(doc.context.obj({ Title: 'Segundo', Prev: first }));
    const bytes = Buffer.from(await doc.save());
    expect((await processar(bytes, 'application/pdf')).bytes).toEqual(bytes);
  });
  it.each(['OPI', 'Ref', 'AF', 'SpiderInfo'])(
    'recusa referência externa %s em objetos comprimidos',
    async (key) => {
      const doc = await PDFDocument.create();
      const page = doc.addPage();
      page.node.set(PDFName.of(key), doc.context.obj({ F: 'externo' }));
      await expect(
        processar(Buffer.from(await doc.save()), 'application/pdf'),
      ).rejects.toThrow();
    },
  );
  it('recusa bomba Flate acima do teto de descompressão', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const compressed = deflateSync(Buffer.alloc(60_000_000, 32));
    page.node.set(
      PDFName.of('Contents'),
      doc.context.register(
        doc.context.stream(compressed, { Filter: 'FlateDecode' }),
      ),
    );
    await expect(
      processar(Buffer.from(await doc.save()), 'application/pdf'),
    ).rejects.toThrow();
  }, 45000);
  it('upload lento de um tenant não ocupa processamento de outro e mantém limite de buffers', async () => {
    const limite = new LimiteProcessamento();
    let release!: () => void;
    const slow = limite.receber(
      'lento',
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    await expect(
      limite.receber('rapido', () =>
        limite.executar('rapido', 'u', async () => 42),
      ),
    ).resolves.toBe(42);
    await expect(limite.receber('lento', async () => 1)).rejects.toThrow();
    release();
    await slow;
  });
  it.each(['jpeg', 'png', 'webp'] as const)(
    'aceita %s e preserva os pixels orientados removendo EXIF',
    async (format) => {
      const bytes = await source()
        .withMetadata({ orientation: 6 })
        .withExifMerge({
          IFD0: { Artist: 'Sintético' },
          IFD3: { GPSLatitudeRef: 'N' },
        })
        .toFormat(format)
        .toBuffer();
      const result = await processar(bytes, 'image/' + format);
      expect((await sharp(result.bytes).metadata()).exif).toBeUndefined();
      expect(result).toMatchObject({ largura: 20, altura: 32 });
      expect(await pixels(bytes)).toEqual(await pixels(result.bytes));
    },
  );
  it('recodifica JPEG com perdas quando WebP excede o limite', async () => {
    const width = 3000,
      height = 2000,
      raw = Buffer.alloc(width * height * 3);
    let seed = 9371;
    for (let i = 0; i < raw.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      raw[i] = seed >>> 24;
    }
    const bytes = await sharp(raw, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 85 })
      .toBuffer();
    const result = await processar(bytes, 'image/jpeg');
    expect(result.mime).toBe('image/jpeg');
    expect(result.bytes.length).toBeLessThanOrEqual(MAX_BYTES);
    expect(result.compressaoComPerdas).toBe(true);
    const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(hash(await pixels(result.bytes))).not.toBe(
      hash(await pixels(bytes)),
    );
  }, 45000);
  it('rejeita MIME incompatível, arquivo vazio, truncamento e excesso de dimensões', async () => {
    const bytes = await source().png().toBuffer();
    for (const input of [
      Buffer.alloc(0),
      bytes.subarray(0, -6),
      await source().resize(12001, 1, { fit: 'fill' }).png().toBuffer(),
    ])
      await expect(processar(input, 'image/png')).rejects.toThrow();
    await expect(processar(bytes, 'image/jpeg')).rejects.toThrow();
  });
  it('rejeita imagem acima de 25 milhões de pixels e animação sem descartar quadros', async () => {
    const grande = await sharp({
      create: { width: 5001, height: 5000, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    await expect(processar(grande, 'image/png')).rejects.toThrow();
    const animada = await sharp(Buffer.from([255, 0, 0, 0, 0, 255]), {
      raw: { width: 1, height: 2, pageHeight: 1, channels: 3 },
    })
      .webp({ delay: [100, 100] })
      .toBuffer();
    expect((await sharp(animada).metadata()).pages).toBe(2);
    await expect(processar(animada, 'image/webp')).rejects.toThrow();
  });
  it('preserva PDF passivo até o último byte do limite e rejeita conteúdo ativo', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const bytes = Buffer.from(await doc.save());
    const pos = bytes.lastIndexOf('startxref');
    const exact = Buffer.concat([
      bytes.subarray(0, pos),
      Buffer.alloc(MAX_BYTES - bytes.length, 32),
      bytes.subarray(pos),
    ]);
    expect(
      (await processar(exact, 'application/pdf')).bytes.equals(exact),
    ).toBe(true);
    await expect(
      processar(Buffer.concat([exact, Buffer.from(' ')]), 'application/pdf'),
    ).rejects.toThrow();
    doc.addJavaScript('teste', 'void 0');
    await expect(
      processar(Buffer.from(await doc.save()), 'application/pdf'),
    ).rejects.toThrow();
    await expect(
      processar(bytes.subarray(0, -9), 'application/pdf'),
    ).rejects.toThrow();
  }, 20000);
  it('mantém o storage desabilitado por padrão e exige configuração segregada', () => {
    expect(new R2Storage({}).enabled).toBe(false);
    expect(() => new R2Storage({ OS_ATTACHMENTS_ENABLED: 'true' })).toThrow();
    expect(
      () =>
        new R2Storage({
          OS_ATTACHMENTS_ENABLED: 'true',
          NODE_ENV: 'production',
        }),
    ).toThrow();
  });
  it('limita concorrência antes da leitura e frequência por usuário', async () => {
    const limit = new LimiteProcessamento();
    let release!: () => void;
    const running = limit.executar(
      'empresa',
      'user',
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    await expect(
      limit.executar('empresa', 'outro', async () => 1),
    ).rejects.toThrow();
    release();
    await running;
    for (let i = 0; i < 9; i++)
      await limit.executar('empresa', 'user', async () => 1);
    await expect(
      limit.executar('empresa', 'user', async () => 1),
    ).rejects.toThrow();
  });
});

// Keep native memory regressions in this file so heavy allocations run serially.
const rssLimit = 384 * 1024 * 1024;

it.runIf(process.platform === 'linux').each(['continuo', 'pico'])(
  'recusa consumo real acima de 384 MiB no worker: %s',
  async (mode) => {
    const actual =
      await vi.importActual<typeof import('node:child_process')>(
        'node:child_process',
      );
    let worker!: ChildProcess;
    vi.mocked(fork).mockImplementationOnce((_file, _args, options) => {
      worker = actual.fork(
        fileURLToPath(
          new URL(
            '../../../test/fixtures/anexo-rss-worker.cjs',
            import.meta.url,
          ),
        ),
        [mode],
        { ...options, execArgv: ['--max-old-space-size=192', '--expose-gc'] },
      );
      return worker;
    });
    let peak = 0;
    await expect(
      processar(Buffer.from('fixture'), 'image/png', (p) => {
        peak = p;
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(worker.signalCode).toBe('SIGKILL');
    if (mode === 'pico') expect(peak).toBeGreaterThan(rssLimit);
  },
);

it.each([0, 400])(
  'aceita PNG válido com %s MiB retidos no pai',
  async (mib) => {
    const bytes = await sharp({
      create: { width: 4, height: 3, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    const retained = Buffer.alloc(mib * 1024 * 1024, 1);
    let peak = 0;
    const result = await processar(bytes, 'image/png', (value) => {
      peak = value;
    });
    expect(result).toMatchObject({ largura: 4, altura: 3 });
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThan(rssLimit);
    expect(retained.length).toBe(mib * 1024 * 1024);
  },
);
