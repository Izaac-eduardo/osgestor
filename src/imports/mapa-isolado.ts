import { fork } from 'node:child_process';
import { join } from 'node:path';
import type { MapaRow } from './mapa-equipamentos.js';

let active = false;
export async function parseMapaIsolado(buffer: Buffer, options: { workerPath?: string; timeoutMs?: number; heapMb?: number } = {}): Promise<MapaRow[]> {
  if (active) throw new Error('Já existe uma análise de mapa em andamento. Aguarde e tente novamente.');
  active = true;
  try {
    return await new Promise<MapaRow[]>((resolve, reject) => {
      const source = __filename.endsWith('.ts');
      const child = fork(options.workerPath ?? join(__dirname, source ? 'mapa-worker.ts' : 'mapa-worker.js'), [], {
        execArgv: source ? [`--max-old-space-size=${options.heapMb ?? 192}`, '--import', 'tsx'] : [`--max-old-space-size=${options.heapMb ?? 192}`],
        serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      let done = false;
      const finish = (error?: Error, rows?: MapaRow[]) => {
        if (done) return;
        done = true; clearTimeout(timer);
        if (child.connected) child.disconnect();
        if (error) reject(error); else resolve(rows!);
      };
      const timer = setTimeout(() => { child.kill(); finish(new Error('A análise excedeu o tempo permitido. Verifique a planilha e tente novamente.')); }, options.timeoutMs ?? 30000);
      child.once('error', () => finish(new Error('Não foi possível iniciar a análise isolada do mapa.')));
      child.once('exit', () => finish(new Error('A análise foi interrompida por limite de recursos ou arquivo incompatível.')));
      child.once('message', (message: { error?: string; rows?: MapaRow[] }) => {
        if (message.error) finish(new Error(message.error));
        else if (!Array.isArray(message.rows)) finish(new Error('Resposta inválida da análise do mapa.'));
        else finish(undefined, message.rows);
      });
      child.send({ buffer }, error => { if (error) finish(new Error('Não foi possível enviar o arquivo para análise.')); });
    });
  } finally { active = false; }
}
