import {
  BadRequestException,
  HttpException,
  Injectable,
  PayloadTooLargeException,
  RequestTimeoutException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { fork, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { FastifyRequest } from 'fastify';
import { isValidUuid } from '../../database/transaction-executors.js';

export const MAX_BYTES = 10_000_000;
export const MAX_HTTP = MAX_BYTES + 16384;
export const limites = {
  fileSize: MAX_BYTES + 1,
  files: 1,
  fields: 6,
  parts: 7,
  fieldSize: 90,
  fieldNameSize: 32,
  headerPairs: 24,
};
export const extensoes: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};
const etapas = ['RECEPCAO', 'DIAGNOSTICO', 'TERCEIRIZACAO', 'ENTREGA'];
export interface Processado {
  bytes: Buffer;
  mime: string;
  largura: number | null;
  altura: number | null;
  compressaoComPerdas: boolean;
}

function picoRssLinux(status: string): number {
  const peak = status.match(/^VmHWM:\s+(\d+)/m);
  if (!peak) throw new Error('RSS do worker indisponível');
  return Number(peak[1]) * 1024;
}

export function processar(
  bytes: Buffer,
  mime: string,
  observarRecursos?: (picoRssBytes: number) => void,
): Promise<Processado> {
  return new Promise((resolve, reject) => {
    const child = fork(
      fileURLToPath(new URL('./processar.cjs', import.meta.url)),
      [],
      {
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          VIPS_CONCURRENCY: '1',
        },
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        execArgv: ['--max-old-space-size=192'],
        windowsHide: true,
      },
    );
    let outcome: (() => void) | undefined;
    // V8's heap limit does not cover libvips or WASM. Supervise native RSS too.
    // This sampled guard complements (and does not replace) the deployment cgroup limit.
    const nativeLimit = 384 * 1024 * 1024;
    const monitor =
      process.platform === 'win32' && child.pid
        ? spawn(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `$ErrorActionPreference='Stop'; while ($true) { try { $worker=Get-Process -Id ${child.pid}; if ($worker.WorkingSet64 -gt ${nativeLimit}) { [Console]::WriteLine('LIMIT'); break }; Start-Sleep -Milliseconds 100 } catch { break } }`,
            ],
            { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
          )
        : undefined;
    monitor?.stdout.on('data', () =>
      finish(() => reject(new UnprocessableEntityException())),
    );
    monitor?.on('error', () => finish(() => reject(new BadRequestException())));
    let checking = false;
    let rssTimer: ReturnType<typeof setInterval> | undefined;
    function monitorarRss() {
      if (process.platform !== 'linux' || rssTimer || outcome) return;
      // A pre-exec sample can still see the forked parent's address space.
      rssTimer = setInterval(() => {
        if (checking || outcome) return;
        checking = true;
        void readFile(`/proc/${child.pid}/status`, 'utf8')
          .then((status) => {
            const rss = picoRssLinux(status);
            if (rss > nativeLimit)
              finish(() => reject(new UnprocessableEntityException()));
          })
          .catch(() => finish(() => reject(new BadRequestException())))
          .finally(() => {
            checking = false;
          });
      }, 100);
    }
    const timer = setTimeout(
      () => finish(() => reject(new RequestTimeoutException())),
      45000,
    );
    function finish(done: () => void) {
      if (outcome) return;
      outcome = done;
      clearTimeout(timer);
      clearInterval(rssTimer);
      monitor?.kill();
      child.removeAllListeners('message');
      child.kill('SIGKILL');
    }
    child.once('error', () => finish(() => reject(new BadRequestException())));
    child.once('close', () => {
      clearTimeout(timer);
      clearInterval(rssTimer);
      monitor?.kill();
      if (outcome) outcome();
      else reject(new BadRequestException());
    });
    child.on(
      'message',
      (
        m: Processado & {
          tipo?: string;
          ok: boolean;
          reason?: string;
          picoRssBytes?: number;
        },
      ) => {
        if (m.tipo === 'INICIADO') {
          monitorarRss();
          return;
        }
        if (process.platform === 'linux' && child.pid) {
          try {
            // Include native peaks during serialization of the IPC result too.
            const peak = picoRssLinux(
              readFileSync(`/proc/${child.pid}/status`, 'utf8'),
            );
            m.picoRssBytes = Math.max(peak, m.picoRssBytes ?? 0);
          } catch {
            finish(() => reject(new BadRequestException()));
            return;
          }
        }
        finish(() => {
          if (m.picoRssBytes !== undefined) observarRecursos?.(m.picoRssBytes);
          if ((m.picoRssBytes ?? 0) > nativeLimit) {
            reject(new UnprocessableEntityException());
            return;
          }
          if (m.ok)
            resolve({
              bytes: m.bytes,
              mime: m.mime,
              largura: m.largura,
              altura: m.altura,
              compressaoComPerdas: m.compressaoComPerdas,
            });
          else
            reject(
              m.reason === 'SEM_REPRESENTACAO'
                ? new UnprocessableEntityException()
                : new BadRequestException(),
            );
        });
      },
    );
    child.send({ bytes, mime }, (error) => {
      if (error) finish(() => reject(new BadRequestException()));
    });
  });
}
export const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
export async function lerMultipart(req: FastifyRequest) {
  if (!req.isMultipart()) throw new BadRequestException();
  const length = req.headers['content-length'];
  if (!length || !/^\d+$/.test(length))
    throw new HttpException('Comprimento obrigatório', 411);
  if (Number(length) > MAX_HTTP) throw new PayloadTooLargeException();
  const fields = new Map<string, string>();
  let bytes: Buffer | undefined,
    mime = '';
  const timeout = setTimeout(() => req.raw.destroy(), 30000);
  try {
    for await (const part of req.parts({
      limits: limites,
      preservePath: true,
    })) {
      if (part.type === 'file') {
        const ext = part.filename.split('.').at(-1)?.toLowerCase();
        if (
          bytes ||
          part.fieldname !== 'arquivo' ||
          !Object.hasOwn(extensoes, part.mimetype) ||
          !part.filename.includes('.') ||
          part.filename.includes('/') ||
          part.filename.includes('\\') ||
          /\p{Cc}/u.test(part.filename) ||
          (ext === 'jpeg' ? 'jpg' : ext) !== extensoes[part.mimetype]
        )
          throw new BadRequestException();
        mime = part.mimetype;
        bytes = await part.toBuffer();
        if (part.file.truncated || bytes.length > MAX_BYTES)
          throw new PayloadTooLargeException();
      } else {
        if (
          ![
            'etapa',
            'chaveIdempotencia',
            'checklistId',
            'custodiaId',
            'custodiaTerceiroId',
          ].includes(part.fieldname) ||
          fields.has(part.fieldname) ||
          part.fieldnameTruncated ||
          part.valueTruncated ||
          typeof part.value !== 'string'
        )
          throw new BadRequestException();
        fields.set(part.fieldname, part.value);
      }
    }
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'FST_REQ_FILE_TOO_LARGE'
    )
      throw new PayloadTooLargeException();
    throw new BadRequestException();
  } finally {
    clearTimeout(timeout);
  }
  const etapa = fields.get('etapa'),
    chaveIdempotencia = fields.get('chaveIdempotencia');
  if (
    !bytes?.length ||
    !etapa ||
    !etapas.includes(etapa) ||
    !chaveIdempotencia ||
    [...fields].some(([k, v]) => k !== 'etapa' && !isValidUuid(v)) ||
    (fields.has('custodiaId') && fields.has('custodiaTerceiroId'))
  )
    throw new BadRequestException();
  return {
    bytes,
    mime,
    etapa,
    chaveIdempotencia,
    checklistId: fields.get('checklistId') ?? null,
    custodiaId: fields.get('custodiaId') ?? null,
    custodiaTerceiroId: fields.get('custodiaTerceiroId') ?? null,
  };
}

@Injectable()
export class LimiteProcessamento {
  private ocupados = new Set<string>();
  private processando = false;
  private espera: { empresa: string; iniciar: () => void }[] = [];
  private recebendo = new Set<string>();
  async receber<T>(empresa: string, operacao: () => Promise<T>) {
    // Inclui a vida dos buffers: no máximo quatro entradas/resultados em memória.
    if (this.recebendo.size >= 4 || this.recebendo.has(empresa))
      throw new HttpException('Recebimento ocupado', 429);
    this.recebendo.add(empresa);
    try {
      return await operacao();
    } finally {
      this.recebendo.delete(empresa);
    }
  }
  private readonly janelas = new Map<
    string,
    { inicio: number; total: number }
  >();
  async executar<T>(
    empresa: string,
    usuario: string,
    operacao: () => Promise<T>,
  ) {
    const now = Date.now();
    for (const [key, value] of this.janelas)
      if (now - value.inicio >= 60000) this.janelas.delete(key);
    if (this.ocupados.size >= 4 || this.ocupados.has(empresa))
      throw new HttpException('Processamento ocupado', 429);
    const counters = [
      [empresa, 30],
      [usuario, 10],
    ] as const;
    for (const [key, max] of counters)
      if ((this.janelas.get(key)?.total ?? 0) >= max)
        throw new HttpException('Limite por minuto', 429);
    for (const [key] of counters) {
      const value = this.janelas.get(key) ?? { inicio: now, total: 0 };
      value.total++;
      this.janelas.set(key, value);
    }
    this.ocupados.add(empresa);
    if (this.processando) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.espera = this.espera.filter((item) => item.empresa !== empresa);
          this.ocupados.delete(empresa);
          reject(new HttpException('Processamento ocupado', 429));
        }, 10000);
        this.espera.push({
          empresa,
          iniciar: () => {
            clearTimeout(timer);
            resolve();
          },
        });
      });
    }
    this.processando = true;
    try {
      return await operacao();
    } finally {
      this.ocupados.delete(empresa);
      const proximo = this.espera.shift();
      if (proximo) proximo.iniciar();
      else this.processando = false;
    }
  }
}
