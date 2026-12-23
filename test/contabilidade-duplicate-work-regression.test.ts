import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import { analisarContabilidade, atribuirObraContabilidade, revisarDuplicidadeContabil } from '../src/services/contabilidade-import.service.js';

const actor = { id: null, username: 'duplicate-work-regression', role: 'ADMIN', status: 'ATIVO' } as never;

test('work assignment does not resolve an unresolved possible duplicate', async () => {
  assert.equal((await pool.query('SELECT current_database() db')).rows[0].db, getTestDatabaseName());
  const work = (await pool.query("SELECT id FROM obras WHERE status='ATIVA' LIMIT 1")).rows[0]?.id;
  const fleet = (await pool.query("SELECT codigo FROM frotas WHERE status='ATIVO' LIMIT 1")).rows[0]?.codigo;
  assert.ok(work);
  assert.ok(fleet);
  const product = `FILTRO-${randomUUID()}`;
  const rows = [
    ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo Movimentacao', 'Plano de Contas', 'Produto'],
    ['DUP-WORK-1', '2026-12-10', '10,00', fleet, 'Saida', 'CUSTO PECAS / OFICINA', product],
    ['DUP-WORK-1', '2026-12-10', '10,00', fleet, 'Saida', 'CUSTO PECAS / OFICINA', product],
  ];
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Relatorio');
  const preview = await analisarContabilidade(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer, 'duplicate-work-regression.xlsx', { inicio: '2026-11-01', fim: '2026-12-31' }, actor);
  assert.equal(preview.itens.filter(item => item.duplicado_no_arquivo).length, 1);
  const updated = await atribuirObraContabilidade(preview.token, { linhas_originais: [2, 3], obra_id: work }, actor);
  assert.equal(updated.itens.filter(item => item.duplicado_no_arquivo && !item.duplicidade_revisada).length, 1);
  assert.equal(updated.progresso?.pendentes, 1);
  assert.equal(updated.progresso?.prontos, 1);
  assert.equal(updated.total_elegivel, '10.00');
  const approved = await revisarDuplicidadeContabil(preview.token, 3, 'APROVAR', null, actor);
  const approvedItem = approved.itens.find(item => item.linha_original === 3)!;
  assert.equal(approvedItem.situacao_importacao, 'PRONTO');
  assert.equal(approvedItem.decisao_duplicidade, 'APROVADA');
  assert.equal(approved.progresso?.pendentes, 0);
  assert.equal(approved.progresso?.prontos, 2);
  assert.equal(approved.total_elegivel, '20.00');
  await pool.query('DELETE FROM previas_contabeis WHERE token=$1', [preview.token]);
});
