import { buildPartsRanking, type PartsRanking, type PartsRankingOptions } from './maintenance-parts-model.js';
import type { ManutencaoFilters } from './manutencao-financeira.service.js';
import { matchesDiverseMaintenanceFilters, sumCurrencyValues } from './maintenance-accounting-eligibility.js';
import { normalizeExecutions, type ExecutionRecord } from './maintenance-execution-model.js';

export type MaintenanceReportRow = Record<string, unknown>;
export function enrichInternalServiceRows(details: MaintenanceReportRow[]): MaintenanceReportRow[] {
  return details.map(row => row.categoria !== 'MAO_DE_OBRA_INTERNA' ? row : { ...row, problema: row.problema ?? null, parecer_tecnico: row.parecer_tecnico ?? null, execucoes: normalizeExecutions((Array.isArray(row.execucoes) ? row.execucoes : []) as ExecutionRecord[]) });
}
export type MaintenanceReportData = { summary: MaintenanceReportRow[]; details: MaintenanceReportRow[]; shared: MaintenanceReportRow[]; sharedTotals: { approved: number; pending: number; disregarded: number; approvedValue: number }; filters: ManutencaoFilters; byWork: MaintenanceReportRow[]; totals: Record<string,string>; parts: PartsRanking };

export function buildMaintenanceReportData(summary: MaintenanceReportRow[], details: MaintenanceReportRow[], sharedResult: MaintenanceReportRow & { itens?: MaintenanceReportRow[] }, filters: MaintenanceReportData['filters'], partsOptions: PartsRankingOptions = {}): MaintenanceReportData {
  details = enrichInternalServiceRows(details);
  const shared = Array.isArray(sharedResult.itens) ? sharedResult.itens : [];
  const allocated = (row: MaintenanceReportRow): boolean => Boolean(row.frota_id) || (typeof row.frota === 'string' && row.frota !== '' && row.frota !== 'Despesas compartilhadas' && row.frota !== 'Shared expenses');
  const approved = shared.filter(row => row.despesa_compartilhada_status === 'APROVADA' && !allocated(row));
  const approvedMaintenance = approved.filter(row => matchesDiverseMaintenanceFilters(row, filters));
  const grouped = new Map<string, MaintenanceReportRow[]>();
  for (const row of details) {
    const key = String(row.obra_id ?? 'SEM_OBRA');
    const rows = grouped.get(key) ?? [];
    rows.push(row);
    grouped.set(key, rows);
  }
  const byWork = [...grouped.values()].map(rows => {
    const sum = (category: string) => sumCurrencyValues(rows.filter(row => row.categoria === category).map(row => row.valor));
    const parts = sum('PECAS_EXTERNAS');
    const services = sum('SERVICOS_TERCEIRIZADOS');
    const materials = sum('MATERIAIS_ALMOXARIFADO');
    const internal = sum('MAO_DE_OBRA_INTERNA');
    return {
      obra_id: rows[0]!.obra_id ?? null, obra_codigo: rows[0]!.obra_codigo ?? null,
      obra_nome: rows[0]!.obra_nome ?? 'Sem obra vinculada', lancamentos: rows.length,
      pecas_externas: parts, servicos_terceirizados: services,
      materiais_almoxarifado: materials, mao_obra_interna: internal,
      total_efetivo: sumCurrencyValues([parts, services, materials]),
      total_gerencial: sumCurrencyValues([parts, services, materials, internal]),
    };
  });
  const aggregate = (key: string) => sumCurrencyValues(summary.map(row => row[key]));
  const totals = Object.fromEntries(['pecas_externas', 'servicos_terceirizados', 'materiais_almoxarifado', 'mao_obra_interna', 'total_efetivo', 'total_gerencial'].map(key => [key, aggregate(key)]));
  return { summary, details, shared, byWork, totals, parts: buildPartsRanking(details, partsOptions, filters.natureza ?? filters.categoria), sharedTotals: { approved: approvedMaintenance.length, pending: shared.filter(row => row.despesa_compartilhada_status === 'AGUARDANDO_DECISAO').length, disregarded: shared.filter(row => row.despesa_compartilhada_status === 'DESCONSIDERADA').length, approvedValue: Number(sumCurrencyValues(approvedMaintenance.map(row => row.valor_total))) }, filters };
}
