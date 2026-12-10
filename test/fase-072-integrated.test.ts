import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import { pool } from '../src/config/database.js';
import { resolve } from '../src/controllers/importacoes-os.controller.js';
import type { ParsedOs } from '../src/imports/poli-os.js';

assert.equal(process.env.DB_NAME, getTestDatabaseName(), 'este teste exige o banco descartável do runner test:backend');

const responseOf = () => {
  const output = { statusCode: 200, body: undefined as unknown, status(code: number) { output.statusCode = code; return output; }, json(value: unknown) { output.body = value; return output; } };
  return output;
};

test('quatro decisões individuais de frota persistem por importação e O.S. sem criar aliases globais', async () => {
  const token = randomUUID();
  const fileHash = createHash('sha256').update(token).digest('hex');
  const nonce = randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase();
  const numberBase = Number(8_000_000_000n + BigInt(`0x${nonce.slice(0, 8)}`) % 1_000_000_000n);
  const targetCodes = [`T${nonce}A`, `T${nonce}B`, `T${nonce}C`];
  const decisions = [
    { original: `SRC-${nonce}-CW34`, target: targetCodes[0]! },
    { original: `SRC-${nonce}-CW34-B`, target: targetCodes[0]! },
    { original: `SRC-${nonce}-CS54B`, target: targetCodes[1]! },
    { original: `SRC-${nonce}-3CX`, target: targetCodes[2]! },
  ];
  const fleets: string[] = [];
  const orders: ParsedOs[] = decisions.map((decision, index) => ({
    numeroOs: numberBase + index,
    data: '2026-10-08',
    cliente: null,
    frotaOriginal: decision.original,
    parecerOriginal: null,
    funcionarioAbertura: null,
    problema: 'Fixture de resolução individual',
    natureza: 'INTERNA',
    status: 'ABERTA',
    statusOriginal: 'ABERTA',
    statusOrigem: 'AUTOMATICO',
    itens: [],
    execucoes: [],
    statusPreview: 'REQUER_REVISAO',
    pendencias: ['FROTA_PENDENTE', 'OBRA_PENDENTE'],
    origem: 'fixture-sintetica-os.xlsx',
    importacaoId: token,
  }));
  try {
    const targetByCode = new Map<string, string>();
    for (const code of targetCodes) {
      const fleet = (await pool.query<{ id: string }>(`INSERT INTO frotas(codigo,descricao,status) VALUES($1,$2,'ATIVO') RETURNING id`, [code, `Fixture ${code}`])).rows[0]!;
      fleets.push(fleet.id); targetByCode.set(code, fleet.id);
    }
    await pool.query(`INSERT INTO importacoes_os(id,arquivo_nome,origem_sistema,hash_arquivo,tamanho_arquivo,tipo_importacao,expires_at)
      VALUES($1,'fixture-sintetica-os.xlsx','POLI',$2,0,'DIARIA',now()+interval '1 hour')`, [token, fileHash]);
    for (const item of orders) await pool.query(
      'INSERT INTO importacoes_os_itens(importacao_id,numero_os,payload_json,status_preview,pendencias_json) VALUES($1,$2,$3,$4,$5)',
      [token, item.numeroOs, JSON.stringify(item), item.statusPreview, JSON.stringify(item.pendencias)],
    );

    for (const [index, decision] of decisions.entries()) {
      const response = responseOf();
      await resolve({ params: { token, numeroOs: String(orders[index]!.numeroOs) }, body: { frotaId: targetByCode.get(decision.target), decisao: 'APROVAR' } } as never, response as never);
      assert.equal(response.statusCode, 200);
      const resolved = response.body as ParsedOs;
      assert.equal(resolved.frotaId, targetByCode.get(decision.target));
      assert.equal(resolved.manualResolucoes?.at(-1)?.identificadorOriginal, decision.original);
      assert.equal(resolved.manualResolucoes?.at(-1)?.arquivoOrigem, 'fixture-sintetica-os.xlsx');
      assert.equal(resolved.manualResolucoes?.at(-1)?.numeroOs, orders[index]!.numeroOs);
    }

    const stored = (await pool.query<{ numero_os: string; identificador_original: string; valor_selecionado: string }>(
      'SELECT numero_os,identificador_original,valor_selecionado FROM importacoes_os_resolucoes_manuais WHERE origem_sistema=\'POLI\' AND hash_arquivo=$1 ORDER BY numero_os', [fileHash],
    )).rows;
    assert.equal(stored.length, 4);
    assert.deepEqual(stored.map(row => [Number(row.numero_os), row.identificador_original]), orders.map(item => item.numeroOs).map((numero, index) => [numero, decisions[index]!.original]));
    const aliases = await pool.query('SELECT 1 FROM frota_identificadores_externos WHERE origem=\'POLI\' AND identificador_normalizado=ANY($1::text[])', [decisions.map(value => value.original.toUpperCase().replace(/[ -]+/g, ' '))]);
    assert.equal(aliases.rowCount, 0);
  } finally {
    await pool.query('DELETE FROM importacoes_os_resolucoes_manuais WHERE origem_sistema=\'POLI\' AND hash_arquivo=$1', [fileHash]);
    await pool.query('DELETE FROM auditoria WHERE metadata->>\'importacao_id\'=$1', [token]);
    await pool.query('DELETE FROM importacoes_os WHERE id=$1', [token]);
    if (fleets.length) await pool.query('DELETE FROM frotas WHERE id=ANY($1::uuid[])', [fleets]);
  }
});

after(async () => { await pool.end(); });
