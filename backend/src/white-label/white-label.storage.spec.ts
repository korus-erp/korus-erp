import { Readable } from 'node:stream';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { R2WhiteLabelStorage } from './white-label.storage.js';
import type { RegistroMidia } from './white-label.repository.js';

const { send, client } = vi.hoisted(() => ({ send: vi.fn(), client: vi.fn() }));
vi.mock('@aws-sdk/client-s3', async (original) => ({
  ...await original<typeof import('@aws-sdk/client-s3')>(),
  S3Client: class {
    constructor(config: unknown) { client(config); }
    send = send;
    destroy() {}
  },
}));

const bytes = Buffer.from('marca sintética');
const midia: RegistroMidia = {
  id: 'midia-sintetica', tipo: 'logo', mime: 'image/png', tamanho: bytes.length,
  chaveObjeto: 'empresa-sintetica/logo/midia-sintetica.png', etag: 'etag-sintetico',
};

beforeEach(() => {
  vi.stubEnv('WHITE_LABEL_R2_ENDPOINT', 'https://00000000000000000000000000000000.r2.cloudflarestorage.com');
  vi.stubEnv('WHITE_LABEL_R2_BUCKET', 'marca-privada');
  vi.stubEnv('WHITE_LABEL_R2_ACCESS_KEY_ID', 'chave-sintetica');
  vi.stubEnv('WHITE_LABEL_R2_SECRET_ACCESS_KEY', 'segredo-sintetico');
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('usa o bucket privado dedicado, sem ACL pública, e lê somente a mídia solicitada', async () => {
  send.mockResolvedValueOnce({ ETag: midia.etag }).mockResolvedValueOnce({
    Body: Readable.from([bytes]), ContentLength: bytes.length, ContentType: midia.mime,
  });
  const storage = new R2WhiteLabelStorage();
  expect(await storage.gravar(midia, bytes)).toBe(midia.etag);
  expect(send.mock.calls[0][0]).toBeInstanceOf(PutObjectCommand);
  expect(send.mock.calls[0][0].input).toMatchObject({
    Bucket: 'marca-privada', Key: midia.chaveObjeto, CacheControl: 'private, no-store',
  });
  expect(send.mock.calls[0][0].input).not.toHaveProperty('ACL');
  const stream = await storage.ler(midia);
  expect(send.mock.calls[1][0]).toBeInstanceOf(GetObjectCommand);
  expect(send.mock.calls[1][0].input).toMatchObject({ Bucket: 'marca-privada', Key: midia.chaveObjeto, IfMatch: midia.etag });
  const data = [];
  for await (const part of stream as AsyncIterable<Buffer>) data.push(part);
  expect(Buffer.concat(data)).toEqual(bytes);
  storage.onModuleDestroy();
});

it('recusa configuração insegura e retorna erro neutro quando o R2 falha', async () => {
  vi.stubEnv('OS_STORAGE_BUCKET', 'marca-privada');
  await expect(new R2WhiteLabelStorage().ler(midia)).rejects.toMatchObject({ status: 503 });
  expect(client).not.toHaveBeenCalled();
  vi.stubEnv('OS_STORAGE_BUCKET', undefined);
  send.mockRejectedValueOnce(new Error('falha sintética do armazenamento'));
  await expect(new R2WhiteLabelStorage().ler(midia)).rejects.toMatchObject({ status: 503 });
});
