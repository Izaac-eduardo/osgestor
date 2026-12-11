import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import type { Server } from 'node:http';
import { app } from '../src/app.js';
import { pool } from '../src/config/database.js';
import { authenticateHttpFixture, httpHeaders } from './helpers/http-auth.js';

const suffix = randomUUID();
const previewToken = suffix.replaceAll('-', '').padEnd(64, '0').slice(0, 64);
let server: Server;
let auth: Awaited<ReturnType<typeof authenticateHttpFixture>>;
let importId: string;

test('GET /contabilidade/importacoes/historico/:id aceita legado e prévia e preserva validação e acesso', async () => {
  server = app.listen(0);
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  auth = await authenticateHttpFixture(base);

  importId = (await pool.query<{ id: string }>(
    `INSERT INTO importacoes_contabeis(arquivo_nome,hash_arquivo,tamanho_bytes,periodo_inicio,periodo_fim)
     VALUES($1,$2,1,'2026-11-01','2026-11-30') RETURNING id`,
    [`history-http-${suffix}.xlsx`, suffix.replaceAll('-', '').padEnd(64, '1').slice(0, 64)],
  )).rows[0]!.id;
  await pool.query(
    `INSERT INTO lancamentos_contabeis(importacao_id,fingerprint,planilha_original,linha_original,dados_originais,data_conta,valor_total,categoria_contabil,classificacao,identificacao_frota)
     VALUES($1,$2,'Relatorio',2,'{}','2026-11-05',123.45,'CUSTO TESTE','PECAS_EXTERNAS','MANUAL')`,
    [importId, suffix.replaceAll('-', '').padEnd(64, '2').slice(0, 64)],
  );
  await pool.query(
    `INSERT INTO previas_contabeis(token,arquivo_nome,arquivo_original,hash_arquivo,hash_lancamentos,previa,status)
     VALUES($1,$2,decode('YXJxdWl2bw==','base64'),$3,$4,$5::jsonb,'CONFIRMADA')`,
    [previewToken, `history-http-${suffix}.xlsx`, previewToken, previewToken, JSON.stringify({ periodo: { inicio: '2026-11-01', fim: '2026-11-30' }, total: 0, itens: [] })],
  );

  const get = (path: string, cookie = auth.cookie) => fetch(`${base}${path}`, { headers: httpHeaders(cookie) });
  assert.equal((await fetch(`${base}/contabilidade/importacoes/historico/${importId}`)).status, 401);
  const oldResponse = await get(`/contabilidade/importacoes/historico/${importId}`);
  assert.equal(oldResponse.status, 200);
  assert.equal((await oldResponse.json()).tipo, 'IMPORTACAO');
  const previewResponse = await get(`/contabilidade/importacoes/historico/${previewToken}`);
  assert.equal(previewResponse.status, 200);
  assert.equal((await previewResponse.json()).tipo, 'PREVIA');
  const invalid = await get('/contabilidade/importacoes/historico/not-an-id');
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).message, 'id histórico inválido.');
  assert.equal((await get(`/contabilidade/importacoes/historico/${randomUUID()}`)).status, 404);
});

after(async () => {
  await auth?.cleanup();
  if (importId) {
    await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=$1', [importId]);
    await pool.query('DELETE FROM importacoes_contabeis WHERE id=$1', [importId]);
  }
  await pool.query('DELETE FROM previas_contabeis WHERE token=$1', [previewToken]);
  await new Promise<void>(resolve => server?.close(() => resolve()));
  await pool.end();
});
