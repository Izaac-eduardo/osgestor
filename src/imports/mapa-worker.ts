import { parseMapaEquipamentos } from './mapa-equipamentos.js';

process.once('message', (message: { buffer?: Buffer }) => {
  try {
    if (!Buffer.isBuffer(message.buffer)) throw new Error('Arquivo inválido.');
    process.send?.({ rows: parseMapaEquipamentos(message.buffer) }, () => process.exit(0));
  } catch (error) {
    process.send?.({ error: error instanceof Error ? error.message : 'Arquivo incompatível.' }, () => process.exit(0));
  }
});
