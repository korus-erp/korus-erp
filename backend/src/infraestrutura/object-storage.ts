import { ServiceUnavailableException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { StorageUnavailableException } from '../common/errors/storage-unavailable.js';

export abstract class ObjectStorage {
  readonly keyPrefix: string = '';
  abstract readonly enabled: boolean;
  abstract putObject(
    key: string,
    body: Buffer,
    mime: string,
    md5: string,
  ): Promise<string>;
  abstract getObject(key: string, etag: string): Promise<Readable>;
  abstract headObject(key: string): Promise<number | null>;
  abstract deleteObject(key: string): Promise<void>;
}

export class R2Storage extends ObjectStorage {
  override readonly keyPrefix: string;
  private active = 0;
  private downloads = 0;
  private readonly tenants = new Map<string, number>();
  readonly enabled: boolean;
  private readonly client?: S3Client;
  private readonly bucket: string;
  constructor(env: NodeJS.ProcessEnv = process.env) {
    super();
    const namespace = env.OS_STORAGE_NAMESPACE ?? '';
    this.keyPrefix = `development/${namespace}/`;
    if (!['true', 'false', undefined].includes(env.OS_ATTACHMENTS_ENABLED))
      throw new Error('Flag de anexos inválida.');
    this.enabled = env.OS_ATTACHMENTS_ENABLED === 'true';
    this.bucket = env.OS_STORAGE_BUCKET ?? '';
    if (!this.enabled) return;
    const endpoint = env.OS_STORAGE_ENDPOINT ?? '';
    if (
      env.NODE_ENV === 'production' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        namespace,
      ) ||
      !/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(
        endpoint,
      ) ||
      (env.OS_STORAGE_REGION ?? 'auto') !== 'auto' ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(this.bucket) ||
      !env.OS_STORAGE_ACCESS_KEY_ID ||
      !env.OS_STORAGE_SECRET_ACCESS_KEY
    )
      throw new Error('Configuração de anexos indisponível neste ambiente.');
    this.client = new S3Client({
      endpoint,
      region: 'auto',
      forcePathStyle: true,
      maxAttempts: 1,
      credentials: {
        accessKeyId: env.OS_STORAGE_ACCESS_KEY_ID,
        secretAccessKey: env.OS_STORAGE_SECRET_ACCESS_KEY,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      requestHandler: {
        connectionTimeout: 3000,
        socketTimeout: 15000,
        httpsAgent: { maxSockets: 8 },
      },
    });
  }
  private get s3() {
    if (!this.client) throw new ServiceUnavailableException();
    return this.client;
  }
  private async transfer<T>(
    key: string,
    operation: () => Promise<T>,
    download = false,
  ): Promise<T> {
    if (!key.startsWith(this.keyPrefix) || key.includes('..'))
      throw new StorageUnavailableException();
    const tenant = key
      .slice(this.keyPrefix.length)
      .split('/')
      .slice(0, 2)
      .join('/');
    if (
      this.active >= 8 ||
      (download && this.downloads >= 6) ||
      (this.tenants.get(tenant) ?? 0) >= 2
    )
      throw new StorageUnavailableException();
    this.active++;
    if (download) this.downloads++;
    this.tenants.set(tenant, (this.tenants.get(tenant) ?? 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.active--;
      if (download) this.downloads--;
      const remaining = (this.tenants.get(tenant) ?? 1) - 1;
      if (remaining) this.tenants.set(tenant, remaining);
      else this.tenants.delete(tenant);
    };
    try {
      const value = await operation();
      if (value instanceof Readable) {
        const timer = setTimeout(
          () => value.destroy(new StorageUnavailableException()),
          60000,
        ).unref();
        value.once('close', () => {
          clearTimeout(timer);
          release();
        });
        value.once('end', () => {
          clearTimeout(timer);
          release();
        });
        // Streams can fail before the HTTP consumer attaches its handler.
        value.on('error', () => {
          value.destroy();
        });
      } else release();
      return value;
    } catch {
      release();
      throw new StorageUnavailableException();
    }
  }
  async putObject(key: string, body: Buffer, mime: string, md5: string) {
    return this.transfer(key, async () => {
      const result = await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: mime,
          ContentMD5: md5,
          IfNoneMatch: '*',
          CacheControl: 'private, no-store, max-age=0',
          StorageClass: 'STANDARD',
        }),
        { abortSignal: AbortSignal.timeout(30000) },
      );
      if (!result.ETag || result.ETag.length > 160)
        throw new ServiceUnavailableException();
      return result.ETag;
    });
  }
  async getObject(key: string, etag: string) {
    return this.transfer(
      key,
      async () => {
        const response = await this.s3.send(
          new GetObjectCommand({
            Bucket: this.bucket,
            Key: key,
            IfMatch: etag,
          }),
          { abortSignal: AbortSignal.timeout(60000) },
        );
        if (!(response.Body instanceof Readable))
          throw new ServiceUnavailableException();
        const source = response.Body;
        const stream = Readable.from(
          (async function* () {
            let size = 0;
            try {
              for await (const chunk of source) {
                size += chunk.length;
                if (size > 10_000_000) throw new StorageUnavailableException();
                yield chunk;
              }
            } catch {
              throw new StorageUnavailableException();
            } finally {
              source.destroy();
            }
          })(),
        );
        source.on('error', () =>
          stream.destroy(new StorageUnavailableException()),
        );
        stream.once('close', () => source.destroy());
        return stream;
      },
      true,
    );
  }
  async headObject(key: string) {
    return this.transfer(key, async () => {
      try {
        const result = await this.s3.send(
          new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
          { abortSignal: AbortSignal.timeout(10000) },
        );
        if (result.ContentLength === undefined)
          throw new ServiceUnavailableException();
        return result.ContentLength;
      } catch (e) {
        if (
          e instanceof Error &&
          e.name === 'NotFound' &&
          '$metadata' in e &&
          (e.$metadata as { httpStatusCode?: number }).httpStatusCode === 404
        )
          return null;
        throw e;
      }
    });
  }
  async deleteObject(key: string) {
    return this.transfer(key, async () => {
      await this.s3.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(15000) },
      );
    });
  }
  onModuleDestroy() {
    this.client?.destroy();
  }
}
