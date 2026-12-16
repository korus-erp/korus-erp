// Executado em processo descartável, sem credenciais ou acesso ao cliente R2.
const { picoRssBytes } = require('./recursos.cjs');
// The supervisor measures the final native peak and owns process termination.
process.channel.ref();
process.send({ tipo: 'INICIADO' });
const sharp = require('sharp');
const { createHash } = require('node:crypto');
const LIMIT = 10_000_000;
sharp.cache(false);
sharp.concurrency(1);
const image = (buffer) =>
  sharp(buffer, {
    limitInputPixels: 25_000_000,
    failOn: 'warning',
    sequentialRead: true,
  });
const invalid = () => {
  throw new Error('INVALID');
};

// Valida o enquadramento; o conteúdo armazenado é sempre recodificado pelo Sharp.
function validarJpeg(b) {
  if (b.readUInt16BE(0) !== 0xffd8) invalid();

  let i = 2;
  while (i < b.length) {
    if (i + 1 >= b.length) invalid();
    if (b[i++] !== 255) invalid();
    while (b[i] === 255) i++;
    const marker = b[i++];
    if (marker === 0xd9) {
      if (i !== b.length) {
        const trailing = b.subarray(i);
        if (trailing.length < 4 || trailing.readUInt16BE(0) !== 0xffd8)
          invalid();
        validarJpeg(trailing);
      }
      return;
    }
    if (i + 2 > b.length) invalid();
    const end = i + b.readUInt16BE(i);
    if (end < i + 2 || end > b.length) invalid();
    const metadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (
      !metadata &&
      ![0xc0, 0xc1, 0xc2, 0xc4, 0xdb, 0xdd, 0xda].includes(marker)
    )
      invalid();

    i = end;
    if (marker === 0xda) {
      while (i < b.length) {
        i = b.indexOf(255, i);
        if (i < 0) invalid();
        let next = i + 1;
        while (b[next] === 255) next++;
        if (b[next] !== 0 && !(b[next] >= 0xd0 && b[next] <= 0xd7)) break;
        i = next + 1;
      }
    }
  }
  invalid();
}
function validarWebp(b) {
  if (
    b.toString('ascii', 0, 4) !== 'RIFF' ||
    b.toString('ascii', 8, 12) !== 'WEBP' ||
    b.readUInt32LE(4) + 8 !== b.length
  )
    invalid();

  for (let i = 12; i < b.length;) {
    const name = b.toString('ascii', i, i + 4),
      size = b.readUInt32LE(i + 4);
    const end = i + 8 + size + (size % 2);
    if (end > b.length) invalid();
    if (['VP8 ', 'VP8L', 'ALPH', 'VP8X'].includes(name)) {
      // Known image chunks are decoded by Sharp below.
    } else if (!['ICCP', 'EXIF', 'XMP '].includes(name)) invalid();
    i = end;
  }
}
function validarPng(bytes) {
  const { crc32 } = require('node:zlib');

  for (let i = 8; i < bytes.length;) {
    const size = bytes.readUInt32BE(i),
      end = i + 12 + size;
    if (
      end > bytes.length ||
      crc32(bytes.subarray(i + 4, end - 4)) !== bytes.readUInt32BE(end - 4)
    )
      invalid();
    const type = bytes.toString('ascii', i + 4, i + 8);
    if (type === 'acTL') invalid();

    i = end;
  }
}
async function fingerprint(source, highDepth = false, alpha = true) {
  const hash = createHash('sha256');
  const pixels = image(source)
    .autoOrient()
    .toColourspace(highDepth ? 'rgb16' : 'srgb');
  for await (const part of (alpha ? pixels.ensureAlpha() : pixels.removeAlpha())
    .raw({ depth: highDepth ? 'ushort' : 'uchar' }))
    hash.update(part);
  return hash.digest('hex');
}
async function validatePdf(bytes) {
  if (!/^%PDF-1\.[0-7]|^%PDF-2\.0/.test(bytes.toString('ascii', 0, 8)))
    invalid();
  const tail = bytes
    .subarray(-2048)
    .toString('latin1')
    .match(/startxref\s+(\d+)\s+%%EOF[\t\n\r ]*$/);
  if (
    !tail ||
    Number(tail[1]) >= bytes.length ||
    !/^(xref|\d+\s+\d+\s+obj)/.test(
      bytes.toString('latin1', Number(tail[1]), Number(tail[1]) + 50),
    )
  )
    invalid();
  const qpdf = await require('@neslinesli93/qpdf-wasm')({
    wasmBinary: require('node:fs').readFileSync(
      require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
    ),
    noInitialRun: true,
    print: () => {},
    printErr: () => {},
  });
  qpdf.FS.writeFile('/document.pdf', bytes);
  // Bound writes during decoding, before allocating a JS copy of the result.
  let written = 0;
  const write = qpdf.FS.write;
  qpdf.FS.write = function (...args) {
    written += args[3] ?? 0;
    if (written > 70_000_000) invalid();
    return write.apply(this, args);
  };
  if (
    qpdf.callMain([
      '--json-output=2',
      '--json-stream-data=inline',
      '--decode-level=all',
      '/document.pdf',
      '/inspection.json',
    ]) !== 0
  )
    invalid();
  const graph = JSON.parse(
    Buffer.from(qpdf.FS.readFile('/inspection.json')).toString('utf8'),
  ).qpdf[1];
  const deniedKeys = new Set(
    'JS JavaScript AA OpenAction Launch EmbeddedFile EmbeddedFiles EF Filespec RichMedia XFA AcroForm SubmitForm ImportData Movie Sound Rendition 3D Collection Encrypt OPI Ref AF SpiderInfo'
      .split(' ')
      .map((x) => '/' + x),
  );
  const actions = new Set(
    'JavaScript Launch SubmitForm ImportData GoToR GoToE GoToDp SetOCGState URI Movie Sound Rendition Hide ResetForm Named Trans Thread'
      .split(' ')
      .map((x) => '/' + x),
  );
  let nodes = 0,
    decoded = 0,
    pages = 0;
  function inspect(obj, depth = 0) {
    if (++nodes > 100000 || depth > 80) invalid();
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      for (const value of obj) inspect(value, depth + 1);
      return;
    }
    if (obj['/Type'] === '/Page') pages++;
    if (
      actions.has(obj['/S']) ||
      obj['/Type'] === '/Action' ||
      obj['/Type'] === '/Filespec'
    )
      invalid();
    // /A in a structure element and /Prev in outlines are passive attributes.
    for (const [key, value] of Object.entries(obj)) {
      if (deniedKeys.has(key)) invalid();
      if (key === 'data') {
        if (typeof value !== 'string') invalid();
        decoded += Math.floor((value.length * 3) / 4);
        if (decoded > 50_000_000) invalid();
      } else inspect(value, depth + 1);
    }
  }
  if (!graph || Object.keys(graph).length > 100000) invalid();
  // Inspect stream dictionaries as well as objects and the trailer, including XRef/ObjStm.
  for (const entry of Object.values(graph)) {
    const dict = entry.stream?.dict;
    if (dict) {
      // After --decode-level=all, only image codecs intentionally left encoded are accepted.
      const filters = Array.isArray(dict['/Filter'])
        ? dict['/Filter']
        : dict['/Filter']
          ? [dict['/Filter']]
          : [];
      if (
        filters.length > 1 ||
        filters.some((f) => !['/DCTDecode'].includes(f))
      )
        invalid();
      if (dict['/F'] || dict['/FFilter'] || dict['/FDecodeParms']) invalid();
    }
    inspect(entry);
  }
  if (!pages || pages > 1000) invalid();
  qpdf.FS.unlink('/inspection.json');
  qpdf.FS.unlink('/document.pdf');
}
async function processFile(bytes, mime) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > LIMIT)
    invalid();
  if (mime === 'application/pdf') {
    await validatePdf(bytes);
    return {
      bytes,
      mime,
      largura: null,
      altura: null,
      compressaoComPerdas: false,
    };
  }
  const signature =
    mime === 'image/jpeg'
      ? bytes.length >= 3 &&
        bytes.readUInt16BE(0) === 0xffd8 &&
        bytes[2] === 255
      : mime === 'image/png'
        ? bytes.toString('hex', 0, 8) === '89504e470d0a1a0a'
        : mime === 'image/webp' &&
          bytes.toString('ascii', 0, 4) === 'RIFF' &&
          bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!signature) invalid();
  const meta = await image(bytes).metadata();
  if (
    'image/' + meta.format !== mime ||
    !['jpeg', 'png', 'webp'].includes(meta.format) ||
    meta.width > 12000 ||
    meta.height > 12000 ||
    (meta.pages ?? 1) !== 1
  )
    invalid();
  if (
    meta.format === 'png' &&
    (bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      bytes.toString('hex', bytes.length - 12) !== '0000000049454e44ae426082')
  )
    invalid();
  // Validate containers, but never preserve arbitrary source segments in storage.

  if (meta.format === 'jpeg') validarJpeg(bytes);
  else if (meta.format === 'webp') validarWebp(bytes);
  else validarPng(bytes);
  const highDepth = (meta.bitsPerSample ?? 8) > 8 || meta.depth === 'ushort';
  if (highDepth && meta.width * meta.height > 6_250_000) invalid();
  // Decode, orient and transform an 8-bit source only once. Re-running these
  // pipelines for each candidate retains native ICC/rotation working buffers.
  // The canonical pixels carry no source metadata and are shared by encoders.
  const normalized = highDepth
    ? null
    : await image(bytes)
        .autoOrient()
        .toColourspace('srgb')
        .raw()
        .toBuffer({ resolveWithObject: true });
  const render = () => normalized
    ? sharp(normalized.data, { raw: normalized.info })
    : image(bytes).autoOrient().toColourspace('rgb16');
  const digest = normalized
    ? createHash('sha256').update(normalized.data).digest('hex')
    : await fingerprint(bytes, highDepth);
  let best;
  const oriented = meta.autoOrient ?? {
    width: meta.width,
    height: meta.height,
  };
  async function consider(data, type, lossless = true) {
    if (data.length > LIMIT || (best && best.bytes.length <= data.length))
      return;
    const result = await image(data).metadata();
    if (
      result.width !== oriented.width ||
      result.height !== oriented.height ||
      result.exif ||
      result.xmp ||
      result.icc
    )
      return;
    if (!lossless || (await fingerprint(data, highDepth, normalized ? meta.hasAlpha : true)) === digest)
      best = {
        bytes: data,
        mime: type,
        largura: result.width,
        altura: result.height,
        compressaoComPerdas: !lossless,
      };
  }
  if (!highDepth)
    await consider(
      await render()
        .webp({ lossless: true, effort: 3 })
        .toBuffer(),
      'image/webp',
    );

  await consider(
    await render()
      .png()
      .toBuffer(),
    'image/png',
  );
  if (!best && !meta.hasAlpha && !highDepth)
    await consider(
      await render()
        .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
        .toBuffer(),
      'image/jpeg',
      false,
    );
  if (!best) throw new Error('SEM_REPRESENTACAO');
  return best;
}
process.once('message', async ({ bytes, mime }) => {
  try {
    const result = await processFile(bytes, mime);
    process.send({
      ok: true,
      ...result,
      picoRssBytes: picoRssBytes(),
    });
  } catch (error) {
    process.send({
      ok: false,
      picoRssBytes: picoRssBytes(),
      reason:
        error.message === 'SEM_REPRESENTACAO' ? 'SEM_REPRESENTACAO' : 'INVALID',
    });
  }
});
