import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { buildPartsRanking, parsePartsOptions, PartsRankingError } from '../src/services/maintenance-parts-model.js';
import { buildMaintenanceReportData } from '../src/services/manutencao-financeira-report-model.js';
import { renderMaintenanceExcel } from '../src/services/manutencao-financeira-excel.service.js';
import { renderMaintenancePdf } from '../src/services/manutencao-financeira-pdf.service.js';

const row = (overrides: Record<string, unknown> = {}) => ({ registro_origem_id: 'p1', codigo_produto: '001', descricao: 'Filtro de óleo', categoria: 'MATERIAIS_ALMOXARIFADO', origem: 'OS', unidade: 'UN', unidade_confiavel: true, quantidade: '2.5', quantidade_confiavel: true, valor: '100.10', ...overrides });

test('prioriza código original, preserva zeros e separa códigos distintos com descrições semelhantes', () => {
  const data = buildPartsRanking([row(), row({ registro_origem_id: 'p2', descricao: 'Filtro novo', valor: '20.20' }), row({ codigo_produto: '1', descricao: 'Filtro de óleo' }), row({ codigo_produto: '002', descricao: 'Filtro de oleo' })]);
  assert.equal(data.produtos_distintos, 3);
  const item = data.itens.find(item => item.codigo_produto === '001')!;
  assert.equal(item.custo_total, '120.30'); assert.equal(item.quantidade_consumida, '5'); assert.equal(item.ocorrencias, 2);
  assert.equal(item.descricoes.length, 2);
});
test('descrição normalizada é alternativa estrita sem agrupamento por semelhança', () => {
  const data = buildPartsRanking([row({ codigo_produto: null, descricao: '  Filtro   A ' }), row({ codigo_produto: null, descricao: 'filtro a' }), row({ codigo_produto: null, descricao: 'Filtro-A' }), row({ codigo_produto: null, descricao: 'Filtro AB' })]);
  assert.equal(data.produtos_distintos, 3);
  assert.equal(data.itens.find(item => item.ocorrencias === 2)!.custo_total, '200.20');
});
test('mesmo código em O.S. e contabilidade não comprova equivalência entre catálogos', () => {
  const data = buildPartsRanking([row(), row({ origem: 'CONTABILIDADE', categoria: 'PECAS_EXTERNAS', unidade: null, unidade_confiavel: false })]);
  assert.equal(data.produtos_distintos, 2); assert.equal(data.itens.length, 2);
  assert.equal(data.custo_total_elegivel, '200.20');
});
test('registro com código nunca é agregado ao registro sem código apenas pela descrição', () => {
  assert.equal(buildPartsRanking([row(), row({ codigo_produto: null })]).produtos_distintos, 2);
});
test('registros sem código nem descrição permanecem distintos, sem inventar identificação', () => {
  const data = buildPartsRanking([row({ codigo_produto: null, descricao: null }), row({ codigo_produto: null, descricao: null, registro_origem_id: 'p2' })]);
  assert.equal(data.produtos_distintos, 2);
  assert.ok(data.itens.every(item => item.codigo_produto === null && item.descricao === null));
});
test('quantidade consumida é soma decimal exata e difere da contagem de ocorrências', () => {
  const data = buildPartsRanking([row({ quantidade: '0.1' }), row({ quantidade: '0.2' })]);
  assert.equal(data.itens[0]!.quantidade_consumida, '0.3');
  assert.equal(data.itens[0]!.ocorrencias, 2);
});
test('unidades incompatíveis não são somadas nem disputam uma mesma ordenação por consumo', () => {
  const rows = [row({ unidade: 'UN', quantidade: '2' }), row({ unidade: 'L', quantidade: '99' }), row({ unidade: 'KG', quantidade: '50' })];
  const cost = buildPartsRanking(rows);
  assert.equal(cost.produtos_distintos, 1); assert.equal(cost.itens.length, 3);
  assert.equal(buildPartsRanking(rows, { modo: 'consumo' }).estado, 'SELECIONE_UNIDADE');
  const consumption = buildPartsRanking(rows, { modo: 'consumo', unidade: 'L' });
  assert.equal(consumption.itens.length, 1); assert.equal(consumption.itens[0]!.quantidade_consumida, '99');
  assert.equal(consumption.custo_total_elegivel, '300.30');
});
test('unidade ausente ou inferida não recebe UN fictício nem quantidade consumida presumida', () => {
  const data = buildPartsRanking([row({ unidade: null }), row({ unidade_confiavel: false, quantidade_confiavel: false })]);
  assert.equal(data.itens[0]!.unidade, null); assert.equal(data.itens[0]!.quantidade_consumida, null);
  assert.equal(data.ocorrencias_sem_unidade, 2); assert.equal(data.ocorrencias_sem_quantidade, 1);
  assert.equal(buildPartsRanking([row({ unidade_confiavel: false })], { modo: 'consumo' }).estado, 'SEM_CONSUMO_CONFIAVEL');
});
test('quantidade incompleta preserva custo e ocorrências sem apresentar soma parcial como consumo total', () => {
  const rows = [row(), row({ quantidade: null })];
  const data = buildPartsRanking(rows);
  assert.equal(data.itens[0]!.quantidade_consumida, null); assert.equal(data.itens[0]!.custo_total, '200.20');
  assert.equal(data.itens[0]!.ocorrencias_sem_quantidade, 1);
  assert.equal(buildPartsRanking(rows, { modo: 'consumo' }).estado, 'SEM_CONSUMO_CONFIAVEL');
});
test('maior custo usa precisão de centavos e admite ordenação crescente', () => {
  const rows = [row({ codigo_produto: 'A', valor: '90071992547409.91' }), row({ codigo_produto: 'B', valor: '90071992547409.92' })];
  assert.equal(buildPartsRanking(rows).itens[0]!.codigo_produto, 'B');
  assert.equal(buildPartsRanking(rows, { ordem: 'asc' }).itens[0]!.codigo_produto, 'A');
});
test('maior consumo ordena quantidades, sem substituir quantidade por ocorrências ou custo', () => {
  const rows = [row({ codigo_produto: 'A', quantidade: '5', valor: '100' }), row({ codigo_produto: 'A', quantidade: '5', valor: '100' }), row({ codigo_produto: 'B', quantidade: '30', valor: '1' })];
  const data = buildPartsRanking(rows, { modo: 'consumo' });
  assert.equal(data.filtros.unidade, 'UN'); assert.equal(data.itens[0]!.codigo_produto, 'B'); assert.equal(data.itens[0]!.ocorrencias, 1);
});
test('participação mantém denominador de todas as peças elegíveis antes da pesquisa e unidade', () => {
  const data = buildPartsRanking([row({ codigo_produto: 'A', valor: '50', unidade: 'UN' }), row({ codigo_produto: 'B', valor: '150', unidade: 'L' })], { busca: 'A', unidade: 'UN' });
  assert.equal(data.custo_total_elegivel, '200.00'); assert.equal(data.custo_filtrado, '50.00');
  assert.equal(data.itens[0]!.participacao_percentual, 25);
});
test('pesquisa por código e descrição contempla acentos sem alterar os grupos', () => {
  const rows = [row({ codigo_produto: 'F001', descricao: 'Óleo hidráulico' }), row({ codigo_produto: 'F002', descricao: 'Filtro' })];
  assert.equal(buildPartsRanking(rows, { busca: 'oleo' }).itens[0]!.codigo_produto, 'F001');
  assert.equal(buildPartsRanking(rows, { busca: 'F002' }).itens.length, 1);
  assert.equal(buildPartsRanking(rows, { busca: 'Inexistente' }).estado, 'SEM_RESULTADOS');
});
test('dez primeiros e paginação permitem consultar todos com ordenação determinística', () => {
  const rows = Array.from({ length: 25 }, (_, index) => row({ codigo_produto: String(index).padStart(2, '0'), valor: String(index + 1) }));
  const first = buildPartsRanking(rows), second = buildPartsRanking(rows, { pagina: 2 }), third = buildPartsRanking(rows, { pagina: 3 });
  assert.equal(first.itens.length, 10); assert.equal(first.paginas, 3); assert.equal(first.itens[0]!.codigo_produto, '24');
  assert.equal(second.itens.length, 10); assert.equal(third.itens.length, 5);
  assert.equal(new Set([...first.itens, ...second.itens, ...third.itens].map(item => item.chave)).size, 25);
});
test('somente peças e materiais do detalhamento elegível entram na análise', () => {
  const data = buildPartsRanking([row(), row({ origem: 'CONTABILIDADE', categoria: 'PECAS_EXTERNAS', valor: '50' }), row({ categoria: 'SERVICOS_TERCEIRIZADOS', valor: '999' }), row({ categoria: 'MAO_DE_OBRA_INTERNA', valor: '888' }), row({ categoria: 'PENDENTE', valor: '777' })]);
  assert.equal(data.custo_total_elegivel, '150.10'); assert.equal(data.ocorrencias_elegiveis, 2);
  assert.equal(buildPartsRanking([], {}, 'MAO_DE_OBRA_INTERNA').estado, 'NATUREZA_INCOMPATIVEL');
  assert.equal(buildPartsRanking([]).estado, 'SEM_PECAS');
});
test('filtros HTTP rejeitam arrays, enumerações e limites inválidos', () => {
  for (const query of [{ pecas_modo: 'valor' }, { pecas_pagina: '0' }, { pecas_limite: '1000' }, { pecas_pagina: '1.5' }, { pecas_busca: ['A', 'B'] }, { pecas_ordem: 'sql' }, { pecas_unidade: '' }]) assert.throws(() => parsePartsOptions(query), PartsRankingError);
  assert.equal(parsePartsOptions({ pecas_modo: 'consumo', pecas_unidade: 'kg', pecas_limite: '25' }).unidade, 'KG');
});
test('análise não altera os lançamentos financeiros ou os filtros recebidos', () => {
  const rows = [Object.freeze(row())]; const options = Object.freeze({ modo: 'custo' as const });
  const snapshot = structuredClone(rows);
  buildPartsRanking(Object.freeze(rows) as unknown as Record<string, unknown>[], options);
  assert.deepEqual(rows, snapshot); assert.deepEqual(options, { modo: 'custo' });
});
test('Excel e PDF opcionais usam a mesma página do ranking sem alterar exportação tradicional', async () => {
  const rows = [row(), row({ codigo_produto: '002', valor: '50' })];
  const data = buildMaintenanceReportData([], rows, { itens: [] }, { data_inicio: '2029-01-01', data_fim: '2029-01-31' }, { busca: '001' });
  const traditional = new ExcelJS.Workbook(); await traditional.xlsx.load(await renderMaintenanceExcel(data));
  assert.equal(traditional.getWorksheet('Análise de Peças'), undefined);
  const book = new ExcelJS.Workbook(); await book.xlsx.load(await renderMaintenanceExcel(data, true));
  const sheet = book.getWorksheet('Análise de Peças')!;
  const header = sheet.getRows(1, sheet.rowCount)!.find(row => row.getCell(1).value === 'Código')!.number;
  assert.equal(sheet.getCell(header + 1, 1).value, '001');
  assert.equal(sheet.getCell(header + 1, 4).value, 2.5);
  assert.equal(sheet.getCell(header + 1, 6).value, 1);
  assert.equal(sheet.getCell(header + 1, 7).value, 100.1);
  assert.equal(sheet.getCell(header + 1, 8).value, data.parts.itens[0]!.participacao_percentual);
  assert.equal(sheet.rowCount - header, 1);
  const standardPdf = await renderMaintenancePdf(data), rankingPdf = await renderMaintenancePdf(data, true);
  assert.equal(rankingPdf.subarray(0, 4).toString(), '%PDF');
  const pages = (buffer: Buffer) => (buffer.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
  assert.ok(pages(rankingPdf) > pages(standardPdf));
});
