import PDFDocument from 'pdfkit';
import { partsEmptyMessages, partsRankingCaption } from './maintenance-parts-model.js';
import type { MaintenanceReportData, MaintenanceReportRow } from './manutencao-financeira-report-model.js';
import { accountingMaintenanceExclusionLabel, type AccountingMaintenanceExclusionReason } from './maintenance-accounting-eligibility.js';

const money = (value: unknown): number => Number(value ?? 0);
const brl = (value: unknown): string => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(money(value));
const date = (value: unknown): string => { if (value instanceof Date) return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(value); const text = String(value ?? ''); return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10).split('-').reverse().join('/') : text; };
const executionDateTime = (value: unknown): string => { const text=String(value??''); const match=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(text); return match ? `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}` : 'Não disponível'; };
const work = (row: MaintenanceReportRow): string => row.obra_id ? [row.obra_codigo, row.obra_nome].filter(Boolean).join(' — ') || String(row.obra_id) : 'Sem obra vinculada';
const nature: Record<string, string> = { PECAS_EXTERNAS: 'Peças externas', SERVICOS_TERCEIRIZADOS: 'Serviços terceirizados', MATERIAIS_ALMOXARIFADO: 'Materiais do almoxarifado', MAO_DE_OBRA_INTERNA: 'Mão de obra interna' };
const sum = (rows: MaintenanceReportRow[], key: string): number => rows.reduce<number>((total, row) => total + money(row[key]), 0);

export type MaintenanceNatureTotals = {
  lancamentos: number;
  pecas_externas: number;
  servicos_terceirizados: number;
  materiais_almoxarifado: number;
  mao_obra_interna: number;
  total_efetivo: number;
};

export function summarizeMaintenanceRows(rows: MaintenanceReportRow[]): MaintenanceNatureTotals {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    const category = String(row.categoria ?? '');
    totals[category] = (totals[category] ?? 0) + money(row.valor);
  }
  const pecas = totals.PECAS_EXTERNAS ?? 0;
  const servicos = totals.SERVICOS_TERCEIRIZADOS ?? 0;
  const materiais = totals.MATERIAIS_ALMOXARIFADO ?? 0;
  return {
    lancamentos: rows.length,
    pecas_externas: pecas,
    servicos_terceirizados: servicos,
    materiais_almoxarifado: materiais,
    mao_obra_interna: totals.MAO_DE_OBRA_INTERNA ?? 0,
    total_efetivo: pecas + servicos + materiais,
  };
}

export function summarizeMaintenanceReport(summary: MaintenanceReportRow[]): MaintenanceNatureTotals {
  return {
    lancamentos: summary.reduce((total, row) => total + Number(row.lancamentos ?? 0), 0),
    pecas_externas: sum(summary, 'pecas_externas'),
    servicos_terceirizados: sum(summary, 'servicos_terceirizados'),
    materiais_almoxarifado: sum(summary, 'materiais_almoxarifado'),
    mao_obra_interna: sum(summary, 'mao_obra_interna'),
    total_efetivo: sum(summary, 'total_efetivo'),
  };
}

export function buildMaintenanceSummaryTotalRow(summary: MaintenanceReportRow[]): MaintenanceReportRow {
  const totals = summarizeMaintenanceReport(summary);
  return {
    prefixo: 'TOTAL',
    placa: '',
    ...totals,
    // Compatibilidade com a chave utilizada pela coluna do PDF.
    servicos_terceiros: totals.servicos_terceirizados,
  };
}

type Column = { title: string; width: number; value: (row: MaintenanceReportRow) => string; align?: 'left' | 'right' };

export function renderMaintenancePdf(data: MaintenanceReportData, includeParts = false): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 42, bottom: 48, left: 34, right: 34 }, bufferPages: true, info: { Title: 'OS Gestor - Manutenção por Frota', Author: 'OS Gestor' } });
    const chunks: Buffer[] = [];
    const left = doc.page.margins.left;
    const bottom = doc.page.height - doc.page.margins.bottom;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    doc.on('data', chunk => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);

    const filterText = `Período: ${date(data.filters.data_inicio)} a ${date(data.filters.data_fim)} | Frota: ${data.filters.despesas_compartilhadas ? 'Despesas compartilhadas' : data.filters.frota_label ?? data.filters.frota_codigo ?? data.filters.frota_id ?? 'Todas'} | Natureza: ${nature[data.filters.natureza ?? data.filters.categoria ?? ''] ?? 'Todas as naturezas'} | Obra: ${data.filters.sem_obra ? 'Sem obra vinculada' : data.filters.obra_label ?? data.filters.obra_id ?? 'Todas as obras'} | Origem: ${data.filters.origem ?? 'Todas'}`;
    const newPage = () => { doc.addPage(); doc.x = left; doc.y = doc.page.margins.top; };
    const ensureSpace = (height: number) => { if (doc.y + height > bottom) newPage(); };

    const documentHeader = (title = 'Custos de Manutenção por Frota', headerFilters = filterText) => { const y = doc.y; doc.x = left; doc.fillColor('#244A64').font('Helvetica-Bold').fontSize(17).text('OS Gestor', left, y, { lineBreak: false }); doc.fillColor('#E67E22').fontSize(10).text('Itaipu Engenharia', left, y + 20, { lineBreak: false }); doc.fillColor('#263238').fontSize(13).text(title, left, y + 36, { lineBreak: false }); doc.fillColor('#607D8B').font('Helvetica').fontSize(8).text(headerFilters, left, y + 54, { width }); doc.y = Math.max(doc.y + 16, y + 76); };
    const sectionHeading = (title: string, minimum = 90) => { ensureSpace(minimum + 6); doc.y += 6; doc.x = left; doc.fillColor('#244A64').font('Helvetica-Bold').fontSize(13).text(title, left, doc.y, { lineBreak: false }); doc.y += 30; };

    const tableRowHeight = (row: MaintenanceReportRow): number => Math.max(20, Math.ceil(String(row.descricao ?? row.produto_original ?? '').length / 55) * 11 + 8);
    const drawTable = (columns: Column[], rows: MaintenanceReportRow[], options: { emphasizeLast?: boolean; onPageBreak?: () => void } = {}) => {
      const pageBreak = () => { options.onPageBreak?.(); if (!options.onPageBreak) newPage(); };
      const drawHeader = () => { const firstRowHeight = rows[0] ? tableRowHeight(rows[0]) : 0; if (doc.y + 26 + firstRowHeight > bottom) pageBreak(); const y = doc.y; doc.save().fillColor('#244A64').rect(left, y, width, 22).fill(); let x = left; doc.fillColor('#FFF').font('Helvetica-Bold').fontSize(7); for (const column of columns) { doc.text(column.title, x + 3, y + 7, { width: column.width - 6, align: column.align ?? 'left', lineBreak: false }); x += column.width; } doc.restore(); doc.y = y + 24; };
      drawHeader();
      rows.forEach((row, index) => { doc.font('Helvetica').fontSize(7); const height = Math.max(tableRowHeight(row), ...columns.map(column => doc.heightOfString(column.value(row), { width: column.width - 6, lineGap: 1 }) + 12)); if (doc.y + height > bottom) { pageBreak(); drawHeader(); } const y = doc.y; const emphasized = options.emphasizeLast === true && index === rows.length - 1; if (emphasized) doc.save().fillColor('#E8F0F4').rect(left, y, width, height).fill().restore(); else if (index % 2) doc.save().fillColor('#F3F6F8').rect(left, y, width, height).fill().restore(); let x = left; doc.fillColor('#263238').font(emphasized ? 'Helvetica-Bold' : 'Helvetica').fontSize(7); for (const column of columns) { doc.text(column.value(row), x + 3, y + 5, { width: column.width - 6, height: height - 5, align: column.align ?? 'left', lineGap: 1, ellipsis: true }); x += column.width; } doc.y = y + height; });
    };

    const drawFleetSummary = (rows: MaintenanceReportRow[]) => {
      const totals = summarizeMaintenanceRows(rows);
      const cells: Array<[string, string]> = [['Lançamentos', String(totals.lancamentos)], ['Peças externas', brl(totals.pecas_externas)], ['Serviços terceirizados', brl(totals.servicos_terceirizados)], ['Materiais do almoxarifado', brl(totals.materiais_almoxarifado)], ['Mão de obra interna', brl(totals.mao_obra_interna)], ['Total', brl(totals.total_efetivo)]];
      const gap = 6; const cellWidth = (width - gap * 2) / 3; const cellHeight = 30; const startY = doc.y;
      cells.forEach(([label, value], index) => { const column = index % 3; const row = Math.floor(index / 3); const x = left + column * (cellWidth + gap); const y = startY + row * (cellHeight + gap); doc.save().fillColor('#F3F6F8').roundedRect(x, y, cellWidth, cellHeight, 3).fill().restore(); doc.fillColor('#607D8B').font('Helvetica').fontSize(6.5).text(label, x + 7, y + 5, { width: cellWidth - 14, lineBreak: false }); doc.fillColor('#263238').font('Helvetica-Bold').fontSize(8).text(value, x + 7, y + 15, { width: cellWidth - 14, lineBreak: false }); });
      doc.y = startY + cellHeight * 2 + gap * 2 + 4;
    };

    const renderInternalLabor = () => {
      type Run = { inicio?: string | null; fim?: string | null; funcionario?: string | null; duracao_minutos?: number | null; status_horario?: string };
      type Labor = MaintenanceReportRow & { execucoes?: Run[]; problema?: string | null; data_fechamento?: string | null };
      const rows = data.details as Labor[];
      const groups = new Map<string, Labor[]>();
      for (const row of rows) { const key = `${String(row.frota ?? 'Frota n\u00e3o dispon\u00edvel')}\0${String(row.referencia ?? '')}`; groups.set(key, [...(groups.get(key) ?? []), row]); }
      const internalFilterText = `Per\u00edodo: ${date(data.filters.data_inicio)} a ${date(data.filters.data_fim)} | Frota: ${data.filters.despesas_compartilhadas ? 'Despesas compartilhadas' : data.filters.frota_label ?? data.filters.frota_codigo ?? data.filters.frota_id ?? 'Todas'} | Natureza: M\u00e3o de obra interna | Obra: ${data.filters.sem_obra ? 'Sem obra vinculada' : data.filters.obra_label ?? data.filters.obra_id ?? 'Todas as obras'}`;
      documentHeader('Relat\u00f3rio de m\u00e3o de obra interna', internalFilterText);
      const newInternalPage = () => { newPage(); documentHeader('Relat\u00f3rio de m\u00e3o de obra interna', internalFilterText); };
      const ensureInternalSpace = (height: number) => { if (doc.y + height > bottom) newInternalPage(); };
      if (rows.some(row => row.demonstrativo_ficticio === true)) { doc.font('Helvetica-Bold').fontSize(10).fillColor('#A33A2B').text('DEMONSTRATIVO \u2014 DADOS FICT\u00cdCIOS', { width }); doc.moveDown(.35); }
      doc.font('Helvetica').fontSize(8).fillColor('#607D8B').text('Valores informativos. A m\u00e3o de obra interna n\u00e3o comp\u00f5e o custo efetivo de manuten\u00e7\u00e3o.', { width }); doc.moveDown(.6);
      if (!groups.size) { doc.font('Helvetica-Oblique').fontSize(9).fillColor('#607D8B').text('Nenhum servi\u00e7o de m\u00e3o de obra interna encontrado para os filtros aplicados.', { width }); return; }
      const internalWork = (row: Labor) => row.obra_id ? [row.obra_codigo, row.obra_nome].filter(Boolean).join(' \u00b7 ') || String(row.obra_id) : 'Sem obra vinculada';
      const missing = (value: unknown) => value == null || value === '' ? 'N\u00e3o dispon\u00edvel' : String(value);
      const minutesText = (value: unknown) => value == null || !Number.isFinite(Number(value)) ? 'N\u00e3o dispon\u00edvel' : `${Math.floor(Number(value)/60)}h ${String(Number(value)%60).padStart(2,'0')}min`;
      const dateTime = (value: unknown) => { const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(value ?? '')); return match ? `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}` : 'N\u00e3o dispon\u00edvel'; };
      const serviceWidth = width - 20;
      const validExecution = (run: Run) => run.status_horario === 'VALIDO' && run.duracao_minutos != null && Number.isFinite(Number(run.duracao_minutos));
      const allExecutions = rows.flatMap(row => row.execucoes ?? []);
      const totalMinutes = allExecutions.filter(validExecution).reduce((total, run) => total + Number(run.duracao_minutos), 0);
      const employees = new Set(allExecutions.map(run => String(run.funcionario ?? '').trim()).filter(Boolean));
      const incompleteExecutions = allExecutions.filter(run => !validExecution(run)).length;
      const completeExecutions = allExecutions.length - incompleteExecutions;
      ensureInternalSpace(112);
      doc.fillColor('#263238').font('Helvetica-Bold').fontSize(11).text('Resumo da m\u00e3o de obra interna', left, doc.y, { width, lineBreak: false });
      doc.y += 18;
      const summary = [
        `Per\u00edodo consultado: ${date(data.filters.data_inicio)} a ${date(data.filters.data_fim)}`,
        `Valor total de refer\u00eancia: ${brl(data.totals.mao_obra_interna)}`,
        `Horas trabalhadas registradas: ${minutesText(totalMinutes)}     Frotas: ${new Set(rows.map(row => String(row.frota ?? ''))).size}     O.S.: ${new Set(rows.map(row => String(row.referencia ?? ''))).size}`,
        `Funcion\u00e1rios envolvidos: ${employees.size}     Execu\u00e7\u00f5es completas: ${completeExecutions}     Incompletas/inconsistentes: ${incompleteExecutions}`,
      ];
      doc.font('Helvetica').fontSize(8).fillColor('#263238');
      for (const line of summary) { doc.text(line, left + 8, doc.y, { width: width - 16, lineBreak: false }); doc.y += 13; }
      doc.y += 7;
      const drawTableHeader = () => {
        ensureInternalSpace(25); const y = doc.y; doc.save().fillColor('#E8F0F4').rect(left, y, width, 20).fill().restore();
        const columns = [{ label: 'Executor', x: left + 8, w: width * .40 }, { label: 'In\u00edcio', x: left + width * .41, w: width * .19 }, { label: 'T\u00e9rmino', x: left + width * .61, w: width * .19 }, { label: 'Dura\u00e7\u00e3o', x: left + width * .81, w: width * .17 }];
        doc.fillColor('#244A64').font('Helvetica-Bold').fontSize(7.5); for (const c of columns) doc.text(c.label, c.x, y + 6, { width: c.w, lineBreak: false }); doc.y = y + 23;
      };
      const byFleet = new Map<string, number>();
      for (const row of rows) { const fleet = String(row.frota ?? 'Frota não disponível'); byFleet.set(fleet, (byFleet.get(fleet) ?? 0) + money(row.valor)); }
      const groupedEntries = [...groups.entries()].sort((a, b) => String(a[1][0]?.frota ?? '').localeCompare(String(b[1][0]?.frota ?? '')) || String(a[1][0]?.referencia ?? '').localeCompare(String(b[1][0]?.referencia ?? '')));
      const runHeight = (run: Run) => Math.max(18, doc.heightOfString(missing(run.funcionario), { width: width * .39 }) + 8) + 2 + (run.status_horario && run.status_horario !== 'VALIDO' ? 10 : 0);
      const continuationContext = (fleet: string, osNumber: string, serviceTitle?: string) => {
        const y = doc.y;
        doc.save().fillColor('#244A64').rect(left, y, width, 20).fill().restore();
        doc.fillColor('#FFF').font('Helvetica-Bold').fontSize(8.5).text(`Frota ${fleet} | O.S. ${osNumber} — continuação`, left + 8, y + 6, { width: width - 16, lineBreak: false });
        doc.y = y + 26;
        if (serviceTitle) { doc.fillColor('#263238').font('Helvetica-Bold').fontSize(8.5).text(serviceTitle, left + 8, doc.y, { width: serviceWidth - 16 }); doc.y += 16; }
      };
      const continuationPage = (fleet: string, osNumber: string, serviceTitle?: string) => {
        newInternalPage();
        continuationContext(fleet, osNumber, serviceTitle);
      };
      for (const [groupIndex, [groupKey, services]] of groupedEntries.entries()) {
        const [fleet = 'Frota n\u00e3o dispon\u00edvel', osNumber = 'N\u00e3o dispon\u00edvel'] = groupKey.split('\0'); const first = services[0]!;
        const allRuns = services.flatMap(service => service.execucoes ?? []);
        const validRuns = allRuns.filter(run => run.status_horario === 'VALIDO' && run.duracao_minutos != null);
        const workMinutes = validRuns.reduce((total, run) => total + Number(run.duracao_minutos), 0);
        const orderValue = services.reduce((total, row) => total + money(row.valor), 0);
        const totalText = `Valor informativo: ${brl(orderValue)}     Horas de trabalho registradas: ${minutesText(workMinutes)}`;
        doc.font('Helvetica-Bold').fontSize(8); const subtotalHeight = doc.heightOfString(totalText, { width: width - 16 }) + 14;
        const orderLabel = (continuation = false) => `Frota ${fleet} | O.S. ${osNumber}${continuation ? ' \u2014 continua\u00e7\u00e3o' : ''}`;
        const drawOrderHeading = (continuation = false) => {
          const label = orderLabel(continuation); doc.font('Helvetica-Bold').fontSize(10);
          ensureInternalSpace(68); const y = doc.y; doc.save().fillColor('#244A64').rect(left, y, width, 22).fill().restore();
          doc.fillColor('#FFF').font('Helvetica-Bold').fontSize(9).text(label, left + 8, y + 6, { width: width - 16, lineBreak: false }); doc.y = y + 27;
          doc.fillColor('#263238').font('Helvetica').fontSize(8);
          doc.text(`Obra: ${internalWork(first)}     Abertura: ${date(first.data)}     Fechamento: ${first.data_fechamento ? date(first.data_fechamento) : 'N\u00e3o dispon\u00edvel'}`, { width });
          doc.moveDown(.25);
          if (first.problema) {
            const problem = `Problema / observa\u00e7\u00f5es: ${first.problema}`; const h = doc.heightOfString(problem, { width: width - 20 }) + 12; ensureInternalSpace(h + 3);
            const py = doc.y; doc.save().fillColor('#F3F6F8').rect(left, py, width, h).fill().restore();
            doc.fillColor('#263238').font('Helvetica').fontSize(8).text(problem, left + 10, py + 6, { width: width - 20 }); doc.y = py + h + 4;
          }
        };
        drawOrderHeading();
        for (const [index, service] of services.entries()) {
          const serviceTitle = `${index + 1}. ${missing(service.descricao)}`;
          doc.font('Helvetica-Bold').fontSize(8.5); const sh = doc.heightOfString(serviceTitle, { width: serviceWidth - 95 }) + 8;
          const runs = service.execucoes ?? [];
          const firstExecutionHeight = runs[0] ? runHeight(runs[0]) : 20;
          if (doc.y + sh + 30 + firstExecutionHeight > bottom) continuationPage(fleet, osNumber);
          const sy = doc.y; doc.fillColor('#263238').font('Helvetica-Bold').fontSize(8.5).text(serviceTitle, left + 8, sy, { width: serviceWidth - 100 });
          doc.fillColor('#244A64').font('Helvetica-Bold').fontSize(8.5).text(brl(service.valor), left + width - 100, sy, { width: 92, align: 'right', lineBreak: false });
          doc.y = sy + sh + 2; doc.save().strokeColor('#D8E0E5').lineWidth(.5).moveTo(left + 8, doc.y).lineTo(left + width - 8, doc.y).stroke().restore(); doc.y += 4;
          if (!runs.length) { ensureInternalSpace(20); doc.font('Helvetica-Oblique').fontSize(7.5).fillColor('#607D8B').text('Execu\u00e7\u00e3o n\u00e3o registrada', left + 12, doc.y, { width: width - 24 }); doc.y += 14; continue; }
          drawTableHeader();
          for (const [runIndex, run] of runs.entries()) {
            const executor = missing(run.funcionario); doc.font('Helvetica').fontSize(7.5);
            const rowHeight = Math.max(18, doc.heightOfString(executor, { width: width * .39 }) + 8);
            const statusHeight = run.status_horario && run.status_horario !== 'VALIDO' ? 10 : 0;
            const reserveLastSubtotal = index === services.length - 1 && runIndex === runs.length - 1 ? subtotalHeight + 10 : 0;
            if (doc.y + rowHeight + 2 + statusHeight + reserveLastSubtotal > bottom) { continuationPage(fleet, osNumber, serviceTitle); drawTableHeader(); }
            const y = doc.y; const cols = [{ text: executor, x: left + 8, w: width * .40 }, { text: dateTime(run.inicio), x: left + width * .41, w: width * .19 }, { text: dateTime(run.fim), x: left + width * .61, w: width * .19 }, { text: minutesText(run.duracao_minutos), x: left + width * .81, w: width * .17 }];
            doc.fillColor('#263238').font('Helvetica').fontSize(7.5); for (const c of cols) doc.text(c.text, c.x, y + 4, { width: c.w, height: rowHeight - 4, ellipsis: true, lineBreak: false });
            doc.y = y + rowHeight; doc.save().strokeColor('#E6EBEE').lineWidth(.35).moveTo(left + 8, doc.y).lineTo(left + width - 8, doc.y).stroke().restore(); doc.y += 2;
            if (run.status_horario && run.status_horario !== 'VALIDO') { doc.font('Helvetica-Oblique').fontSize(7).fillColor('#8A5A12').text(`Hor\u00e1rio ${run.status_horario === 'INCOMPLETO' ? 'incompleto' : 'inconsistente'}`, left + 12, doc.y, { width: width - 24 }); doc.y += 10; }
          }
        }
        if (doc.y + subtotalHeight > bottom) continuationPage(fleet, osNumber, `${services.length}. ${missing(services.at(-1)?.descricao)}`);
        doc.y += 5; doc.save().fillColor('#F3F6F8').rect(left, doc.y, width, subtotalHeight).fill().restore(); doc.fillColor('#244A64').font('Helvetica-Bold').fontSize(8).text(totalText, left + 8, doc.y + 7, { width: width - 16 }); doc.y += subtotalHeight + 10;
        const nextFleet = groupedEntries[groupIndex + 1]?.[1][0]?.frota;
        if (nextFleet !== first.frota) {
          if (doc.y + 26 > bottom) newInternalPage();
          doc.save().fillColor('#E8F0F4').rect(left, doc.y, width, 22).fill().restore();
          doc.fillColor('#244A64').font('Helvetica-Bold').fontSize(8.5).text(`Total informativo da frota ${fleet}: ${brl(byFleet.get(fleet) ?? 0)}`, left + 8, doc.y + 6, { width: width - 16, lineBreak: false }); doc.y += 26;
        }
      }
      const employeeSectionTitle = 'Consolidação por funcionário';
      ensureInternalSpace(72);
      sectionHeading(employeeSectionTitle, 72);
      const employeeRows = new Map<string, { executions: number; minutes: number; values: number[] }>();
      for (const service of rows) {
        const names = [...new Set((service.execucoes ?? []).map(run => String(run.funcionario ?? '').trim()).filter(Boolean))];
        for (const name of names) {
          const entry = employeeRows.get(name) ?? { executions: 0, minutes: 0, values: [] };
          const runs = (service.execucoes ?? []).filter(run => String(run.funcionario ?? '').trim() === name);
          entry.executions += runs.length;
          entry.minutes += runs.filter(validExecution).reduce((total, run) => total + Number(run.duracao_minutos), 0);
          if (names.length === 1) entry.values.push(money(service.valor));
          employeeRows.set(name, entry);
        }
      }
      drawTable([
        { title: 'Funcionário', width: 180, value: row => String(row.funcionario ?? '') },
        { title: 'Execuções', width: 90, align: 'right', value: row => String(row.execucoes ?? 0) },
        { title: 'Horas registradas', width: 130, align: 'right', value: row => String(row.horas ?? 'Não disponível') },
        { title: 'Valor atribuído', width: 120, align: 'right', value: row => row.valor == null ? 'Não atribuível' : brl(row.valor) },
      ], [...employeeRows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([funcionario, value]) => ({ funcionario, execucoes: value.executions, horas: minutesText(value.minutes), valor: value.values.length ? value.values.reduce((total, item) => total + item, 0) : null })) as MaintenanceReportRow[], { onPageBreak: () => { newInternalPage(); sectionHeading(employeeSectionTitle, 72); } });
    };
    if ((data.filters.natureza ?? data.filters.categoria) === 'MAO_DE_OBRA_INTERNA') {
      renderInternalLabor();
      const pages=doc.bufferedPageRange(); for(let i=pages.start;i<pages.start+pages.count;i+=1){doc.switchToPage(i);doc.fillColor('#607D8B').font('Helvetica').fontSize(7).text(`OS Gestor - P\u00e1gina ${i-pages.start+1}`,left,doc.page.height-28,{lineBreak:false});} doc.end(); return;
    }

    documentHeader();
    const summaryColumns: Column[] = [
      { title: 'Frota', width: 70, value: row => String(row.prefixo ?? '') }, { title: 'Placa', width: 70, value: row => String(row.placa ?? '') }, { title: 'Lanç.', width: 42, align: 'right', value: row => String(row.lancamentos ?? 0) }, { title: 'Peças', width: 82, align: 'right', value: row => brl(row.pecas_externas) }, { title: 'Serviços terceiros', width: 100, align: 'right', value: row => brl(row.servicos_terceiros) }, { title: 'Materiais', width: 92, align: 'right', value: row => brl(row.materiais_almoxarifado) }, { title: 'Mão de obra interna', width: 122, align: 'right', value: row => brl(row.mao_obra_interna) }, { title: 'Total', width: 82, align: 'right', value: row => brl(row.total_efetivo) },
    ];
    const reportTotals = summarizeMaintenanceReport(data.summary);
    const summaryRows = data.summary.map(row => ({ ...row, servicos_terceiros: row.servicos_terceirizados }));
    const summaryTotalRow = buildMaintenanceSummaryTotalRow(data.summary);
    sectionHeading('Resumo por frota'); drawTable(summaryColumns, [...summaryRows, summaryTotalRow], { emphasizeLast: true });

    const grouped = new Map<string, MaintenanceReportRow[]>(); for (const row of data.details) { const key = String(row.frota ?? 'SEM FROTA'); grouped.set(key, [...(grouped.get(key) ?? []), row]); }
    const fleets = [...grouped.entries()];
    const fleetStartMinimum = (firstRow: MaintenanceReportRow): number => 142 + tableRowHeight(firstRow);
    const detailSectionHeadingHeight = 54;
    if (fleets.length) {
      const firstFleetRow = fleets[0]?.[1][0];
      if (firstFleetRow) {
        sectionHeading('Detalhamento dos custos por frota', detailSectionHeadingHeight + fleetStartMinimum(firstFleetRow));
      }
    }
    const drawFleetSeparator = (hasNext: boolean, nextFirstRow: MaintenanceReportRow | undefined) => {
      const separatorHeight = 22;
      const nextFleetMinimum = nextFirstRow ? fleetStartMinimum(nextFirstRow) : 0;
      if (!hasNext || !nextFirstRow || doc.y + separatorHeight + nextFleetMinimum + 6 > bottom) return;
      doc.y += 10;
      const y = doc.y;
      doc.save().strokeColor('#D8E0E5').lineWidth(0.6).moveTo(left, y).lineTo(left + width, y).stroke().restore();
      doc.y += 12;
    };
    fleets.forEach(([fleet, rows], index) => { const first = rows[0] ?? {}; const minimum = fleetStartMinimum(first); sectionHeading(`Frota ${fleet} — Placa ${String(first.placa ?? 'Sem placa')}`, minimum); drawFleetSummary(rows); doc.y += 12; drawTable([{ title: 'Data', width: 54, value: row => date(row.data) }, { title: 'O.S./Doc.', width: 78, value: row => String(row.referencia ?? '') }, { title: 'Descrição / obra', width: 260, value: row => `${String(row.descricao ?? '')}\nObra: ${work(row)}` }, { title: 'Natureza', width: 100, value: row => nature[String(row.categoria)] ?? String(row.categoria ?? '') }, { title: 'Origem', width: 75, value: row => String(row.origem ?? '') }, { title: 'Valor', width: 82, align: 'right', value: row => brl(row.valor) }], rows); drawFleetSeparator(index < fleets.length - 1, fleets[index + 1]?.[1][0]); });
    if (data.shared.length) { sectionHeading('Despesas compartilhadas', 120); drawTable([{ title: 'Data', width: 54, value: row => date(row.data_conta) }, { title: 'Documento', width: 86, value: row => String(row.nota_original ?? row.controle_original ?? '') }, { title: 'Produto / obra / quantidade', width: 190, value: row => `${String(row.produto_original ?? '')}\nObra: ${work(row)}${row.quantidade != null ? `\nQuantidade: ${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 }).format(Number(row.quantidade))}` : ''}` }, { title: 'Categoria', width: 90, value: row => nature[String(row.classificacao)] ?? String(row.classificacao ?? '') }, { title: 'Valor', width: 78, align: 'right', value: row => brl(row.valor_total) }, { title: 'Situação', width: 96, value: row => String(row.despesa_compartilhada_status ?? '') }, { title: 'Tratamento', width: 112, value: row => (row.duplicidade_desconsiderada ? 'Duplicidade desconsiderada' : accountingMaintenanceExclusionLabel(row.motivo_fora_custo_manutencao as AccountingMaintenanceExclusionReason | null)) ?? (row.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' ? 'Aguardando decisão' : row.despesa_compartilhada_status === 'DESCONSIDERADA' ? 'Desconsiderada' : 'Conforme elegibilidade') }], data.shared); }
    const finalSummaryHeight = data.shared.length ? 124 : 92;
    sectionHeading('Resumo financeiro', finalSummaryHeight); doc.font('Helvetica').fontSize(9).fillColor('#263238').text(`Peças externas: ${brl(reportTotals.pecas_externas)}`); doc.text(`Serviços terceirizados: ${brl(reportTotals.servicos_terceirizados)}`); doc.text(`Materiais do almoxarifado: ${brl(reportTotals.materiais_almoxarifado)}`); doc.text(`Total: ${brl(reportTotals.total_efetivo)}`); doc.text(`Mão de obra interna: ${brl(reportTotals.mao_obra_interna)}`); doc.moveDown(.5); doc.font('Helvetica-Bold').text('Despesas compartilhadas elegíveis para manutenção'); doc.font('Helvetica').text(`Aprovadas: ${brl(data.sharedTotals.approvedValue)}`); doc.text(`Pendentes: ${data.sharedTotals.pending} | Desconsideradas: ${data.sharedTotals.disregarded}`);
    if (includeParts) {
      newPage(); documentHeader();
      sectionHeading('Análise de peças — ' + (data.parts.filtros.modo === 'custo' ? 'maior custo' : 'maior consumo'), 100);
      doc.font('Helvetica').fontSize(8).fillColor('#263238').text(partsRankingCaption(data.parts), left, doc.y, { width });
      doc.moveDown(.5).text(`Custo total de peças elegíveis: ${brl(data.parts.custo_total_elegivel)} | Produtos distintos: ${data.parts.produtos_distintos} | Custo dos resultados filtrados: ${brl(data.parts.custo_filtrado)}`, { width });
      for (const warning of data.parts.avisos) doc.moveDown(.3).text(warning, { width });
      doc.moveDown();
      if (data.parts.estado !== 'PRONTO') doc.text(partsEmptyMessages[data.parts.estado], { width });
      else drawTable([
        { title: 'Código', width: 75, value: row => String(row.codigo_produto ?? '—') },
        { title: 'Descrição', width: 225, value: row => String(row.descricao ?? 'Descrição não informada') },
        { title: 'Origem', width: 75, value: row => String(row.origem ?? '') },
        { title: 'Qtd. consumida', width: 70, align: 'right', value: row => row.quantidade_consumida === null ? 'Não confirmada' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 }).format(Number(row.quantidade_consumida)) },
        { title: 'Unidade', width: 70, value: row => String(row.unidade ?? 'Não confirmada') },
        { title: 'Ocorr.', width: 45, align: 'right', value: row => String(row.ocorrencias) },
        { title: 'Custo efetivo', width: 95, align: 'right', value: row => brl(row.custo_total) },
        { title: 'Part. %', width: 70, align: 'right', value: row => Number(row.participacao_percentual).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%' },
      ], data.parts.itens);
    }
    const pages = doc.bufferedPageRange(); for (let i = pages.start; i < pages.start + pages.count; i += 1) { doc.switchToPage(i); doc.fillColor('#607D8B').font('Helvetica').fontSize(7).text(`OS Gestor - Página ${i - pages.start + 1}`, left, doc.page.height - 28, { lineBreak: false }); } doc.end();
  });
}
