import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { renderMaintenanceExcel } from '../src/services/manutencao-financeira-excel.service.js';
import { renderInternalLaborExcel } from '../src/services/maintenance-internal-labor-excel.js';
import type { MaintenanceReportData } from '../src/services/manutencao-financeira-report-model.js';

function fixture(details: Array<Record<string, unknown>>): MaintenanceReportData {
  return {
    filters: { data_inicio: '2031-06-01', data_fim: '2031-06-30', natureza: 'MAO_DE_OBRA_INTERNA', frota_label: 'FROTA-01', obra_label: 'OB-01 - Obra de teste', origem: 'OS' },
    summary: [], details: details as MaintenanceReportData['details'], shared: [], sharedTotals: { approved: 0, pending: 0, disregarded: 0, approvedValue: 0 },
    byWork: [], totals: { mao_obra_interna: details.reduce((sum, row) => sum + Number(row.valor ?? 0), 0).toFixed(2), total_efetivo: '0.00' }, parts: {} as MaintenanceReportData['parts'],
  } as MaintenanceReportData;
}

async function workbookFor(details: Array<Record<string, unknown>>): Promise<{ workbook: ExcelJS.Workbook; zip: JSZip }> {
  const buffer = await renderInternalLaborExcel(fixture(details));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return { workbook, zip: await JSZip.loadAsync(buffer) };
}

async function rawNumber(zip: JSZip, sheet: number, cell: string): Promise<number | null> {
  const xml = await zip.file(`xl/worksheets/sheet${sheet}.xml`)!.async('string');
  const escaped = cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`<c[^>]*r="${escaped}"[^>]*>(?:[\\s\\S]*?)<v>([^<]+)</v>`).exec(xml);
  return match ? Number(match[1]) : null;
}

const service = (overrides: Record<string, unknown> = {}) => ({
  referencia: 'OS-1', registro_origem_id: 'SRV-1', frota: 'FROTA-01', obra_id: 'OB-1', obra_codigo: 'OB-01', obra_nome: 'Obra de teste',
  data: '2031-06-10', data_fechamento: '2031-06-12', problema: 'Falha no equipamento', descricao: 'Reparo do conjunto', valor: '120.00',
  execucoes: [
    { funcionario: 'Ana', inicio: '2031-06-11 08:00:00', fim: '2031-06-11 09:30:00', duracao_minutos: 90, status_horario: 'VALIDO' },
    { funcionario: 'Beto', inicio: '2031-06-11 10:00:00', fim: '2031-06-11 11:00:00', duracao_minutos: 60, status_horario: 'VALIDO' },
  ],
  ...overrides,
});

test('exporta mão de obra em três abas sem duplicar valores e preserva filtros e identidade', async () => {
  const { workbook, zip } = await workbookFor([service(), service({ registro_origem_id: 'SRV-2', descricao: 'Serviço sem execução', valor: '80.00', execucoes: [] })]);
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['Resumo', 'Serviços', 'Execuções']);
  const summary = workbook.getWorksheet('Resumo')!;
  const services = workbook.getWorksheet('Serviços')!;
  const executions = workbook.getWorksheet('Execuções')!;
  assert.equal(summary.getCell('B3').value, '01/06/2031 a 30/06/2031');
  assert.equal(summary.getCell('B4').value, 'FROTA-01');
  assert.equal(summary.getCell('B5').value, 'OB-01 - Obra de teste');
  assert.equal(summary.getCell('A1').value, 'OS Gestor | Itaipu Engenharia');
  assert.equal(summary.getCell('C11').value, 1);
  assert.equal(summary.getCell('D11').value, 2);
  assert.ok(Math.abs((await rawNumber(zip, 1, 'E11'))! - 150 / 1440) < 1e-10);
  assert.equal(await rawNumber(zip, 1, 'F11'), 200);
  assert.equal(await rawNumber(zip, 1, 'F12'), 200);
  assert.equal(summary.getCell('F11').numFmt, '"R$" #,##0.00;[Red]-"R$" #,##0.00');
  assert.equal(services.getRow(10).cellCount, 10);
  assert.equal(services.getCell('D11').value, '10/06/2031');
  assert.equal(services.getCell('E11').value, '12/06/2031');
  assert.equal(services.getCell('H11').value, 'Ana, Beto');
  assert.ok(Math.abs((await rawNumber(zip, 2, 'I11'))! - 150 / 1440) < 1e-10);
  assert.equal(await rawNumber(zip, 2, 'J11'), 120);
  assert.equal(services.getCell('I12').value, null, 'duração desconhecida fica em branco');
  assert.equal(services.getCell('J12').value, 80);
  assert.equal(executions.rowCount, 12);
  assert.equal(executions.getRow(10).cellCount, 10);
  assert.equal(executions.getCell('G11').value, '11/06/2031 08:00');
  assert.ok(Math.abs((await rawNumber(zip, 3, 'I11'))! - 90 / 1440) < 1e-10);
  assert.equal(executions.getCell('J11').value, 'Válida');
  assert.ok(!executions.getRow(10).values?.some(value => /valor|parecer|corrido/i.test(String(value))));
  assert.equal(summary.views[0]?.state, 'frozen');
  assert.equal(summary.views[0]?.ySplit, 10);
  assert.match(await zip.file('xl/worksheets/sheet1.xml')!.async('string'), /<autoFilter ref="A10:F10"\/>/);
  assert.match(await zip.file('xl/worksheets/sheet2.xml')!.async('string'), /<autoFilter ref="A10:J10"\/>/);
  assert.match(await zip.file('xl/worksheets/sheet3.xml')!.async('string'), /<autoFilter ref="A10:J10"\/>/);
  const text = workbook.worksheets.flatMap(sheet => sheet.getSheetValues().flat()).join(' ');
  assert.ok(!/parecer t[eé]cnico|tempo corrido/i.test(text));
});

test('duração numérica passa de 24 horas e distingue zero válido de dado desconhecido', async () => {
  const { workbook, zip } = await workbookFor([
    service({ referencia: 'OS-25H', execucoes: [{ funcionario: 'Equipe', inicio: '2031-06-11 08:00:00', fim: '2031-06-12 09:00:00', duracao_minutos: 1500, status_horario: 'VALIDO' }] }),
    service({ referencia: 'OS-ZERO', execucoes: [{ funcionario: 'Equipe', inicio: null, fim: null, duracao_minutos: 0, status_horario: 'VALIDO' }] }),
    service({ referencia: 'OS-UNKNOWN', execucoes: [{ funcionario: 'Equipe', inicio: null, fim: null, duracao_minutos: null, status_horario: 'INCOMPLETO' }] }),
  ]);
  const summary = workbook.getWorksheet('Resumo')!;
  const services = workbook.getWorksheet('Serviços')!;
  const executions = workbook.getWorksheet('Execuções')!;
  assert.ok(Math.abs((await rawNumber(zip, 2, 'I11'))! - 1500 / 1440) < 1e-10);
  assert.equal(services.getCell('I11').numFmt, '[h]:mm');
  assert.equal(await rawNumber(zip, 2, 'I12'), 0);
  assert.equal(services.getCell('I13').value, null);
  assert.ok(Math.abs((await rawNumber(zip, 3, 'I11'))! - 1500 / 1440) < 1e-10);
  assert.equal(await rawNumber(zip, 3, 'I12'), 0);
  assert.equal(executions.getCell('I13').value, null);
  assert.ok(Math.abs((await rawNumber(zip, 1, 'E11'))! - 1500 / 1440) < 1e-10);
});

test('exportações das outras naturezas continuam no fluxo e nas abas existentes', async () => {
  const data = fixture([]);
  data.filters.natureza = 'PECAS_EXTERNAS';
  const buffer = await renderMaintenanceExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert.equal(workbook.worksheets.length, 4);
  assert.ok(workbook.getWorksheet('Resumo por Frota'));
  assert.ok(!workbook.getWorksheet('Execu\u00e7\u00f5es'));
});
