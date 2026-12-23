import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { pool } from '../src/config/database.js';
import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import { getContabilidadeHistory } from '../src/services/contabilidade-import.service.js';

test('historical accounting detail projects work code and name without inventing a link', async () => {
  assert.equal((await pool.query('SELECT current_database() db')).rows[0].db, getTestDatabaseName());
  const suffix = randomUUID();
  const work = (await pool.query('INSERT INTO obras(codigo,nome,status) VALUES($1,$2,\'ATIVA\') RETURNING id', [`HIST-${suffix}`, 'Work history fixture'])).rows[0].id;
  const importId = (await pool.query('INSERT INTO importacoes_contabeis(arquivo_nome,hash_arquivo,tamanho_bytes,periodo_inicio,periodo_fim) VALUES($1,$2,1,\'2026-11-01\',\'2026-11-30\') RETURNING id', [`history-work-${suffix}.xlsx`, suffix.replaceAll('-', '').padEnd(64, '0').slice(0, 64)])).rows[0].id;
  await pool.query("INSERT INTO lancamentos_contabeis(importacao_id,fingerprint,planilha_original,linha_original,dados_originais,data_conta,valor_total,categoria_contabil,classificacao,identificacao_frota,obra_id) VALUES($1,$2,'Relatorio',2,'{}','2026-11-05',10,'CUSTO TESTE','PECAS_EXTERNAS','MANUAL',$3)", [importId, `${suffix}-fingerprint`, work]);
  try {
    const detail = await getContabilidadeHistory(importId);
    const item = (detail.itens as Array<Record<string, unknown>>)[0]!;
    assert.equal(item.obra_id, work);
    assert.equal(item.obra_codigo, `HIST-${suffix}`);
    assert.equal(item.obra_nome, 'Work history fixture');
  } finally {
    await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=$1', [importId]);
    await pool.query('DELETE FROM importacoes_contabeis WHERE id=$1', [importId]);
    await pool.query('DELETE FROM obras WHERE id=$1', [work]);
  }
});
