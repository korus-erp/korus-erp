const JSON_BODY_LIMIT_BYTES = 65_536;

export async function readJsonBody(
  request: Request,
  timeoutMs: number,
  limitBytes = JSON_BODY_LIMIT_BYTES,
): Promise<unknown | null> {
  if (!request.body) return null;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    return null;
  }
  let size = 0;
  let completed = false;
  let emptyChunks = 0;
  const chunks: Uint8Array[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), timeout]);
      if (next === null) return null;
      if (next.done) {
        completed = true;
        break;
      }
      if (!next.value.byteLength) {
        if (++emptyChunks > 16) return null;
        continue;
      }
      emptyChunks = 0;
      size += next.value.byteLength;
      if (size > limitBytes) return null;
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}
