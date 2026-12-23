import ExcelJS from 'exceljs';
import type { MaintenanceReportData } from './manutencao-financeira-report-model.js';

type Run = { inicio?: string | null; fim?: string | null; funcionario?: string | null; duracao_minutos?: number | null; status_horario?: string };
type Service = Record<string, unknown> & { execucoes?: Run[] };
const amount = (value: unknown): number => Number(value ?? 0);
const date = (value: unknown): string => {
  if (value instanceof Date) return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(value);
  const text = String(value ?? '');
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10).split('-').reverse().join('/') : '';
};
const dateTime = (value: unknown): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(value ?? ''));
  return match ? `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}` : '';
};
const work = (row: Service): string => row.obra_id
  ? [row.obra_codigo, row.obra_nome].filter(Boolean).join(' - ') || String(row.obra_id)
  : 'Sem obra vinculada';
const validDuration = (run: Run): boolean => run.status_horario === 'VALIDO'
  && run.duracao_minutos != null
  && Number.isFinite(Number(run.duracao_minutos))
  && Number(run.duracao_minutos) >= 0;
const durationMinutes = (runs: Run[]): number | null => {
  const valid = runs.filter(validDuration);
  return valid.length ? valid.reduce((total, run) => total + Number(run.duracao_minutos), 0) : null;
};
const excelDuration = (minutes: number | null): number | null => minutes === null ? null : minutes / 1440;

function addInstitutionalHeader(sheet: ExcelJS.Worksheet, title: string, data: MaintenanceReportData, lastColumn: number): void {
  sheet.addRow(['OS Gestor | Itaipu Engenharia']);
  sheet.mergeCells(1, 1, 1, lastColumn);
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF244A64' } };
  sheet.addRow([title]);
  sheet.mergeCells(2, 1, 2, lastColumn);
  sheet.getRow(2).font = { bold: true, size: 13, color: { argb: 'FFE67E22' } };
  const filterRows: Array<[string, unknown]> = [
    ['Per\u00edodo', `${date(data.filters.data_inicio)} a ${date(data.filters.data_fim)}`],
    ['Frota', data.filters.despesas_compartilhadas ? 'Despesas compartilhadas' : data.filters.frota_label ?? data.filters.frota_codigo ?? data.filters.frota_id ?? 'Todas'],
    ['Obra', data.filters.sem_obra ? 'Sem obra vinculada' : data.filters.obra_label ?? data.filters.obra_id ?? 'Todas as obras'],
    ['Origem', data.filters.origem ?? 'Todas'],
    ['Natureza', 'M\u00e3o de obra interna'],
  ];
  for (const [label, value] of filterRows) {
    const row = sheet.addRow([label, value]);
    sheet.mergeCells(row.number, 2, row.number, lastColumn);
    row.getCell(1).font = { bold: true, color: { argb: 'FF244A64' } };
    row.height = 21;
  }
  sheet.addRow(['Observa\u00e7\u00e3o', 'Valores informativos. A m\u00e3o de obra interna n\u00e3o comp\u00f5e o custo efetivo de manuten\u00e7\u00e3o.']);
  sheet.mergeCells(8, 2, 8, lastColumn);
  sheet.getRow(8).getCell(1).font = { bold: true, color: { argb: 'FF244A64' } };
  sheet.getRow(8).getCell(2).alignment = { wrapText: true, vertical: 'middle' };
  sheet.getRow(8).height = 30;
  sheet.addRow([]);
}

function styleHeader(row: ExcelJS.Row): void {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF244A64' } };
  row.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  row.height = 34;
}

function configureTable(sheet: ExcelJS.Worksheet, headerRow: ExcelJS.Row, columns: number): void {
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];
  sheet.autoFilter = { from: { row: headerRow.number, column: 1 }, to: { row: headerRow.number, column: columns } };
  sheet.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${headerRow.number}:${headerRow.number}` };
  sheet.eachRow(row => row.eachCell(cell => { cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true }; }));
  for (let row = headerRow.number + 1; row <= sheet.rowCount; row += 1) {
    if ((row - headerRow.number) % 2 === 0) sheet.getRow(row).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F6F8' } };
  }
}

export async function renderInternalLaborExcel(data: MaintenanceReportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'OS Gestor';
  workbook.subject = 'Relat\u00f3rio informativo de m\u00e3o de obra interna';
  const services = data.details as Service[];
  const groups = new Map<string, { fleet: string; work: string; orders: Set<string>; serviceCount: number; minutes: number; hasDuration: boolean; value: number }>();

  for (const service of services) {
    const fleet = String(service.frota ?? 'N\u00e3o dispon\u00edvel');
    const workName = work(service);
    const key = JSON.stringify([fleet, workName]);
    const group = groups.get(key) ?? { fleet, work: workName, orders: new Set<string>(), serviceCount: 0, minutes: 0, hasDuration: false, value: 0 };
    const orderNumber = String(service.referencia ?? '');
    if (orderNumber) group.orders.add(`${fleet}\0${orderNumber}`);
    group.serviceCount += 1;
    group.value += amount(service.valor);
    const minutes = durationMinutes(service.execucoes ?? []);
    if (minutes !== null) { group.minutes += minutes; group.hasDuration = true; }
    groups.set(key, group);
  }
  const servicesValue = services.reduce((total, service) => total + amount(service.valor), 0);
  const totalValue = data.totals.mao_obra_interna == null ? servicesValue : amount(data.totals.mao_obra_interna);
  const totalMinutes = durationMinutes(services.flatMap(service => service.execucoes ?? []));
  const currencyFormat = '"R$" #,##0.00;[Red]-"R$" #,##0.00';
  const hoursFormat = '[h]:mm';

  const summary = workbook.addWorksheet('Resumo');
  addInstitutionalHeader(summary, 'Relat\u00f3rio de m\u00e3o de obra interna - Resumo', data, 6);
  const summaryHeader = summary.addRow(['Frota', 'Obra', 'Ordens de servi\u00e7o', 'Servi\u00e7os', 'Horas trabalhadas registradas', 'Valor informativo da m\u00e3o de obra']);
  styleHeader(summaryHeader);
  for (const group of groups.values()) summary.addRow([group.fleet, group.work, group.orders.size, group.serviceCount, group.hasDuration ? excelDuration(group.minutes) : null, group.value]);
  const totalOrders = [...groups.values()].reduce((total, group) => total + group.orders.size, 0);
  const grandTotal = summary.addRow(['TOTAL GERAL', '', totalOrders, services.length, excelDuration(totalMinutes), totalValue]);
  grandTotal.font = { bold: true, color: { argb: 'FF244A64' } };
  grandTotal.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0F4' } };
  [22, 38, 20, 14, 30, 30].forEach((width, index) => { summary.getColumn(index + 1).width = width; });
  summary.getColumn(5).numFmt = hoursFormat; summary.getColumn(6).numFmt = currencyFormat;
  configureTable(summary, summaryHeader, 6);

  const serviceSheet = workbook.addWorksheet('Servi\u00e7os');
  addInstitutionalHeader(serviceSheet, 'Relat\u00f3rio de m\u00e3o de obra interna - Servi\u00e7os', data, 10);
  const serviceHeader = serviceSheet.addRow(['N\u00famero da O.S.', 'Frota', 'Obra', 'Data de abertura', 'Data de fechamento', 'Problema ou observa\u00e7\u00f5es da O.S.', 'Descri\u00e7\u00e3o do servi\u00e7o', 'Funcion\u00e1rios respons\u00e1veis', 'Horas trabalhadas registradas', 'Valor informativo do servi\u00e7o']);
  styleHeader(serviceHeader);
  for (const service of services) {
    const runs = service.execucoes ?? [];
    const employees = [...new Set(runs.map(run => String(run.funcionario ?? '').trim()).filter(Boolean))];
    serviceSheet.addRow([
      service.referencia ?? '', service.frota ?? '', work(service), date(service.data), date(service.data_fechamento),
      service.problema ?? '', service.descricao ?? '', employees.length ? employees.join(', ') : runs.length ? 'Funcion\u00e1rio n\u00e3o dispon\u00edvel' : 'Execu\u00e7\u00e3o n\u00e3o registrada',
      excelDuration(durationMinutes(runs)), amount(service.valor),
    ]);
  }
  [18, 20, 38, 18, 18, 55, 60, 36, 28, 25].forEach((width, index) => { serviceSheet.getColumn(index + 1).width = width; });
  serviceSheet.getColumn(9).numFmt = hoursFormat; serviceSheet.getColumn(10).numFmt = currencyFormat;
  configureTable(serviceSheet, serviceHeader, 10);

  const executionSheet = workbook.addWorksheet('Execu\u00e7\u00f5es');
  addInstitutionalHeader(executionSheet, 'Relat\u00f3rio de m\u00e3o de obra interna - Execu\u00e7\u00f5es', data, 10);
  const executionHeader = executionSheet.addRow(['N\u00famero da O.S.', 'Identificador do servi\u00e7o', 'Frota', 'Obra', 'Descri\u00e7\u00e3o do servi\u00e7o', 'Funcion\u00e1rio respons\u00e1vel', 'In\u00edcio', 'T\u00e9rmino', 'Dura\u00e7\u00e3o da execu\u00e7\u00e3o', 'Situa\u00e7\u00e3o do registro']);
  styleHeader(executionHeader);
  for (const service of services) for (const run of service.execucoes ?? []) {
    const valid = validDuration(run);
    const status = run.status_horario === 'VALIDO' ? 'V\u00e1lida' : run.status_horario === 'INCOMPLETO' ? 'Incompleta' : run.status_horario === 'INCONSISTENTE' ? 'Inconsistente' : run.status_horario || 'N\u00e3o dispon\u00edvel';
    executionSheet.addRow([
      service.referencia ?? '', service.registro_origem_id ?? service.id ?? '', service.frota ?? '', work(service), service.descricao ?? '', run.funcionario ?? '',
      dateTime(run.inicio), dateTime(run.fim), valid ? excelDuration(Number(run.duracao_minutos)) : null, status,
    ]);
  }
  [18, 22, 20, 38, 58, 30, 22, 22, 24, 24].forEach((width, index) => { executionSheet.getColumn(index + 1).width = width; });
  executionSheet.getColumn(9).numFmt = hoursFormat;
  configureTable(executionSheet, executionHeader, 10);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
