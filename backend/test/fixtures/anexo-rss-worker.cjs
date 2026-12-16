const { readFileSync } = require('node:fs');
process.channel.ref();
if (process.argv[2] !== 'pico') process.send({ tipo: 'INICIADO' });
process.once('message', () => {
  const chunks = [];
  global.retained = chunks;
  function allocate() {
    chunks.push(Buffer.alloc(8 * 1024 * 1024, 1));
    const status = readFileSync('/proc/self/status', 'utf8');
    const rss = Number(status.match(/^VmRSS:\s+(\d+)/m)[1]) * 1024;
    if (rss <= 384 * 1024 * 1024) {
      setImmediate(allocate);
      return;
    }
    if (process.argv[2] !== 'pico') return; // Keep the real excess resident.
    chunks.length = 0;
    global.retained = undefined;
    global.gc();
    const after = readFileSync('/proc/self/status', 'utf8');
    const peak = Number(after.match(/^VmHWM:\s+(\d+)/m)[1]) * 1024;
    process.send({ tipo: 'INICIADO' });
    process.send({ ok: true, picoRssBytes: peak });
  }
  allocate();
});
