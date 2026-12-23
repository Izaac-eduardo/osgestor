import { sumCurrencyValues } from './maintenance-accounting-eligibility.js';

export type PartsRankingOptions = {
  modo?: 'custo' | 'consumo'; busca?: string; unidade?: string;
  ordem?: 'asc' | 'desc'; pagina?: number; limite?: number;
};
export type PartsRankingItem = {
  chave: string; codigo_produto: string | null; descricao: string | null; descricoes: string[];
  origem: string; unidade: string | null; unidades_informadas: string[];
  quantidade_consumida: string | null; ocorrencias: number; ocorrencias_sem_quantidade: number;
  custo_total: string; participacao_percentual: number;
};
export type PartsRanking = {
  estado: 'PRONTO' | 'SEM_PECAS' | 'NATUREZA_INCOMPATIVEL' | 'SELECIONE_UNIDADE' | 'SEM_CONSUMO_CONFIAVEL' | 'SEM_RESULTADOS';
  filtros: Required<Omit<PartsRankingOptions, 'unidade'>> & { unidade?: string };
  custo_total_elegivel: string; custo_filtrado: string; produtos_distintos: number;
  produtos_distintos_filtrados: number; ocorrencias_elegiveis: number;
  ocorrencias_sem_unidade: number; ocorrencias_sem_quantidade: number;
  unidades_disponiveis: string[]; total: number; paginas: number; itens: PartsRankingItem[]; avisos: string[];
};
export class PartsRankingError extends Error { readonly statusCode = 400; }
export const partsEmptyMessages: Record<PartsRanking['estado'], string> = {
  PRONTO: '',
  SEM_PECAS: 'Nenhuma peça ou material elegível encontrado para os filtros aplicados.',
  NATUREZA_INCOMPATIVEL: 'A natureza selecionada não representa peças ou materiais. Selecione peças externas, materiais do almoxarifado ou todas as naturezas.',
  SELECIONE_UNIDADE: 'Selecione uma unidade para comparar o consumo. Litros, quilogramas e unidades não são comparados entre si.',
  SEM_CONSUMO_CONFIAVEL: 'Não há unidades e quantidades confirmadas para comparar consumo. Os custos e as ocorrências continuam disponíveis em Maior custo.',
  SEM_RESULTADOS: 'Nenhum produto encontrado para a pesquisa e unidade selecionadas.',
};
export function partsRankingCaption(ranking: PartsRanking): string {
  const filters = ranking.filtros;
  return `Modalidade: ${filters.modo === 'custo' ? 'Maior custo' : 'Maior consumo'} | Unidade: ${filters.unidade === 'SEM_UNIDADE' ? 'Sem unidade confirmada' : filters.unidade ?? 'Todas'} | Pesquisa: ${filters.busca || 'Todos os produtos'} | Ordem: ${filters.ordem === 'desc' ? 'Decrescente' : 'Crescente'} | Página ${filters.pagina} de ${Math.max(1, ranking.paginas)} | ${ranking.total} resultado(s), até ${filters.limite} por página`;
}
const text = (value: unknown): string => value == null ? '' : String(value).normalize('NFKC').trim();
const descriptionKey = (value: unknown): string => text(value).replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
const searchKey = (value: unknown): string => descriptionKey(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const unitKey = (value: unknown): string => text(value).toLocaleUpperCase('pt-BR');
const unknownUnits = new Set(['', '-', '?', 'N/A', 'NA', 'NI', 'N/I', 'SEM UNIDADE', 'NÃO INFORMADA', 'NAO INFORMADA', 'SEM_UNIDADE']);

function scaled(value: unknown, decimals: number): bigint | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text(value));
  if (!match || (match[3]?.length ?? 0) > decimals) return null;
  const amount = BigInt(match[2]!) * 10n ** BigInt(decimals) + BigInt((match[3] ?? '').padEnd(decimals, '0'));
  return match[1] ? -amount : amount;
}
function quantity(value: bigint): string {
  const fraction = String(value % 1000000n).padStart(6, '0').replace(/0+$/, '');
  return String(value / 1000000n) + (fraction ? '.' + fraction : '');
}
export function normalizePartsOptions(options: PartsRankingOptions = {}): PartsRanking['filtros'] {
  if (options.modo !== undefined && !['custo', 'consumo'].includes(options.modo)) throw new PartsRankingError('Modalidade de ranking inválida.');
  if (options.ordem !== undefined && !['asc', 'desc'].includes(options.ordem)) throw new PartsRankingError('Ordenação do ranking inválida.');
  if (options.busca !== undefined && (typeof options.busca !== 'string' || options.busca.length > 120)) throw new PartsRankingError('Pesquisa de produto inválida (máximo de 120 caracteres).');
  if (options.unidade !== undefined && (typeof options.unidade !== 'string' || !options.unidade.trim() || options.unidade.length > 30)) throw new PartsRankingError('Unidade de medida inválida.');
  if (options.pagina !== undefined && (!Number.isSafeInteger(options.pagina) || options.pagina < 1 || options.pagina > 1000000)) throw new PartsRankingError('Página do ranking inválida.');
  if (options.limite !== undefined && ![10, 25, 50, 100].includes(options.limite)) throw new PartsRankingError('Limite do ranking deve ser 10, 25, 50 ou 100.');
  return { modo: options.modo ?? 'custo', busca: options.busca?.trim() ?? '', unidade: options.unidade === undefined ? undefined : unitKey(options.unidade), ordem: options.ordem ?? 'desc', pagina: options.pagina ?? 1, limite: options.limite ?? 10 };
}

export function parsePartsOptions(query: Record<string, unknown>): PartsRankingOptions {
  const result: Record<string, unknown> = {};
  for (const name of ['modo', 'busca', 'unidade', 'ordem', 'pagina', 'limite']) {
    const value = query['pecas_' + name];
    if (value === undefined) continue;
    if (typeof value !== 'string') throw new PartsRankingError('Filtro de peças inválido: ' + name);
    if (name === 'pagina' || name === 'limite') {
      if (!/^\d+$/.test(value)) throw new PartsRankingError('Filtro numérico de peças inválido: ' + name);
      result[name] = Number(value);
    } else result[name] = value;
  }
  return normalizePartsOptions(result as PartsRankingOptions);
}

// Recebe exclusivamente o detalhamento que já passou pelas regras financeiras do relatório.
export function buildPartsRanking(details: Record<string, unknown>[], options: PartsRankingOptions = {}, nature?: string): PartsRanking {
  const filters = normalizePartsOptions(options);
  const eligible = details.filter(row => row.categoria === 'PECAS_EXTERNAS' || row.categoria === 'MATERIAIS_ALMOXARIFADO');
  type Group = { product: string; item: PartsRankingItem; values: unknown[]; consumed: bigint; descriptions: Set<string>; units: Set<string> };
  const groups = new Map<string, Group>();
  let missingUnit = 0, missingQuantity = 0;
  eligible.forEach((row, index) => {
    const origin = text(row.origem);
    const code = row.codigo_produto == null ? null : String(row.codigo_produto).trim() || null;
    const description = text(row.descricao) || null;
    // Não há catálogo de equivalência entre os códigos das duas fontes.
    const product = JSON.stringify([origin, code ? 'CODIGO' : description ? 'DESCRICAO' : 'REGISTRO', code ?? (description ? descriptionKey(description) : text(row.registro_origem_id) || index)]);
    const informedUnit = unitKey(row.unidade);
    const unit = row.unidade_confiavel === true && !unknownUnits.has(informedUnit) ? informedUnit : null;
    const amount = scaled(row.quantidade, 6);
    const reliableQuantity = row.quantidade_confiavel === true && amount !== null && amount >= 0n;
    if (!unit) missingUnit++;
    if (!reliableQuantity) missingQuantity++;
    const key = JSON.stringify([product, unit]);
    let group = groups.get(key);
    if (!group) {
      group = { product, item: { chave: key, codigo_produto: code, descricao: description, descricoes: [], origem: origin, unidade: unit, unidades_informadas: [], quantidade_consumida: null, ocorrencias: 0, ocorrencias_sem_quantidade: 0, custo_total: '0.00', participacao_percentual: 0 }, values: [], consumed: 0n, descriptions: new Set(), units: new Set() };
      groups.set(key, group);
    }
    group.item.ocorrencias++;
    if (!reliableQuantity) group.item.ocorrencias_sem_quantidade++;
    else group.consumed += amount!;
    group.values.push(row.valor);
    if (description) group.descriptions.add(description);
    if (informedUnit) group.units.add(informedUnit);
  });
  const totalCost = sumCurrencyValues(eligible.map(row => row.valor));
  const denominator = scaled(totalCost, 2)!;
  for (const group of groups.values()) {
    group.item.custo_total = sumCurrencyValues(group.values);
    group.item.descricoes = [...group.descriptions].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    group.item.descricao = group.item.descricoes[0] ?? null;
    group.item.unidades_informadas = [...group.units].sort();
    if (group.item.unidade && group.item.ocorrencias_sem_quantidade === 0) group.item.quantidade_consumida = quantity(group.consumed);
    const numerator = scaled(group.item.custo_total, 2)! * 10000n;
    const absolute = numerator < 0n ? -numerator : numerator;
    group.item.participacao_percentual = denominator > 0n ? Number((absolute + denominator / 2n) / denominator) / 100 * (numerator < 0n ? -1 : 1) : 0;
  }
  const units = [...new Set([...groups.values()].map(group => group.item.unidade).filter((unit): unit is string => unit !== null))].sort();
  if (filters.modo === 'consumo' && !filters.unidade && units.length === 1) filters.unidade = units[0];
  let state: PartsRanking['estado'] = 'PRONTO';
  if (nature && !['PECAS_EXTERNAS', 'MATERIAIS_ALMOXARIFADO'].includes(nature)) state = 'NATUREZA_INCOMPATIVEL';
  else if (!eligible.length) state = 'SEM_PECAS';
  else if (filters.modo === 'consumo' && ![...groups.values()].some(group => group.item.quantidade_consumida !== null)) state = 'SEM_CONSUMO_CONFIAVEL';
  else if (filters.modo === 'consumo' && (!filters.unidade || filters.unidade === 'SEM_UNIDADE')) state = 'SELECIONE_UNIDADE';
  const search = searchKey(filters.busca);
  const filtered = state === 'PRONTO' ? [...groups.values()].filter(group =>
    (!search || searchKey(group.item.codigo_produto).includes(search) || searchKey(group.item.descricao).includes(search) || group.item.descricoes.some(description => searchKey(description).includes(search)))
    && (!filters.unidade || (filters.unidade === 'SEM_UNIDADE' ? group.item.unidade === null : group.item.unidade === filters.unidade))
    && (filters.modo !== 'consumo' || group.item.quantidade_consumida !== null)) : [];
  filtered.sort((a, b) => {
    const aValue = scaled(filters.modo === 'custo' ? a.item.custo_total : a.item.quantidade_consumida, filters.modo === 'custo' ? 2 : 6)!;
    const bValue = scaled(filters.modo === 'custo' ? b.item.custo_total : b.item.quantidade_consumida, filters.modo === 'custo' ? 2 : 6)!;
    const direction = filters.ordem === 'desc' ? -1 : 1;
    return (aValue < bValue ? -1 : aValue > bValue ? 1 : 0) * direction || a.item.chave.localeCompare(b.item.chave, 'pt-BR');
  });
  if (state === 'PRONTO' && !filtered.length) state = 'SEM_RESULTADOS';
  const pages = Math.ceil(filtered.length / filters.limite);
  filters.pagina = Math.min(filters.pagina, Math.max(1, pages));
  const start = (filters.pagina - 1) * filters.limite;
  const warnings = ['Códigos de O.S. e contabilidade permanecem separados; não há equivalência comprovada entre as fontes.'];
  if (missingUnit) warnings.push(missingUnit + ' ocorrência(s) sem unidade confirmada: custo e ocorrências disponíveis; consumo não calculado.');
  if (missingQuantity) warnings.push(missingQuantity + ' ocorrência(s) sem quantidade confirmada. Quantidades incompletas ou inferidas não entram no ranking de consumo.');
  return {
    estado: state, filtros: filters, custo_total_elegivel: totalCost, custo_filtrado: sumCurrencyValues(filtered.map(group => group.item.custo_total)),
    produtos_distintos: new Set([...groups.values()].map(group => group.product)).size,
    produtos_distintos_filtrados: new Set(filtered.map(group => group.product)).size,
    ocorrencias_elegiveis: eligible.length, ocorrencias_sem_unidade: missingUnit, ocorrencias_sem_quantidade: missingQuantity,
    unidades_disponiveis: units, total: filtered.length, paginas: pages, itens: filtered.slice(start, start + filters.limite).map(group => group.item), avisos: warnings,
  };
}
