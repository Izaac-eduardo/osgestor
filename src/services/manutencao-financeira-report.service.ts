import type { PartsRankingOptions } from './maintenance-parts-model.js';
export type MaintenanceExportOptions = { incluir_pecas?: boolean; ranking?: PartsRankingOptions };
import type { ManutencaoFilters } from './manutencao-financeira.service.js';
import { buildMaintenanceReportData, type MaintenanceReportData, type MaintenanceReportRow } from './manutencao-financeira-report-model.js';
import { renderMaintenanceExcel } from './manutencao-financeira-excel.service.js';
import { renderMaintenancePdf } from './manutencao-financeira-pdf.service.js';
import { pool } from '../config/database.js';

export async function reportData(filters: ManutencaoFilters, partsOptions: PartsRankingOptions = {}): Promise<MaintenanceReportData> {
  const { getDespesasCompartilhadas, getManutencaoDetalhes, getManutencaoPorFrota, getManutencaoTotais } = await import('./manutencao-financeira.service.js');
  const client = await pool.connect();
  try {
    // A tela e os exportadores recebem uma fotografia consistente das mesmas fontes.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const summary = await getManutencaoPorFrota(filters, client);
    const details = await getManutencaoDetalhes(filters, client);
    const shared = await getDespesasCompartilhadas(filters, client);
    const totals = await getManutencaoTotais(filters, client);
    const labels = { ...filters };
    if (filters.obra_id) {
      const work = (await client.query('SELECT codigo,nome FROM obras WHERE id=$1', [filters.obra_id])).rows[0];
      labels.obra_label = work ? `${work.codigo} · ${work.nome}` : filters.obra_id;
    }
    if (filters.frota_id) {
      const fleet = (await client.query('SELECT codigo FROM frotas WHERE id=$1', [filters.frota_id])).rows[0];
      labels.frota_label = fleet?.codigo ?? filters.frota_id;
    }
    const orderedSummary = (summary as MaintenanceReportRow[]).slice().sort((a, b) => Number(b.total_efetivo ?? 0) - Number(a.total_efetivo ?? 0) || String(a.prefixo ?? '').localeCompare(String(b.prefixo ?? '')));
    const result = buildMaintenanceReportData(orderedSummary, details as MaintenanceReportRow[], shared as MaintenanceReportRow & { itens?: MaintenanceReportRow[] }, labels, partsOptions);
    result.totals = totals;
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function exportMaintenanceExcelFromData(data: MaintenanceReportData, includeParts = false): Promise<Buffer> { return renderMaintenanceExcel(data, includeParts); }
export async function exportMaintenanceExcel(filters: ManutencaoFilters, options: MaintenanceExportOptions = {}): Promise<Buffer> { return exportMaintenanceExcelFromData(await reportData(filters, options.ranking), options.incluir_pecas); }
export function exportMaintenancePdfFromData(data: MaintenanceReportData, includeParts = false): Promise<Buffer> { return renderMaintenancePdf(data, includeParts); }
export async function exportMaintenancePdf(filters: ManutencaoFilters, options: MaintenanceExportOptions = {}): Promise<Buffer> { return exportMaintenancePdfFromData(await reportData(filters, options.ranking), options.incluir_pecas); }
