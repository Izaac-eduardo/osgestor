import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { incrementalPreview } from '../src/controllers/importacoes-os.controller.js';

test('prévia incremental mantém SEM_ALTERACOES exclusivo para uma O.S. de fixture sintética', async () => {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const numeroOs = Number(8_000_000_000n + BigInt(`0x${suffix.slice(0, 8)}`) % 1_000_000_000n);
  const work = (await pool.query<{ id: string; nome: string }>(
    'INSERT INTO obras(codigo,nome,status) VALUES($1,$2,\'ATIVA\') RETURNING id,nome',
    [`INC-PREVIEW-${suffix}`, `Obra fixture ${suffix}`],
  )).rows[0]!;
  const fleet = (await pool.query<{ id: string }>(
    `INSERT INTO frotas(codigo,descricao,status) VALUES($1,$2,'ATIVO') RETURNING id`,
    [`INC-${suffix}`, `Frota fixture ${suffix}`],
  )).rows[0]!;
  let orderId: string | undefined;
  try {
    orderId = (await pool.query<{ id: string }>(`INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,categoria_servico,data_abertura,status,observacoes)
      VALUES($1,$2,$3,'INTERNA','MECANICA','2026-10-08','FINALIZADA','REVISAO PROGRAMADA') RETURNING id`, [numeroOs, work.id, fleet.id])).rows[0]!.id;
    await pool.query(`INSERT INTO servicos_os(ordem_servico_id,descricao,valor,classificacao_servico,classificacao_origem)
      VALUES($1,'MAO DE OBRA MECANICO',40,'INTERNO','MANUAL')`, [orderId]);

    const rows: unknown[][] = Array.from({ length: 9 }, () => Array(40).fill(null));
    rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![30] = 'Placa';
    rows[1]![0] = numeroOs; rows[1]![6] = '08/10/2026';
    rows[2]![8] = 'Finalizada';
    rows[5]![3] = 'FIXTURE-SERVICO'; rows[5]![5] = 'MAO DE OBRA MECANICO'; rows[5]![24] = 1; rows[5]![32] = 40; rows[5]![38] = 40;
    rows[6]![0] = 'PROBLEMA: REVISAO PROGRAMADA';
    rows[7]![0] = `PARECER...: ${work.nome}`;
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const request = { file: { buffer, originalname: 'fixture-incremental-sintetica.xlsx' }, body: {} } as never;
    let payload: any;
    let statusCode = 200;
    const response = { status(code: number) { statusCode = code; return this; }, json(value: unknown) { payload = value; return this; } } as never;

    await incrementalPreview(request, response);

    assert.equal(statusCode, 200);
    assert.equal(payload.total, 1);
    assert.equal(payload.counts.SEM_ALTERACOES, 1);
    assert.equal(payload.counts.STATUS_ALTERADO, 0);
    assert.equal(payload.counts.ITENS_ADICIONADOS, 0);
    assert.equal(payload.counts.ITENS_ALTERADOS, 0);
    assert.equal(payload.counts.NATUREZA_DIVERGENTE, 0);
    assert.equal(payload.counts.REVISAO_MANUAL, 0);
    assert.equal(payload.novosItens, 0);
    assert.equal(payload.itensAmbiguos, 0);
    const order = payload.orders.find((item: any) => item.numeroOs === numeroOs);
    assert.equal(order.categoria, 'SEM_ALTERACOES');
    assert.deepEqual(order.categorias, ['SEM_ALTERACOES']);
    assert.equal(order.statusAtual, 'FINALIZADA');
    assert.equal(order.statusPoli, 'FINALIZADA');
    assert.equal(order.naturezaAtual, 'INTERNA');
    assert.equal(order.naturezaPoli, 'INTERNA');
    assert.deepEqual(order.divergencias, []);
    assert.deepEqual(order.alteracoes, []);
  } finally {
    if (orderId) await pool.query('DELETE FROM ordens_servico WHERE id=$1', [orderId]);
    await pool.query('DELETE FROM frotas WHERE id=$1', [fleet.id]);
    await pool.query('DELETE FROM obras WHERE id=$1', [work.id]);
  }
});

after(async () => { await pool.end(); });
