import {
  BadRequestException,
  ConflictException,
  GoneException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Prisma,
  type OrdemServicoAnexo,
} from '../../generated/prisma/client.js';
import { AuthorizedTenantTransactionExecutor } from '../../authorization/authorized-transaction-executor.js';
import type { FilialAuthorizationContext } from '../../authorization/authorization-context.js';
import { prismaTransactionOperation } from '../../database/prisma-transaction-executors.js';
import { PrismaAuditRepositoryFactory } from '../../audit/infrastructure/prisma-audit.repository.js';
import { extensoes } from './arquivo.js';
import { ObjectStorage } from '../../infraestrutura/object-storage.js';
import { StorageUnavailableException } from '../../common/errors/storage-unavailable.js';

export type Escopo = {
  context: FilialAuthorizationContext;
  osId: string;
  sessaoHash: string;
};
type Reserva = Pick<
  OrdemServicoAnexo,
  | 'etapa'
  | 'chaveIdempotencia'
  | 'checklistId'
  | 'custodiaId'
  | 'custodiaTerceiroId'
  | 'mimeOriginal'
  | 'mime'
  | 'tamanhoOriginal'
  | 'tamanho'
  | 'shaOriginal'
  | 'sha'
  | 'largura'
  | 'altura'
  | 'compressaoComPerdas'
>;
const finalizados = ['FALHA_UPLOAD', 'EXCLUIDO'];
export function publico(a: OrdemServicoAnexo) {
  return {
    id: a.id,
    etapa: a.etapa,
    estado: a.estado,
    mime: a.mime,
    tamanho: a.tamanho,
    criadoEm: a.criadoEm,
    compressaoComPerdas: a.compressaoComPerdas,
  };
}

@Injectable()
export class AnexosRepository {
  constructor(
    private readonly executor: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
    private readonly storage: ObjectStorage,
  ) {}
  private transaction<T>(
    scope: Escopo,
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    const { context, osId, sessaoHash } = scope;
    return this.executor.write(
      context,
      prismaTransactionOperation(async (tx, modulos) => {
        const identidade = await tx.$queryRaw<
          { usuario_id: string }[]
        >`SELECT usuario_id FROM public.korus_auth_validar(${sessaoHash},false)`;
        if (identidade[0]?.usuario_id !== context.usuarioId)
          throw new UnauthorizedException();
        await modulos.exigirCapacidade('ORDENS_SERVICO');
        const os = await tx.ordemServico.findFirst({
          where: {
            id: osId,
            empresaId: context.empresaId,
            filialId: context.filialId,
          },
          select: { id: true },
        });
        if (!os) throw new NotFoundException();
        if (!this.storage.enabled) throw new StorageUnavailableException();
        return callback(tx);
      }),
    );
  }
  private auditar(
    tx: Prisma.TransactionClient,
    s: Escopo,
    id: string,
    acao: string,
    antes: string | null,
    depois: string,
  ) {
    return this.audit.forTransaction(tx).append({
      ator: { tipo: 'USUARIO', usuarioId: s.context.usuarioId },
      acao,
      entidade: 'OS_ANEXO',
      entidadeId: id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: s.context.empresaId,
      filialId: s.context.filialId,
      antes,
      depois: { osId: s.osId, estado: depois },
    });
  }
  autorizar(s: Escopo) {
    return this.transaction(s, async (tx) => {
      await this.permitirMutacao(tx, s, 'upload');
    });
  }
  private async permitirMutacao(
    tx: Prisma.TransactionClient,
    s: Escopo,
    acao: 'upload' | 'excluir',
  ) {
    const atual = await tx.ordemServico.findUnique({where:{id:s.osId},select:{situacao:true}});
    if (!atual) throw new NotFoundException();
    if (atual.situacao === 'ENCERRADA') {
      if (acao === 'upload') throw new ConflictException();
      if (s.context.perfil !== 'ADMINISTRADOR') throw new ForbiddenException();
      return; // Estado terminal: não depende de permissão de UPDATE da própria OS.
    }
    const rows = await tx.$queryRaw<
      { situacao: string }[]
    >`SELECT situacao FROM ordens_servico WHERE id=${s.osId}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException();
    if (rows[0].situacao === 'ENCERRADA') {
      if (acao === 'upload') throw new ConflictException();
      if (s.context.perfil !== 'ADMINISTRADOR') throw new ForbiddenException();
    }
  }
  listar(s: Escopo) {
    return this.transaction(s, async (tx) =>
      (
        await tx.ordemServicoAnexo.findMany({
          where: { osId: s.osId, estado: { notIn: finalizados } },
          orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }],
        })
      ).map(publico),
    );
  }
  reservar(s: Escopo, dados: Reserva) {
    return this.transaction(s, async (tx) => {
      await this.permitirMutacao(tx, s, 'upload');
      const anterior = await tx.ordemServicoAnexo.findUnique({
        where: {
          osId_chaveIdempotencia: {
            osId: s.osId,
            chaveIdempotencia: dados.chaveIdempotencia,
          },
        },
      });
      if (anterior) {
        if (
          anterior.autorId !== s.context.usuarioId ||
          anterior.shaOriginal !== dados.shaOriginal ||
          anterior.etapa !== dados.etapa ||
          anterior.checklistId !== dados.checklistId ||
          anterior.custodiaId !== dados.custodiaId ||
          anterior.custodiaTerceiroId !== dados.custodiaTerceiroId
        )
          throw new ConflictException();
        if ([...finalizados, 'LIMPANDO_UPLOAD'].includes(anterior.estado))
          throw new GoneException();
        if (!['PENDENTE_UPLOAD', 'ATIVO'].includes(anterior.estado))
          throw new ConflictException();
        return { item: anterior, nova: false };
      }
      const links = {
        osId: s.osId,
        empresaId: s.context.empresaId,
        filialId: s.context.filialId,
      };
      if (
        (dados.checklistId &&
          !(await tx.ordemServicoChecklistItem.count({
            where: { ...links, id: dados.checklistId },
          }))) ||
        (dados.custodiaId &&
          !(await tx.ordemServicoCustodiaEvento.count({
            where: { ...links, id: dados.custodiaId },
          }))) ||
        (dados.custodiaTerceiroId &&
          !(await tx.ordemServicoCustodiaTerceiroEvento.count({
            where: { ...links, id: dados.custodiaTerceiroId },
          })))
      )
        throw new BadRequestException();
      const ocupadas = await tx.ordemServicoAnexo.findMany({
        where: { osId: s.osId, estado: { notIn: finalizados } },
        select: { vaga: true },
      });
      const vaga = Array.from({ length: 15 }, (_, i) => i + 1).find(
        (i) => !ocupadas.some((x) => x.vaga === i),
      );
      if (!vaga) throw new ConflictException();
      const id = randomUUID(),
        objectKey = `${this.storage.keyPrefix ?? ''}tenants/${links.empresaId}/branches/${links.filialId}/service-orders/${s.osId}/attachments/${id}.${extensoes[dados.mime]}`;
      const item = await tx.ordemServicoAnexo.create({
        data: {
          ...links,
          ...dados,
          id,
          objectKey,
          vaga,
          autorId: s.context.usuarioId,
        },
      });
      return { item, nova: true };
    });
  }
  ativar(s: Escopo, id: string, etag: string) {
    return this.transaction(s, async (tx) => {
      await this.permitirMutacao(tx, s, 'upload');
      const where = {
        id,
        osId: s.osId,
        autorId: s.context.usuarioId,
        estado: 'PENDENTE_UPLOAD',
      };
      if (
        !(
          await tx.ordemServicoAnexo.updateMany({
            where,
            data: { estado: 'ATIVO', etag },
          })
        ).count
      )
        throw new ConflictException();
      await this.auditar(
        tx,
        s,
        id,
        'ANEXO_ADICIONADO',
        'PENDENTE_UPLOAD',
        'ATIVO',
      );
      return publico(
        await tx.ordemServicoAnexo.findUniqueOrThrow({ where: { id } }),
      );
    });
  }
  marcarLimpeza(s: Escopo, id: string) {
    return this.transaction(s, (tx) =>
      tx.ordemServicoAnexo.updateMany({
        where: {
          id,
          osId: s.osId,
          autorId: s.context.usuarioId,
          estado: 'PENDENTE_UPLOAD',
        },
        data: { estado: 'LIMPANDO_UPLOAD' },
      }),
    );
  }
  obter(s: Escopo, id: string, acao?: string) {
    return this.transaction(s, async (tx) => {
      const item = await tx.ordemServicoAnexo.findFirst({
        where: { id, osId: s.osId, estado: 'ATIVO' },
      });
      if (!item) throw new NotFoundException();
      if (acao) await this.auditar(tx, s, id, acao, 'ATIVO', 'ATIVO');
      return item;
    });
  }
  excluir(s: Escopo, id: string, justificativa: string) {
    return this.transaction(s, async (tx) => {
      await this.permitirMutacao(tx, s, 'excluir');
      await tx.$queryRaw`SELECT id FROM ordens_servico_anexos WHERE id=${id}::uuid AND os_id=${s.osId}::uuid FOR UPDATE`;
      const item = await tx.ordemServicoAnexo.findFirst({
        where: { id, osId: s.osId },
      });
      if (
        !item ||
        !['ATIVO', 'PENDENTE_EXCLUSAO', 'EXCLUIDO'].includes(item.estado)
      )
        throw new NotFoundException();
      if (item.estado === 'ATIVO') {
        await tx.ordemServicoAnexo.update({
          where: { id },
          data: {
            estado: 'PENDENTE_EXCLUSAO',
            excluidoPor: s.context.usuarioId,
            justificativa,
            revisarEm: new Date(Date.now() + 300000),
          },
        });
        await this.auditar(
          tx,
          s,
          id,
          'ANEXO_EXCLUSAO_SOLICITADA',
          'ATIVO',
          'PENDENTE_EXCLUSAO',
        );
      }
      return item;
    });
  }
  finalizar(s: Escopo, id: string) {
    return this.transaction(s, async (tx) => {
      const changed = await tx.ordemServicoAnexo.updateMany({
        where: {
          id,
          osId: s.osId,
          estado: 'PENDENTE_EXCLUSAO',
          limpezaToken: null,
        },
        data: { estado: 'EXCLUIDO', excluidoEm: new Date() },
      });
      if (changed.count)
        await this.auditar(
          tx,
          s,
          id,
          'ANEXO_EXCLUIDO',
          'PENDENTE_EXCLUSAO',
          'EXCLUIDO',
        );
      return changed.count > 0;
    });
  }
}
