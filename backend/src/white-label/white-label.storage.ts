import {
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { StorageUnavailableException } from '../common/errors/storage-unavailable.js';
import type { RegistroMidia } from './white-label.repository.js';

export abstract class WhiteLabelStorage {
  abstract readonly configurado: boolean;
  abstract gravar(midia: RegistroMidia, dados: Buffer): Promise<string>;
  abstract verificar(midia: RegistroMidia): Promise<void>;
  abstract ler(midia: RegistroMidia): Promise<Readable>;
  abstract remover(chave: string): Promise<void>;
}

@Injectable()
export class R2WhiteLabelStorage extends WhiteLabelStorage implements OnModuleDestroy {
  private client?: S3Client;
  private readonly bucket = process.env.WHITE_LABEL_R2_BUCKET;
  private ativos = 0;

  get configurado() {
    return Boolean(this.bucket && process.env.WHITE_LABEL_R2_ENDPOINT &&
      process.env.WHITE_LABEL_R2_ACCESS_KEY_ID && process.env.WHITE_LABEL_R2_SECRET_ACCESS_KEY);
  }

  private cliente() {
    if (this.client) return this.client;
    const endpoint = process.env.WHITE_LABEL_R2_ENDPOINT;
    const accessKeyId = process.env.WHITE_LABEL_R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.WHITE_LABEL_R2_SECRET_ACCESS_KEY;
    if (
      !endpoint || !/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(endpoint) ||
      !this.bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(this.bucket) ||
      this.bucket === process.env.OS_STORAGE_BUCKET || !accessKeyId || !secretAccessKey ||
      accessKeyId === process.env.OS_STORAGE_ACCESS_KEY_ID
    ) throw new StorageUnavailableException();
    this.client = new S3Client({
      endpoint,
      region: 'auto',
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      maxAttempts: 1,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      requestHandler: { connectionTimeout: 3_000, socketTimeout: 12_000 },
    });
    return this.client;
  }

  private async operar<T>(operacao: (s3: S3Client) => Promise<T>): Promise<T> {
    if (this.ativos >= 4) throw new StorageUnavailableException();
    this.ativos++;
    try {
      return await operacao(this.cliente());
    } catch {
      throw new StorageUnavailableException();
    } finally {
      this.ativos--;
    }
  }

  async gravar(midia: RegistroMidia, dados: Buffer) {
    return this.operar(async (s3) => {
      const r = await s3.send(new PutObjectCommand({
        Bucket: this.bucket, Key: midia.chaveObjeto, Body: dados, ContentType: midia.mime,
        ContentMD5: createHash('md5').update(dados).digest('base64'),
        IfNoneMatch: '*', CacheControl: 'private, no-store',
      }), { abortSignal: AbortSignal.timeout(15_000) });
      if (!r.ETag || r.ETag.length > 160) throw new StorageUnavailableException();
      return r.ETag;
    });
  }

  async verificar(midia: RegistroMidia) {
    if (!midia.etag) throw new StorageUnavailableException();
    await this.operar(async (s3) => {
      const r = await s3.send(new HeadObjectCommand({
        Bucket: this.bucket, Key: midia.chaveObjeto, IfMatch: midia.etag!,
      }), { abortSignal: AbortSignal.timeout(10_000) });
      if (r.ContentLength !== midia.tamanho || r.ContentType !== midia.mime) {
        throw new StorageUnavailableException();
      }
    });
  }

  async ler(midia: RegistroMidia) {
    if (!midia.etag) throw new StorageUnavailableException();
    const bytes = await this.operar(async (s3) => {
      const r = await s3.send(new GetObjectCommand({
        Bucket: this.bucket, Key: midia.chaveObjeto, IfMatch: midia.etag!,
      }), { abortSignal: AbortSignal.timeout(12_000) });
      if (!(r.Body instanceof Readable) || r.ContentLength !== midia.tamanho || r.ContentType !== midia.mime) {
        if (r.Body instanceof Readable) r.Body.destroy();
        throw new StorageUnavailableException();
      }
      const chunks: Buffer[] = [];
      let total = 0;
      try {
        for await (const value of r.Body as AsyncIterable<Buffer>) {
          total += value.length;
          if (total > midia.tamanho) throw new StorageUnavailableException();
          chunks.push(value);
        }
      } finally {
        r.Body.destroy();
      }
      if (total !== midia.tamanho) throw new StorageUnavailableException();
      return Buffer.concat(chunks, total);
    });
    return Readable.from([bytes]);
  }

  async remover(chave: string) {
    await this.operar(async (s3) => {
      await s3.send(new DeleteObjectCommand({
        Bucket: this.bucket, Key: chave,
      }), { abortSignal: AbortSignal.timeout(12_000) });
      try {
        await s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: chave }), {
          abortSignal: AbortSignal.timeout(10_000),
        });
      } catch (erro) {
        if (erro instanceof Error && erro.name === 'NotFound') return;
        throw erro;
      }
      throw new StorageUnavailableException();
    });
  }

  onModuleDestroy() {
    this.client?.destroy();
  }
}
