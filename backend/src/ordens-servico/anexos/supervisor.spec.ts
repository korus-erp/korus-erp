import { EventEmitter } from 'node:events';
import { fork } from 'node:child_process';
import { processar } from './arquivo.js';

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  fork: vi.fn(),
}));

it('só resolve após o fechamento do filho, inclusive após SIGKILL por timeout', async () => {
  vi.useFakeTimers();
  try {
    for (const timeout of [false, true]) {
      const child = Object.assign(new EventEmitter(), {
        kill: vi.fn(),
        send: vi.fn(),
      });
      vi.mocked(fork).mockReturnValue(
        child as unknown as ReturnType<typeof fork>,
      );
      let settled = false;
      const result = processar(Buffer.from('x'), 'image/png').then(
        () => {
          settled = true;
          return 'ok';
        },
        () => {
          settled = true;
          return 'error';
        },
      );
      if (timeout) await vi.advanceTimersByTimeAsync(45000);
      else
        child.emit('message', {
          ok: true,
          bytes: Buffer.from('x'),
          mime: 'image/png',
          largura: 1,
          altura: 1,
          compressaoComPerdas: false,
        });
      await Promise.resolve();
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
      expect(settled).toBe(false);
      child.emit('close');
      expect(await result).toBe(timeout ? 'error' : 'ok');
    }
  } finally {
    vi.useRealTimers();
  }
});
