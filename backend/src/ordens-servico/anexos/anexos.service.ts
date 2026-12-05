import { StorageUnavailableException } from '../../common/errors/storage-unavailable.js';
import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { GlobalTransactionExecutor } from '../../database/transaction-executors.js';
import { prismaTransactionOperation } from '../../database/prisma-transaction-executors.js';
import { ObjectStorage } from '../../infraestrutura/object-storage.js';
import { AnexosRepository, type Escopo, publico } from './anexos.repository.js';
import {
  lerMultipart,
  LimiteProcessamento,
  processar,
  sha256,
} from './arquivo.js';

async function remover(storage: ObjectStorage, key: string) {
  await storage.deleteObject(key);
  if ((await storage.headObject(key)) !== null)
    throw new StorageUnavailableException();
}
@Injectable()
export class AnexosService {
  private readonly logger = new Logger(AnexosService.name);
  constructor(
    private readonly repo: AnexosRepository,
    private readonly storage: ObjectStorage,
    private readonly limite: LimiteProcessamento,
  ) {}
  disponivel() {
    if (!this.storage.enabled) throw new StorageUnavailableException();
  }
  listar(s: Escopo) {
    this.disponivel();
    return this.repo.listar(s);
  }
  async enviar(s: Escopo, req: FastifyRequest) {
    this.disponivel();
    await this.repo.autorizar(s);
    return this.limite.receber(s.context.empresaId, async () => {
      const { bytes, mime, ...dados } = await lerMultipart(req);
      const arquivo = await this.limite.executar(
        s.context.empresaId,
        s.context.usuarioId,
        () => processar(bytes, mime),
      );
      const sha = sha256(arquivo.bytes);
      const { item, nova } = await this.repo.reservar(s, {
        ...dados,
        mimeOriginal: mime,
        tamanhoOriginal: bytes.length,
        shaOriginal: sha256(bytes),
        mime: arquivo.mime,
        tamanho: arquivo.bytes.length,
        sha,
        largura: arquivo.largura,
        altura: arquivo.altura,
        compressaoComPerdas: arquivo.compressaoComPerdas,
      });
      if (!nova) return publico(item);
      try {
        const etag = await this.storage.putObject(
          item.objectKey,
          arquivo.bytes,
          arquivo.mime,
          createHash('md5').update(arquivo.bytes).digest('base64'),
        );
        const stream = await this.storage.getObject(item.objectKey, etag);
        const hash = createHash('sha256');
        let size = 0;
        for await (const chunk of stream) {
          size += chunk.length;
          if (size > arquivo.bytes.length)
            throw new StorageUnavailableException();
          hash.update(chunk);
        }
        if (size !== arquivo.bytes.length || hash.digest('hex') !== sha)
          throw new StorageUnavailableException();
        return await this.repo.ativar(s, item.id, etag);
      } catch (error) {
        // A reserva persistida também vence se a sessão ou o banco estiver indisponível.
        await this.repo.marcarLimpeza(s, item.id).catch(() => undefined);
        throw error;
      }
    });
  }
  async abrir(s: Escopo, id: string, download: boolean) {
    this.disponivel();
    const item = await this.repo.obter(s, id);
    if (!download && item.mime === 'application/pdf')
      throw new BadRequestException();
    if (!item.etag) throw new StorageUnavailableException();
    const stream = await this.storage.getObject(item.objectKey, item.etag);
    try {
      await this.repo.obter(s, id, download ? 'ANEXO_DOWNLOAD' : undefined);
      if (!download)
        this.logger.log({
          evento: 'ANEXO_VISUALIZACAO',
          anexoId: id,
          empresaId: s.context.empresaId,
          usuarioId: s.context.usuarioId,
        });
      return { item, stream };
    } catch (error) {
      stream.destroy();
      throw error;
    }
  }
  async excluir(s: Escopo, id: string, justificativa: string) {
    this.disponivel();
    const item = await this.repo.excluir(s, id, justificativa);
    if (item.estado === 'EXCLUIDO') return { estado: 'EXCLUIDO' };
    if (item.estado === 'PENDENTE_EXCLUSAO')
      return { estado: 'PENDENTE_EXCLUSAO' };
    try {
      await remover(this.storage, item.objectKey);
    } catch {
      return { estado: 'PENDENTE_EXCLUSAO' };
    }
    const finalizado = await this.repo.finalizar(s, id);
    return { estado: finalizado ? 'EXCLUIDO' : 'PENDENTE_EXCLUSAO' };
  }
}
@Injectable()
export class ReconciliadorAnexos {
  private timer?: NodeJS.Timeout;
  private executando = false;
  private readonly logger = new Logger(ReconciliadorAnexos.name);
  constructor(
    private readonly global: GlobalTransactionExecutor,
    private readonly storage: ObjectStorage,
  ) {}
  onModuleInit() {
    if (this.storage.enabled)
      this.timer = setInterval(() => void this.executar(), 60000).unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async executar() {
    if (this.executando || !this.storage.enabled) return;
    this.executando = true;
    try {
      const lote = await this.global.execute(
        prismaTransactionOperation(
          (tx) =>
            tx.$queryRaw<
              { id: string; object_key: string; token: string }[]
            >`SELECT * FROM public.korus_anexos_limpeza(${this.storage.keyPrefix ?? ''})`,
        ),
      );
      for (const item of lote) {
        try {
          await remover(this.storage, item.object_key);
          await this.global.execute(
            prismaTransactionOperation(
              (tx) =>
                tx.$executeRaw`SELECT public.korus_anexo_limpo(${item.id}::uuid,${item.token}::uuid)`,
            ),
          );
        } catch {
          this.logger.warn('Limpeza de anexo pendente de nova tentativa.');
        }
      }
    } catch {
      this.logger.warn('Fila de limpeza de anexos indisponível.');
    } finally {
      this.executando = false;
    }
  }
}
