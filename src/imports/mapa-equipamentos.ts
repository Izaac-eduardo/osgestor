import * as XLSX from 'xlsx';
import { normalizeSearchText } from '../utils/text.js';

export type MapOccurrence = {
  chave: string;
  aba: string;
  linha: number;
  coluna: string;
  grupo_id: string;
  grupo_tipo: 'OBRA' | 'EQUIPE' | 'TABULAR' | 'INDEFINIDO';
  contexto_original: string;
  frota_original: string;
  obra_original: string;
  dados_originais: Record<string, unknown>;
};

export type MapaRow = MapOccurrence & {
  frota_id?: string;
  obra_id?: string;
  data_efetiva?: string;
  ignorada?: boolean;
  ocorrencias?: MapOccurrence[];
  grupo_duplicidade_id?: string;
  conflito_duplicidade?: boolean;
  frota_correspondencia?: 'EXATA' | 'ALIAS' | 'MANUAL';
};

const normalize = (value: unknown) => normalizeSearchText(String(value ?? '')).replace(/[^A-Z0-9]+/g, ' ').trim();
const fleetHeaders = new Set(['FROTA', 'CODIGO FROTA', 'CODIGO DA FROTA', 'EQUIPAMENTO', 'CODIGO EQUIPAMENTO', 'CODIGO DO EQUIPAMENTO']);
const workHeaders = new Set(['OBRA', 'CODIGO OBRA', 'CODIGO DA OBRA']);
const equipmentCode = /^[A-Z]{1,4}\d{1,3}[A-Z]?$/i;

function sheetStart(sheet: XLSX.WorkSheet) { return sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).s : { r: 0, c: 0 }; }

function sourceSnapshot(row: unknown[], startColumn: number) {
  return Object.fromEntries(row.map((value, index) => [`${XLSX.utils.encode_col(startColumn + index)}:${String(value ?? '')}`, value ?? null]));
}

function explicitWorkContext(sheetName: string, rows: unknown[][]): string | null {
  const sheetTitle = sheetName.match(/(?:equipamentos\s+)?obra\s+(.+)/i)?.[1]?.trim();
  if (sheetTitle) return sheetTitle.replace(/\s+equipe\s+.+$/i, '').trim();
  for (const row of rows.slice(0, 8)) {
    for (const value of row) {
      const text = String(value ?? '').trim();
      const title = text.match(/^obra\s+(.+)/i)?.[1]?.trim();
      if (title) return title.replace(/\s+equipe\s+.+$/i, '').trim();
    }
  }
  return null;
}

function parseTabularSheet(name: string, rows: unknown[][], sheet: XLSX.WorkSheet): MapOccurrence[] | null {
  const headerIndex = rows.findIndex(row => row.some(value => fleetHeaders.has(normalize(value))) && row.some(value => workHeaders.has(normalize(value))));
  if (headerIndex < 0) return null;
  const header = rows[headerIndex]!;
  const fleetColumns = header.flatMap((value, index) => fleetHeaders.has(normalize(value)) ? [index] : []);
  const workColumns = header.flatMap((value, index) => workHeaders.has(normalize(value)) ? [index] : []);
  if (fleetColumns.length !== 1 || workColumns.length !== 1) throw new Error(`Cabeçalhos ambíguos na aba ${name}. Informe uma única coluna de frota e uma de obra.`);
  const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : { s: { r: 0, c: 0 } };
  const output: MapOccurrence[] = [];
  for (let rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex]!;
    if (row.every(value => value == null || String(value).trim() === '')) continue;
    const code = String(row[fleetColumns[0]!] ?? '').trim();
    if (!code) continue;
    const sourceRow = sheetStart(sheet).r + rowIndex + 1;
    output.push({
      chave: `${name}:${sourceRow}:${XLSX.utils.encode_col(range.s.c + fleetColumns[0]!)}`,
      aba: name, linha: sourceRow, coluna: XLSX.utils.encode_col(range.s.c + fleetColumns[0]!),
      grupo_id: normalize(name), grupo_tipo: 'TABULAR', contexto_original: name,
      frota_original: code, obra_original: String(row[workColumns[0]!] ?? '').trim(),
      dados_originais: sourceSnapshot(row, range.s.c),
    });
  }
  return output;
}

function parseVisualSheet(name: string, rows: unknown[][], sheet: XLSX.WorkSheet): MapOccurrence[] {
  const work = explicitWorkContext(name, rows);
  const team = /^equipe\b/i.test(name.trim()) || /\bequipe\s+[^-]+$/i.test(String(rows[0]?.[0] ?? ''));
  if (!work && !team) return [];
  const groupType: MapOccurrence['grupo_tipo'] = work ? 'OBRA' : team ? 'EQUIPE' : 'INDEFINIDO';
  const context = work ? `Obra: ${work}` : team ? `Equipe: ${name}` : name;
  const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : { s: { r: 0, c: 0 } };
  const output: MapOccurrence[] = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex]!;
    for (let columnIndex = 0; columnIndex < row.length; columnIndex++) {
      const value = String(row[columnIndex] ?? '').trim();
      if (!equipmentCode.test(value)) continue;
      const absoluteRow = range.s.r + rowIndex + 1;
      const columnNumber = range.s.c + columnIndex;
      output.push({
        chave: `${name}:${absoluteRow}:${XLSX.utils.encode_col(columnNumber)}`,
        aba: name, linha: absoluteRow, coluna: XLSX.utils.encode_col(columnNumber),
        grupo_id: normalize(`${name} ${work ?? 'EQUIPE'}`) || normalize(name),
        grupo_tipo: groupType, contexto_original: context,
        frota_original: value, obra_original: work ?? '',
        dados_originais: sourceSnapshot(row, range.s.c),
      });
    }
  }
  return output;
}

/** Reads the legacy two-column table and the company visual map without inventing work assignments. */
export function parseMapaEquipamentos(buffer: Buffer): MapaRow[] {
  const book = XLSX.read(buffer, { type: 'buffer', raw: false });
  const result: MapOccurrence[] = [];
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name]!;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: false });
    const tabular = parseTabularSheet(name, rows, sheet);
    result.push(...(tabular ?? parseVisualSheet(name, rows, sheet)));
  }
  if (!result.length) throw new Error('Mapa incompatível: informe cabeçalhos de Frota/Obra ou códigos de equipamentos no formato PREFIXO+NÚMERO.');
  return result;
}
