import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import { analisarContabilidade } from '../src/services/contabilidade-import.service.js';

test('prévia expõe dados fiscais disponíveis sem criar colunas históricas', async () => {
  assert.equal((await pool.query('SELECT current_database() db')).rows[0].db, getTestDatabaseName());
  const rows = [
    ['Controle', 'Data Lançamento', 'Data Conta', 'Nro Nota', 'Fornecedor', 'Quantidade', 'Valor Unitário', 'Total', 'SubCentro', 'Tipo Movimentacao', 'Plano de Contas', 'Produto'],
    [randomUUID(), '10/12/2026', '10/12/2026', 'NF-REGRESSION-01', 'Fornecedor de teste', '2', '12,50', '25,00', 'FROTAS DIVERSAS', 'Saída', 'CUSTO PECAS / OFICINA', 'Filtro fiscal'],
  ];
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Fiscal');
  const actor = { id: null, username: 'fiscal-regression', role: 'ADMIN', status: 'ATIVO' } as never;
  const preview = await analisarContabilidade(Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })), `fiscal-${randomUUID()}.xlsx`, { inicio: '2026-11-01', fim: '2026-12-31' }, actor);
  try {
    const item = preview.itens[0]!;
    assert.equal(item.nota_original, 'NF-REGRESSION-01');
    assert.equal(item.fornecedor_original, 'Fornecedor de teste');
    assert.equal(item.quantidade, 2);
    assert.equal(item.valor_unitario, 12.5);
    assert.equal(item.valor_total, 25);
    assert.equal(item.data_lancamento, '2026-12-10');
  } finally {
    await pool.query('DELETE FROM previas_contabeis WHERE token=$1', [preview.token]);
  }
});
