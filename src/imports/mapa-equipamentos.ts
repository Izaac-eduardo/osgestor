import * as XLSX from 'xlsx';
import { normalizeSearchText } from '../utils/text.js';

export type MapOccurrence = {
  chave: string; aba: string; linha: number; coluna: string; grupo_id: string;
  grupo_tipo: 'OBRA' | 'EQUIPE' | 'TABULAR' | 'INDEFINIDO'; contexto_original: string;
  frota_original: string; obra_original: string; dados_originais: Record<string, unknown>;
  motivo_ignorada?: string;
};
export type MapaRow = MapOccurrence & {
  frota_id?: string; obra_id?: string; data_efetiva?: string; ignorada?: boolean;
  ocorrencias?: MapOccurrence[]; grupo_duplicidade_id?: string; conflito_duplicidade?: boolean;
  frota_correspondencia?: 'EXATA' | 'ALIAS' | 'MANUAL';
  obra_correspondencia?: 'EXATA' | 'ALIAS' | 'MANUAL';
};

const normalize = (value: unknown) => normalizeSearchText(String(value ?? '')).replace(/[^A-Z0-9]+/g, ' ').trim();
const fleetHeaders = new Set(['FROTA', 'CODIGO FROTA', 'CODIGO DA FROTA', 'EQUIPAMENTO', 'CODIGO EQUIPAMENTO', 'CODIGO DO EQUIPAMENTO']);
const workHeaders = new Set(['OBRA', 'CODIGO OBRA', 'CODIGO DA OBRA']);
const equipmentCode = /^[A-Z]{1,4}\d{1,3}[A-Z]?$/i;
const genericIdentifiers = new Set(['LOCADO', 'LOCADA', 'PROPRIO']);
const MAX_FILE_BYTES = 20 * 1024 * 1024, MAX_SHEETS = 100, MAX_DECLARED_CELLS = 5_000_000, MAX_POPULATED_CELLS = 500_000, MAX_OCCURRENCES = 100_000;
type SparseRow = { row: number; cells: Map<number, unknown> };

function cellValue(cell: XLSX.CellObject): unknown { return cell.w ?? cell.v ?? null; }

/** Reads only populated cells. Never allocates an array for every coordinate in !ref. */
function sparseRows(sheetName: string, sheet: XLSX.WorkSheet): SparseRow[] {
  const ref = sheet['!ref']; if (!ref) return [];
  const range = XLSX.utils.decode_range(ref), declaredRows = range.e.r - range.s.r + 1, declaredColumns = range.e.c - range.s.c + 1;
  if (declaredRows <= 0 || declaredColumns <= 0) throw new Error(`Intervalo inválido na aba ${sheetName}: ${ref}.`);
  const byRow = new Map<number, Map<number, unknown>>(); let populated = 0;
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    const address = XLSX.utils.decode_cell(key); if (address.r < range.s.r || address.r > range.e.r || address.c < range.s.c || address.c > range.e.c) continue;
    const value = cellValue(sheet[key] as XLSX.CellObject); if (value == null || String(value).trim() === '') continue;
    if (++populated > MAX_POPULATED_CELLS) throw new Error(`Aba ${sheetName} possui células preenchidas demais para análise segura (limite ${MAX_POPULATED_CELLS}).`);
    let row = byRow.get(address.r); if (!row) { row = new Map(); byRow.set(address.r, row); } row.set(address.c, value);
  }
  return [...byRow.entries()].sort(([a], [b]) => a - b).map(([row, cells]) => ({ row, cells }));
}

function sourceSnapshot(cells: Map<number, unknown>) { return Object.fromEntries([...cells.entries()].map(([column, value]) => [`${XLSX.utils.encode_col(column)}:${String(value ?? '')}`, value ?? null])); }

function explicitWorkContext(sheetName: string, rows: SparseRow[]): string | null {
  const sheetTitle = sheetName.match(/(?:equipamentos\s+)?obra\s+(.+)/i)?.[1]?.trim(); if (sheetTitle) return sheetTitle.replace(/\s+equipe\s+.+$/i, '').trim();
  for (const row of rows.slice(0, 8)) for (const value of row.cells.values()) { const title = String(value ?? '').trim().match(/^obra\s+(.+)/i)?.[1]?.trim(); if (title) return title.replace(/\s+equipe\s+.+$/i, '').trim(); }
  return null;
}

function parseTabularSheet(name: string, rows: SparseRow[]): MapOccurrence[] | null {
  const header = rows.find(item => [...item.cells.values()].some(value => fleetHeaders.has(normalize(value))) && [...item.cells.values()].some(value => workHeaders.has(normalize(value)))); if (!header) return null;
  const fleetColumns = [...header.cells.entries()].filter(([, value]) => fleetHeaders.has(normalize(value))).map(([index]) => index), workColumns = [...header.cells.entries()].filter(([, value]) => workHeaders.has(normalize(value))).map(([index]) => index);
  if (fleetColumns.length !== 1 || workColumns.length !== 1) throw new Error(`Cabeçalhos ambíguos na aba ${name}. Informe uma única coluna de frota e uma de obra.`);
  const output: MapOccurrence[] = [], headerIndex = rows.indexOf(header);
  for (let i = headerIndex + 1; i < rows.length; i++) { const row = rows[i]!, code = String(row.cells.get(fleetColumns[0]!) ?? '').trim(); if (!code) continue; const sourceRow = row.row + 1;
    const generic = genericIdentifiers.has(normalize(code));
    output.push({ chave: `${name}:${sourceRow}:${XLSX.utils.encode_col(fleetColumns[0]!)}`, aba: name, linha: sourceRow, coluna: XLSX.utils.encode_col(fleetColumns[0]!), grupo_id: normalize(name), grupo_tipo: 'TABULAR', contexto_original: name, frota_original: code, obra_original: String(row.cells.get(workColumns[0]!) ?? '').trim(), dados_originais: sourceSnapshot(row.cells), ...(generic ? { ignorada: true, motivo_ignorada: 'Identificação genérica LOCADO/LOCADA/PRÓPRIO; não representa equipamento único.' } : {}) });
  } return output;
}

function parseVisualSheet(name: string, rows: SparseRow[]): MapOccurrence[] {
  const work = explicitWorkContext(name, rows), team = /^equipe\b/i.test(name.trim()) || /\bequipe\s+[^-]+$/i.test(String(rows[0]?.cells.values().next().value ?? '')); if (!work && !team) return [];
  const groupType: MapOccurrence['grupo_tipo'] = work ? 'OBRA' : team ? 'EQUIPE' : 'INDEFINIDO', context = work ? `Obra: ${work}` : team ? `Equipe: ${name}` : name, output: MapOccurrence[] = [];
  for (const row of rows) for (const [columnNumber, raw] of row.cells) { const value = String(raw ?? '').trim(); if (!equipmentCode.test(value)) continue; const absoluteRow = row.row + 1;
    const generic = genericIdentifiers.has(normalize(value));
    output.push({ chave: `${name}:${absoluteRow}:${XLSX.utils.encode_col(columnNumber)}`, aba: name, linha: absoluteRow, coluna: XLSX.utils.encode_col(columnNumber), grupo_id: normalize(`${name} ${work ?? 'EQUIPE'}`) || normalize(name), grupo_tipo: groupType, contexto_original: context, frota_original: value, obra_original: work ?? '', dados_originais: sourceSnapshot(row.cells), ...(generic ? { ignorada: true, motivo_ignorada: 'Identificação genérica LOCADO/LOCADA/PRÓPRIO; não representa equipamento único.' } : {}) });
  } return output;
}

/** Supports tabular and visual maps while keeping source coordinates and avoiding dense ranges. */
export function parseMapaEquipamentos(buffer: Buffer): MapaRow[] {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error('Arquivo vazio ou inválido. Envie uma planilha XLS ou XLSX.'); if (buffer.length > MAX_FILE_BYTES) throw new Error(`Arquivo excede o limite seguro de ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const book = XLSX.read(buffer, { type: 'buffer', raw: false }); if (book.SheetNames.length > MAX_SHEETS) throw new Error(`A planilha possui abas demais (limite ${MAX_SHEETS}).`); const result: MapOccurrence[] = [];
  const knownEquipmentSheet = book.SheetNames.find(name => normalize(name) === 'MAPA DE EQUIPAMENTOS');
  const sheetNames = knownEquipmentSheet ? [knownEquipmentSheet] : book.SheetNames.filter(name => normalize(name) !== 'OBRA E QUEM ESTA');
  for (const name of sheetNames) { const rows = sparseRows(name, book.Sheets[name]!); result.push(...(parseTabularSheet(name, rows) ?? parseVisualSheet(name, rows))); if (result.length > MAX_OCCURRENCES) throw new Error(`A planilha possui mais de ${MAX_OCCURRENCES} equipamentos candidatos; divida o arquivo em partes.`); }
  if (!result.length) throw new Error('Mapa incompatível: informe cabeçalhos de Frota/Obra ou códigos de equipamentos no formato PREFIXO+NÚMERO.');
  if (!result.length) throw new Error('Mapa incompatÃ­vel: informe cabeÃ§alhos de Frota/Obra ou cÃ³digos de equipamentos no formato PREFIXO+NÃšMERO.'); return result;
}
