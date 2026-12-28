import 'dotenv/config';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import * as XLSX from 'xlsx';
import { analisarContabilidade, confirmarContabilidade, atribuirFrotaContabilidade, atribuirObraContabilidade } from '../src/services/contabilidade-import.service.js';
import { pool } from '../src/config/database.js';

function workbook(): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas'],
    ['P1', '05/11/2026 00:00', '10,00', 'SEM-FROTA', 'Saida', 'CUSTO PECAS / OFICINA'],
  ]);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function unknownPlanWorkbook(plan: string): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas'],
    ['EH10-TEST', '05/11/2026 00:00', '322,84', 'EH10', 'Saida', plan],
  ]);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

test('analise contabil produz previa persistente e confirmacao exige token valido', async () => {
  const preview = await analisarContabilidade(workbook(), 'preview-only.xlsx', { inicio: '2026-11-01', fim: '2026-11-30' });
  assert.equal(preview.somente_leitura, true);
  assert.equal(preview.total, 1);
  assert.equal(preview.pendentes, 1);
  assert.equal(preview.total_elegivel, '0.00');
  await assert.rejects(() => confirmarContabilidade('token-inexistente'), /Previa contabil nao encontrada ou cancelada/);
});

test('arquivo contabil invalido e rejeitado sem confirmacao', async () => {
  await assert.rejects(() => analisarContabilidade(Buffer.from('arquivo invalido'), 'invalido.xlsx', { inicio: '2026-11-01', fim: '2026-11-30' }), /Arquivo incompat/);
});

test('produto desconhecido com plano desconhecido recebe decisão financeira sem exigir natureza detalhada', async () => {
  const fleet = (await pool.query<{ id: string }>("SELECT id FROM frotas WHERE status='ATIVO' ORDER BY codigo LIMIT 1")).rows[0];
  assert.ok(fleet);
  const work = (await pool.query("INSERT INTO obras(codigo,nome,status) VALUES('CONT-FIN-TEST','Obra contábil de teste','ATIVA') RETURNING id")).rows[0].id as string;
  const actor = { id: null, username: 'contabilidade.financeira.test', role: 'ADMIN', status: 'ATIVO', must_change_password: false } as never;
  const preview = await analisarContabilidade(unknownPlanWorkbook('PLANO NÃO MAPEADO'), 'unknown-plan-financial-review.xlsx', { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  assert.equal(preview.itens[0]?.natureza_revisao, 'PENDENTE');
  assert.equal(preview.itens[0]?.classificacao, 'PENDENTE');
  const assignedFleet = await atribuirFrotaContabilidade(preview.token, ['aba-0-linha-2'], fleet.id, actor);
  const assignedWork = await atribuirObraContabilidade(preview.token, { identificadores_ocorrencia: ['aba-0-linha-2'], obra_id: work }, actor);
  assert.equal(assignedWork.itens[0]?.natureza_revisao, 'PENDENTE');
  assert.equal(assignedWork.itens[0]?.classificacao_financeira, 'PECAS_EXTERNAS');
  assert.equal(assignedWork.itens[0]?.frota_id, fleet.id);
  assert.equal(assignedWork.itens[0]?.obra_id, work);
  assert.equal(assignedFleet.atribuicao_lote?.sucessos.length, 1);
  assert.equal(assignedWork.progresso?.prontos, 1);
  assert.equal(assignedWork.progresso?.valor_pronto, '322.84');
  await pool.query("DELETE FROM previas_contabeis WHERE arquivo_nome='unknown-plan-financial-review.xlsx'");
  await pool.query("DELETE FROM obras WHERE id=$1", [work]);
});

after(async () => { await pool.query("DELETE FROM previas_contabeis WHERE arquivo_nome IN ('preview-only.xlsx','invalido.xlsx','unknown-plan-financial-review.xlsx')"); await pool.query("DELETE FROM obras WHERE codigo='CONT-FIN-TEST'"); await pool.end(); });
