import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import { getContabilidadeHistory, listContabilidadeHistory } from '../src/services/contabilidade-import.service.js';
import { pool } from '../src/config/database.js';

const prefix = `history-hotfix-${randomUUID()}`;
const hash = (seed: string) => seed.replaceAll('-', '').padEnd(64, '0').slice(0, 64);
const tokens: string[] = [];
const importIds: string[] = [];

async function oldImport(name: string, period = true): Promise<string> {
  const id = (await pool.query<{ id: string }>(
    `INSERT INTO importacoes_contabeis(arquivo_nome,hash_arquivo,tamanho_bytes,periodo_inicio,periodo_fim)
     VALUES($1,$2,1,$3,$4) RETURNING id`,
    [name, hash(name), period ? '2026-11-01' : null, period ? '2026-11-30' : null],
  )).rows[0]!.id;
  importIds.push(id);
  await pool.query(
    `INSERT INTO lancamentos_contabeis(importacao_id,fingerprint,planilha_original,linha_original,dados_originais,data_conta,valor_total,categoria_contabil,classificacao,identificacao_frota)
     VALUES($1,$2,'Relatorio',2,'{}','2026-11-05',123.45,'CUSTO TESTE','PECAS_EXTERNAS','MANUAL')`,
    [id, hash(`${name}-item`)],
  );
  return id;
}

async function preview(token: string, status: string, value: Record<string, unknown>, result: Record<string, unknown> | null = null): Promise<void> {
  tokens.push(token);
  await pool.query(
    `INSERT INTO previas_contabeis(token,arquivo_nome,arquivo_original,hash_arquivo,hash_lancamentos,previa,resultado,status)
     VALUES($1,$2,decode('YXJxdWl2bw==','base64'),$3,$4,$5::jsonb,$6::jsonb,$7)`,
    [token, `${token}.xlsx`, hash(token), hash(`${token}-rows`), JSON.stringify(value), result ? JSON.stringify(result) : null, status],
  );
}

test('histórico contábil unifica legado e prévias, deduplica pelo vínculo e preserva tentativas por hash', async () => {
  const archived = (token: string, importacao_id?: string) => ({
    periodo: { inicio: '2026-11-01', fim: '2026-11-30' }, total: 1,
    itens: [{ valor_total: 10, situacao_importacao: importacao_id ? 'IMPORTADO' : 'DESCONSIDERADO' }],
    progresso: importacao_id ? { importados: 1, pendentes: 0, desconsiderados: 0, valor_importado: '10.00', valor_pronto: '10.00' } : { importados: 0, pendentes: 0, desconsiderados: 1, valor_importado: '0.00', valor_pronto: '0.00' },
    ...(importacao_id ? { importacao_id } : {}), token,
  });
  let legacy = await oldImport(`${prefix}-legacy.xlsx`);
  let history = await listContabilidadeHistory() as Array<Record<string, any>>;
  assert.deepEqual(history.filter(row => String(row.arquivo_nome).startsWith(prefix)).map(row => row.id), [legacy]);
  await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=$1', [legacy]);
  await pool.query('DELETE FROM importacoes_contabeis WHERE id=$1', [legacy]);
  importIds.splice(importIds.indexOf(legacy), 1);

  const previewOnlyToken = `${prefix}-preview-only.xlsx`;
  await preview(previewOnlyToken, 'CONFIRMADA', archived(previewOnlyToken));
  history = await listContabilidadeHistory() as Array<Record<string, any>>;
  assert.deepEqual(history.filter(row => String(row.arquivo_nome).startsWith(prefix)).map(row => row.id), [previewOnlyToken]);

  legacy = await oldImport(`${prefix}-legacy.xlsx`);
  const linkedResult = await oldImport(`${prefix}-linked.xlsx`);
  const linkedResultToken = `${prefix}-linked-result`;
  const linkedPreviewToken = `${prefix}-linked-previa`;
  const sameHashA = `${prefix}-same-hash-a`;
  const sameHashB = `${prefix}-same-hash-b`;
  await preview(`${prefix}-new.xlsx`, 'CONFIRMADA', archived(`${prefix}-new`));
  await preview(`${prefix}-free.xlsx`, 'CONFIRMADA', archived(`${prefix}-free`));
  await preview(linkedResultToken, 'CONFIRMADA', archived(linkedResultToken), { id: linkedResult });
  await preview(linkedPreviewToken, 'CONFIRMADA', archived(linkedPreviewToken, linkedResult));
  await preview(sameHashA, 'CONFIRMADA', archived(sameHashA));
  await preview(sameHashB, 'CONFIRMADA', archived(sameHashB));
  await pool.query('UPDATE previas_contabeis SET hash_arquivo=$2 WHERE token=$1', [sameHashB, hash(sameHashA)]);

  history = await listContabilidadeHistory() as Array<Record<string, any>>;
  const ids = history.map(row => row.id);
  assert.ok(ids.includes(legacy));
  assert.ok(ids.includes(`${prefix}-new.xlsx`));
  assert.ok(!ids.includes(linkedResultToken));
  assert.ok(!ids.includes(linkedPreviewToken));
  assert.equal(history.filter(row => row.id === sameHashA || row.id === sameHashB).length, 2);
  assert.equal(history.find(row => row.id === `${prefix}-free.xlsx`)?.status_label, 'ENCERRADA_SEM_CUSTO');

  const legacyDetail = await getContabilidadeHistory(legacy);
  assert.equal(legacyDetail.tipo, 'IMPORTACAO');
  assert.deepEqual(legacyDetail.periodo, { inicio: '2026-11-01', fim: '2026-11-30' });
  assert.equal(legacyDetail.total, 1);
  assert.equal(legacyDetail.valor_importado, '123.45');
  assert.equal(legacyDetail.valor_sem_custo, '0.00');
  assert.equal((legacyDetail.itens as unknown[]).length, 1);
});

test('prévia parcial em andamento continua fora do histórico encerrado e sem mutação', async () => {
  const token = `${prefix}-partial`;
  await preview(token, 'PARCIALMENTE_IMPORTADA', { periodo: { inicio: '2026-11-01', fim: '2026-11-30' }, total: 1, itens: [], progresso: { importados: 1, pendentes: 1, desconsiderados: 0 } });
  const history = await listContabilidadeHistory() as Array<Record<string, any>>;
  assert.equal(history.some(row => row.id === token), false);
  assert.equal((await pool.query<{ status: string }>('SELECT status FROM previas_contabeis WHERE token=$1', [token])).rows[0]!.status, 'PARCIALMENTE_IMPORTADA');
});

after(async () => {
  if (importIds.length) {
    await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=ANY($1::uuid[])', [importIds]);
    await pool.query('DELETE FROM importacoes_contabeis WHERE id=ANY($1::uuid[])', [importIds]);
  }
  if (tokens.length) await pool.query('DELETE FROM previas_contabeis WHERE token=ANY($1::text[])', [tokens]);
  await pool.end();
});
