import type { AuditEvent } from '../audit.repository.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaAuditRepositoryFactory } from './prisma-audit.repository.js';

const event = (): AuditEvent => ({
  ator: { tipo: 'USUARIO', usuarioId: 'ator' },
  acao: 'CRIAR_PRODUTO',
  entidade: 'PRODUTO',
  entidadeId: 'produto',
  resultado: 'SUCESSO',
  escopo: 'OPERACIONAL',
  empresaId: 'empresa',
  filialId: 'filial',
  antes: null,
  depois: { nome: 'Sintético', nested: { token: 'remover', valor: 10 } },
});

it('grava um lote na transação recebida, sem leitura, e exclui segredos de todos os eventos', async () => {
  const createMany = vi.fn().mockResolvedValue({ count: 2 });
  const tx = {
    eventoAuditoria: { createMany },
  } as unknown as Prisma.TransactionClient;
  const tecnico: AuditEvent = {
    ...event(),
    ator: { tipo: 'SISTEMA', identificadorTecnico: 'teste' },
  };
  await new PrismaAuditRepositoryFactory().appendMany(tx, [event(), tecnico]);
  expect(createMany).toHaveBeenCalledTimes(1);
  expect(createMany.mock.calls[0]![0]).toEqual({
    data: [
      expect.objectContaining({
        atorTipo: 'USUARIO',
        atorUsuarioId: 'ator',
        atorIdentificadorTecnico: null,
        antes: Prisma.DbNull,
        depois: { nome: 'Sintético', nested: { valor: 10 } },
      }),
      expect.objectContaining({
        atorTipo: 'SISTEMA',
        atorUsuarioId: null,
        atorIdentificadorTecnico: 'teste',
        antes: Prisma.DbNull,
        depois: { nome: 'Sintético', nested: { valor: 10 } },
      }),
    ],
  });
});

it('propaga a falha do lote para permitir rollback da mutação', async () => {
  const failure = new Error('falha sintética');
  const tx = {
    eventoAuditoria: { createMany: vi.fn().mockRejectedValue(failure) },
  } as unknown as Prisma.TransactionClient;
  await expect(
    new PrismaAuditRepositoryFactory().appendMany(tx, [event()]),
  ).rejects.toBe(failure);
});

it('não faz consulta para lote vazio e preserva o append individual', async () => {
  const createMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    eventoAuditoria: { createMany },
  } as unknown as Prisma.TransactionClient;
  const factory = new PrismaAuditRepositoryFactory();
  await factory.appendMany(tx, []);
  expect(createMany).not.toHaveBeenCalled();
  await factory.forTransaction(tx).append(event());
  expect(createMany).toHaveBeenCalledTimes(1);
});
