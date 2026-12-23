import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { parseMapaIsolado } from '../src/imports/mapa-isolado.js';
import { app } from '../src/app.js';

test('falhas do processo isolado retornam erro e deixam health disponível', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const port = (server.address() as {port:number}).port;
  const workerPath = join(process.cwd(), 'test', 'support', 'mapa-worker-falhas.cjs');
  try {
    for (const [mode, pattern] of [[1, /tempo permitido/], [2, /interrompida/], [3, /interrompida/]] as const) {
      const pending = assert.rejects(() => parseMapaIsolado(Buffer.from([mode]), {workerPath, timeoutMs: mode===1?300:15000, heapMb:32}), pattern);
      assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status,200);
      await pending;
      assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status,200);
    }
    await assert.rejects(() => parseMapaIsolado(Buffer.from('arquivo inválido')), /incompatível|planilha|arquivo/i);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
