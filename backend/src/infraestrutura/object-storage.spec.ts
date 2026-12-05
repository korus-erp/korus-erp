import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { randomUUID, createHash } from 'node:crypto';
import { R2Storage } from './object-storage.js';

it.skipIf(process.env.OS_R2_DEV_TEST !== 'true')(
  'R2 privado de desenvolvimento: grava, verifica, lê e confirma a remoção',
  async () => {
    if (
      !process.env.OS_STORAGE_NAMESPACE ||
      process.env.NODE_ENV === 'production'
    )
      throw new Error('Bucket de teste não autorizado.');
    const storage = new R2Storage(process.env);
    const key =
        storage.keyPrefix + 'integration-tests/' + randomUUID() + '.txt',
      bytes = Buffer.from('Korus - teste sintetico');
    try {
      const etag = await storage.putObject(
        key,
        bytes,
        'text/plain',
        createHash('md5').update(bytes).digest('base64'),
      );
      expect(await storage.headObject(key)).toBe(bytes.length);
      const stream = await storage.getObject(key, etag),
        chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(chunk);
      expect(Buffer.concat(chunks)).toEqual(bytes);
    } finally {
      try {
        await storage.deleteObject(key);
        expect(await storage.headObject(key)).toBeNull();
      } finally {
        storage.onModuleDestroy();
      }
    }
  },
  90000,
);

it('adaptador S3 usa chave condicional, versão exata no GET e confirma ausência só para HEAD 404', async () => {
  type ObjectCommand =
    | PutObjectCommand
    | GetObjectCommand
    | HeadObjectCommand
    | DeleteObjectCommand;
  // O adapter usa a sobrecarga Promise do SDK. A última sobrecarga usa callback.
  const client: { send(command: ObjectCommand): Promise<unknown> } =
    S3Client.prototype;
  const send = vi.spyOn(client, 'send');
  const storage = new R2Storage({
    OS_ATTACHMENTS_ENABLED: 'true',
    OS_STORAGE_NAMESPACE: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    OS_STORAGE_ENDPOINT:
      'https://' + 'a'.repeat(32) + '.r2.cloudflarestorage.com',
    OS_STORAGE_BUCKET: 'teste-privado',
    OS_STORAGE_ACCESS_KEY_ID: 'sintetico',
    OS_STORAGE_SECRET_ACCESS_KEY: 'sintetico',
  });
  try {
    send.mockResolvedValueOnce({ ETag: '"v1"' });
    const version = await storage.putObject(
      storage.keyPrefix + 'teste',
      Buffer.from('123'),
      'image/jpeg',
      'md5',
    );
    expect(send.mock.calls[0][0]).toBeInstanceOf(PutObjectCommand);
    expect(send.mock.calls[0][0].input).toMatchObject({
      ContentMD5: 'md5',
      IfNoneMatch: '*',
      Key: storage.keyPrefix + 'teste',
      Bucket: 'teste-privado',
    });
    send.mockResolvedValueOnce({ Body: Readable.from(['123']) });
    (await storage.getObject(storage.keyPrefix + 'teste', version)).destroy();
    expect(send.mock.calls[1][0]).toBeInstanceOf(GetObjectCommand);
    expect(send.mock.calls[1][0].input).toMatchObject({ IfMatch: '"v1"' });
    send.mockResolvedValueOnce({});
    await storage.deleteObject(storage.keyPrefix + 'teste');
    expect(send.mock.calls[2][0]).toBeInstanceOf(DeleteObjectCommand);
    send.mockRejectedValueOnce(
      Object.assign(new Error(), {
        name: 'NotFound',
        $metadata: { httpStatusCode: 404 },
      }),
    );
    await expect(
      storage.headObject(storage.keyPrefix + 'teste'),
    ).resolves.toBeNull();
    expect(send.mock.calls[3][0]).toBeInstanceOf(HeadObjectCommand);
    send.mockRejectedValueOnce(
      Object.assign(new Error(), {
        name: 'AccessDenied',
        $metadata: { httpStatusCode: 403 },
      }),
    );
    await expect(
      storage.headObject(storage.keyPrefix + 'teste'),
    ).rejects.toThrow();
  } finally {
    send.mockRestore();
    storage.onModuleDestroy();
  }
});

it('segrega bucket compartilhado, controla streams por tenant e libera vaga ao cancelar', async () => {
  const client: {
    send(
      command:
        | PutObjectCommand
        | GetObjectCommand
        | HeadObjectCommand
        | DeleteObjectCommand,
    ): Promise<unknown>;
  } = S3Client.prototype;
  const send = vi.spyOn(client, 'send');
  const storage = new R2Storage({
    OS_ATTACHMENTS_ENABLED: 'true',
    OS_STORAGE_NAMESPACE: randomUUID(),
    OS_STORAGE_BUCKET: 'korus-os-production-private',
    OS_STORAGE_ENDPOINT:
      'https://' + 'a'.repeat(32) + '.r2.cloudflarestorage.com',
    OS_STORAGE_ACCESS_KEY_ID: 'sintetico',
    OS_STORAGE_SECRET_ACCESS_KEY: 'sintetico',
  });
  const key = storage.keyPrefix + 'tenants/a/arquivo';
  const sources: Readable[] = [];
  try {
    await expect(
      storage.deleteObject('tenants/producao/arquivo'),
    ).rejects.toMatchObject({ status: 503 });
    expect(send).not.toHaveBeenCalled();
    send.mockImplementation(async () => {
      const source = new Readable({ read() {} });
      sources.push(source);
      return { Body: source };
    });
    const first = await storage.getObject(key, 'v'),
      second = await storage.getObject(key, 'v');
    await expect(storage.getObject(key, 'v')).rejects.toMatchObject({
      status: 503,
    });
    send.mockResolvedValueOnce({ ContentLength: 3 });
    expect(
      await storage.headObject(storage.keyPrefix + 'tenants/b/arquivo'),
    ).toBe(3);
    first.destroy();
    await new Promise((r) => first.once('close', r));
    expect(sources[0].destroyed).toBe(true);
    send.mockRejectedValueOnce(new Error('segredo-do-SDK'));
    await expect(
      storage.putObject(key, Buffer.from('a'), 'image/png', 'md5'),
    ).rejects.toMatchObject({
      status: 503,
      message:
        'Não foi possível acessar o armazenamento de arquivos. Tente novamente em instantes.',
    });
    second.destroy();
  } finally {
    for (const source of sources) source.destroy();
    send.mockRestore();
    storage.onModuleDestroy();
  }
});
