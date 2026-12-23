import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { setTimeout as esperar } from 'node:timers/promises';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';
import { rastrearOperacoesDeTeste } from './persistence-lifecycle.js';

describe('ciclo de vida das fixtures em PostgreSQL real', () => {
  let pool: Pool;
  let banco: PrismaClient;

  beforeAll(() => {
    const url = process.env.TEST_MIGRATION_DATABASE_URL;
    if (!url || !new URL(url).pathname.includes('test')) {
      throw new Error('Banco descartável obrigatório.');
    }
    pool = new Pool({ connectionString: url, max: 4 });
    banco = new PrismaClient({ adapter: new PrismaPg(pool) });
  });

  afterAll(async () => {
    await banco?.$disconnect();
    await pool?.end();
  });

  it('evidencia o ciclo entre TRUNCATE e uma transação anterior ainda ativa', async () => {
    const anterior = await pool.connect();
    let limpeza: Promise<unknown> | undefined;
    try {
      await anterior.query('BEGIN');
      await anterior.query('LOCK TABLE public.empresas IN ACCESS SHARE MODE');
      const { rows: [{ pid }] } = await anterior.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      limpeza = limparBancoDePersistencia(banco).then(() => null, (erro: unknown) => erro);
      let travas: Array<{ relname: string; mode: string; granted: boolean }> = [];
      for (let tentativa = 0; tentativa < 100; tentativa++) {
        const resultado = await pool.query<{ relname: string; mode: string; granted: boolean }>(`
          SELECT relname, mode, granted FROM pg_locks l
          JOIN pg_class c ON c.oid = l.relation
          WHERE l.pid IN (SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)))
            AND c.relname IN ('empresas', 'ordens_servico', 'white_label_temas',
              'empresas_modulos', 'empresas_configuracoes_modulares') ORDER BY relname`, [pid]);
        travas = resultado.rows;
        if (travas.some((trava) => trava.relname === 'empresas' && !trava.granted)) break;
        await esperar(5);
      }
      expect(travas).toEqual(expect.arrayContaining([
        { relname: 'white_label_temas', mode: 'AccessExclusiveLock', granted: true },
        { relname: 'ordens_servico', mode: 'AccessExclusiveLock', granted: true },
        { relname: 'empresas_modulos', mode: 'AccessExclusiveLock', granted: true },
        { relname: 'empresas_configuracoes_modulares', mode: 'AccessExclusiveLock', granted: true },
        { relname: 'empresas', mode: 'AccessExclusiveLock', granted: false },
      ]));
      const segundaTrava = anterior.query('LOCK TABLE public.ordens_servico IN ACCESS SHARE MODE')
        .then(() => null, (erro: unknown) => erro)
        .finally(() => anterior.query('ROLLBACK'));
      const resultados = await Promise.all([limpeza, segundaTrava]);
      expect(resultados.filter(Boolean)).toHaveLength(1);
      expect(String(resultados.find(Boolean))).toMatch(/40P01|deadlock detected/);
    } finally {
      await anterior.query('ROLLBACK');
      anterior.release();
      await limpeza;
    }
  });

  it('drena a transação do caso abortado antes de truncar White-label e modularidade', async () => {
    const operacoes = rastrearOperacoesDeTeste();
    const anterior = await pool.connect();
    const abortado = new AbortController();
    const proximo = new AbortController();
    let liberar!: () => void;
    const barreira = new Promise<void>((resolve) => { liberar = resolve; });
    const preparar = vi.fn(() => limparBancoDePersistencia(banco));
    await anterior.query('BEGIN');
    await anterior.query('LOCK TABLE public.empresas IN ACCESS SHARE MODE');
    const pendente = operacoes.acompanhar((async () => {
      await barreira;
      try {
        await anterior.query('LOCK TABLE public.ordens_servico IN ACCESS SHARE MODE');
        abortado.signal.throwIfAborted();
      } finally {
        await anterior.query('ROLLBACK');
      }
    })());
    const falha = expect(pendente).rejects.toThrow();
    abortado.abort();
    const limpeza = operacoes.prepararProximoCaso(proximo.signal, preparar);
    try {
      await esperar(0);
      expect(preparar).not.toHaveBeenCalled();
    } finally {
      liberar();
      await falha;
      await limpeza;
      anterior.release();
    }
    expect(preparar).toHaveBeenCalledOnce();
    const pendentes = await pool.query(`SELECT count(*)::int AS total FROM pg_stat_activity
      WHERE datname = current_database() AND state = 'idle in transaction'`);
    expect(pendentes.rows).toEqual([{ total: 0 }]);
    expect(pool.waitingCount).toBe(0);
  });
});
