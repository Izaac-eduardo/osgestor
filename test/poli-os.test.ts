import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { addPending, findFleetId, parsePoliOs, matchPreview, classifyItemType, classifyImportedService, classifyImportedServiceForDescription, classifyNatureza, classifyCategory, classifyCategoryWithNatureza, isPreventiveReviewService, isRastreamentoDeFrota, mapStatus, naturezaExclusivaDosServicos, productUnit, matchObraId, refreshNaturezaFromServiceClassifications, resolveManualStatus } from '../src/imports/poli-os.js';
import { normalizeSearchText } from '../src/utils/text.js';
import { normalizeFleetCode } from '../src/utils/frotas.js';
import { nextObraCodigo } from '../src/services/obras.service.js';
import { consolidateExecutions, decideExecution, type ReconcileOrderContext } from '../src/services/reconciliacao-execucoes.service.js';
import { buildOsUpdateDiff, orderUpdateSql, SynchronizationConflictError, type ExistingOsSnapshot } from '../src/services/sincronizacao-os.service.js';
import type { ParsedOs } from '../src/imports/poli-os.js';

const aTilde = String.fromCharCode(227);
const oAcute = String.fromCharCode(211);
const eCirc = String.fromCharCode(234);

const syncCurrent = (overrides: Partial<ExistingOsSnapshot> = {}): ExistingOsSnapshot => ({
  id: 'os-1', numeroOs: 10, obraId: 'obra-1', obra: 'Obra', frotaId: 'frota-1', frota: 'ABC', natureza: 'INTERNA', categoria: 'OUTROS', status: 'ABERTA', problema: null, dataFechamento: null, servicos: [], produtos: [], execucoes: [], ...overrides,
});
const syncParsed = (overrides: Partial<ParsedOs> = {}): ParsedOs => ({ numeroOs: 10, data: '2026-09-14', cliente: null, frotaOriginal: 'ABC', parecerOriginal: 'Obra', funcionarioAbertura: null, problema: null, natureza: 'INTERNA', categoriaServico: 'OUTROS', status: 'ABERTA', statusOriginal: 'ABERTA', statusOrigem: 'AUTOMATICO', itens: [], execucoes: [], statusPreview: 'NOVA', pendencias: [], origem: 'teste', ...overrides });

test('categoria NULL não apaga informação conhecida durante sincronização', () => {
  const incomingNull = syncParsed({ categoriaServico: null });
  assert.equal(buildOsUpdateDiff(incomingNull, syncCurrent({ categoria: 'MECANICA' })).estado, 'SEM_ALTERACOES');
  assert.equal(buildOsUpdateDiff(incomingNull, syncCurrent({ categoria: 'OUTROS' })).estado, 'SEM_ALTERACOES');
  assert.equal(buildOsUpdateDiff(incomingNull, syncCurrent({ categoria: null })).estado, 'SEM_ALTERACOES');
  const fillsUnknown = buildOsUpdateDiff(syncParsed({ categoriaServico: 'MECANICA' }), syncCurrent({ categoria: null }));
  assert.deepEqual(fillsUnknown.categoria, { atual: null, novo: 'MECANICA' });
  assert.equal(fillsUnknown.podeAtualizarAutomaticamente, true);
});

test('persistência da sincronização tipa parâmetros opcionais e evita 42P08', () => {
  assert.match(orderUpdateSql, /status=\$1::varchar\(30\)/);
  assert.match(orderUpdateSql, /categoria_servico=\$2::varchar\(50\)/);
  assert.match(orderUpdateSql, /observacoes=\$3::text/);
  assert.match(orderUpdateSql, /data_fechamento=\$4::date/);
  assert.doesNotMatch(orderUpdateSql, /CURRENT_DATE/);
  assert.match(orderUpdateSql, /WHERE id=\$5::uuid/);
  const diff = buildOsUpdateDiff(syncParsed({ status: 'FINALIZADA', categoriaServico: 'BORRACHARIA', problema: null }), syncCurrent({ status: 'FINALIZADA', categoria: 'OUTROS', problema: null }));
  assert.equal(diff.estado, 'ATUALIZACAO_DISPONIVEL');
  assert.equal(diff.categoria?.atual, 'OUTROS');
  assert.equal(diff.categoria?.novo, 'BORRACHARIA');
  assert.equal(diff.status, undefined);
});

test('diff de sincronização é aditivo, seguro e idempotente', () => {
  const parsed = syncParsed({ status: 'FINALIZADA', categoriaServico: 'MECANICA', problema: 'Troca de correia', itens: [{ descricao: 'Filtro', quantidade: 1, valorUnitario: 20, total: 20, unidade: 'UN', tipo: 'PRODUTO' }] });
  const diff = buildOsUpdateDiff(parsed, syncCurrent());
  assert.equal(diff.estado, 'ATUALIZACAO_DISPONIVEL');
  assert.equal(diff.podeAtualizarAutomaticamente, true);
  assert.equal(diff.novosProdutos.length, 1);
  assert.equal(buildOsUpdateDiff(parsed, syncCurrent({ status: 'FINALIZADA', categoria: 'MECANICA', problema: 'Troca de correia', produtos: [{ id: 'p', descricao: 'Filtro', quantidade: 1, unidade: 'UN', valorUnitario: 20 }] })).estado, 'SEM_ALTERACOES');
});

test('diff de sincronização manda regressões e alterações de item para revisão', () => {
  assert.equal(buildOsUpdateDiff(syncParsed({ status: 'ABERTA' }), syncCurrent({ status: 'FINALIZADA' })).estado, 'REQUER_REVISAO');
  assert.equal(buildOsUpdateDiff(syncParsed({ categoriaServico: 'OUTROS' }), syncCurrent({ categoria: 'MECANICA' })).estado, 'REQUER_REVISAO');
  assert.equal(buildOsUpdateDiff(syncParsed({ itens: [{ descricao: 'Filtro', quantidade: 2, valorUnitario: 20, total: 40, unidade: 'UN', tipo: 'PRODUTO' }] }), syncCurrent({ produtos: [{ id: 'p', descricao: 'Filtro', quantidade: 1, unidade: 'UN', valorUnitario: 20 }] })).estado, 'REQUER_REVISAO');
});

test('diff de sincronização reconhece execuções existentes e novas', () => {
  const execution = { funcionarioOriginal: 'João', funcionarioId: 'func-1', inicio: '2026-09-14T08:00:00', fim: '2026-09-14T09:00:00' };
  const current = syncCurrent({ execucoes: [{ id: 'e', funcionarioId: 'func-1', inicio: execution.inicio, fim: execution.fim, servicoOsId: null }] });
  assert.equal(buildOsUpdateDiff(syncParsed({ execucoes: [execution] }), current).estado, 'SEM_ALTERACOES');
  assert.equal(buildOsUpdateDiff(syncParsed({ execucoes: [{ ...execution, funcionarioId: 'func-2' }] }), current).novasExecucoes.length, 1);
});

test('diff não bloqueia categoria nula contra OUTROS nem obra/frota divergentes', () => {
  const parsed = syncParsed({ categoriaServico: 'OUTROS', obraId: 'obra-nova', frotaId: 'frota-nova', status: 'FINALIZADA' });
  const diff = buildOsUpdateDiff(parsed, syncCurrent({ status: 'ABERTA', categoria: null }));
  assert.equal(diff.estado, 'ATUALIZACAO_DISPONIVEL');
  assert.equal(diff.podeAtualizarAutomaticamente, true);
  assert.deepEqual(diff.divergencias, []);
  assert.deepEqual(diff.avisos.sort(), ['FROTA_DIVERGENTE_NAO_SUBSTITUIR', 'OBRA_DIVERGENTE_NAO_SUBSTITUIR']);
});

test('diff reconhece serviços operacionais equivalentes por categoria e valor', () => {
  const cases: Array<[string, string]> = [
    ['LUBRIFICAÇÃO', 'MAO DE OBRA LUBRIFICADOR'],
    ['MECANICA', 'MAO DE OBRA MECANICO'],
    ['BORRACHARIA', 'SERVICO BORRACHARIA'],
    ['SOLDAGEM', 'MAO DE OBRA SOLDADOR'],
    ['FUNILARIA', 'MAO DE OBRA FUNILEIRO'],
    ['LAVAGEM', 'MAO DE OBRA LAVADOR'],
  ];
  for (const [currentDescription, incomingDescription] of cases) {
    const diff = buildOsUpdateDiff(syncParsed({ itens: [{ descricao: incomingDescription, quantidade: 1, valorUnitario: 100, total: 100, unidade: 'UN', tipo: 'SERVICO' }] }), syncCurrent({ servicos: [{ id: 's', descricao: currentDescription, valor: 100 }] }));
    assert.equal(diff.novosServicos.length, 0, incomingDescription);
    assert.equal(diff.estado, 'SEM_ALTERACOES', incomingDescription);
  }
});

test('diff reconhece produto equivalente UN/L, mas mantém alteração real em revisão', () => {
  const equivalent = buildOsUpdateDiff(syncParsed({ itens: [{ descricao: 'OLEO HIDRAULICO', quantidade: 2, valorUnitario: 20, total: 40, unidade: 'L', tipo: 'PRODUTO' }] }), syncCurrent({ produtos: [{ id: 'p', descricao: 'OLEO HIDRAULICO', quantidade: 2, unidade: 'UN', valorUnitario: 20 }] }));
  assert.equal(equivalent.estado, 'SEM_ALTERACOES');
  assert.deepEqual(equivalent.avisos, ['PRODUTO_EQUIVALENTE_UN_L']);
  const changed = buildOsUpdateDiff(syncParsed({ itens: [{ descricao: 'OLEO HIDRAULICO', quantidade: 3, valorUnitario: 20, total: 60, unidade: 'L', tipo: 'PRODUTO' }] }), syncCurrent({ produtos: [{ id: 'p', descricao: 'OLEO HIDRAULICO', quantidade: 2, unidade: 'UN', valorUnitario: 20 }] }));
  assert.equal(changed.estado, 'REQUER_REVISAO');
  assert.equal(changed.produtosAlterados.length, 1);
});

test('conflitos de sincronização possuem códigos e mensagens amigáveis', () => {
  assert.equal(new SynchronizationConflictError('PREVIEW_DESATUALIZADO', 'A O.S. foi alterada desde a análise. Reanalise o arquivo antes de atualizar.').reason, 'PREVIEW_DESATUALIZADO');
  assert.match(new SynchronizationConflictError('DIFF_INSEGURO', 'A atualização desta O.S. precisa de revisão antes de ser aplicada.').message, /precisa de revisão/);
  assert.match(new SynchronizationConflictError('JA_ATUALIZADA', 'Os dados desta O.S. já foram atualizados. Reanalise o arquivo.').message, /já foram atualizados/);
});

test('normaliza texto de busca sem criar equivalências indevidas', () => {
  assert.equal(normalizeSearchText('IPORA'), normalizeSearchText(`IPOR${aTilde}`));
  assert.equal(normalizeSearchText('PALMITOPOLIS'), normalizeSearchText(`PALMIT${oAcute}POLIS`));
  assert.equal(normalizeSearchText('MAMBORE'), normalizeSearchText(`MAMBO R${eCirc}`.replace(' ', '')));
  assert.equal(normalizeSearchText('COAMO'), normalizeSearchText('coamo'));
  assert.notEqual(normalizeSearchText('IPORA'), normalizeSearchText('ARARUNA'));
});

test('matching de obra usa igualdade normalizada e mantém ambiguidade segura', () => {
  const obras = [{ id: '1', codigo: `IPOR${aTilde}`, nome: 'Obra Iporã' }, { id: '2', codigo: 'ARARUNA', nome: 'Araruna' }];
  assert.equal(matchObraId('IPORA', obras), '1');
  assert.equal(matchObraId('ARARUNA', obras), '2');
  assert.equal(matchObraId('IPORA X', obras), undefined);
});

test('próximo código usa o maior OBR numérico e ignora códigos livres', () => {
  assert.equal(nextObraCodigo(['OBR001', 'OBR002', 'OBR009', 'INTERNA', 'LOGISTICA']), 'OBR010');
  assert.equal(nextObraCodigo(['OBR157', 'OBR159']), 'OBR160');
});

test('parser reproduz o bloco exportado pelo Poli OS', () => {
  const rows: unknown[][] = Array.from({ length: 10 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![12] = 'Cliente'; rows[0]![30] = 'Placa';
  rows[1]![0] = 10; rows[1]![6] = '03/09/2026'; rows[1]![16] = 'OBRA'; rows[1]![30] = 'BER7C25'; rows[1]![34] = 'LUIS';
  rows[2]![8] = 'Aberta'; rows[5]![3] = 1; rows[5]![5] = 'MAO DE OBRA MECANICO'; rows[5]![24] = 1; rows[5]![26] = 'JOAO'; rows[5]![32] = 80; rows[5]![38] = 80; rows[5]![19] = 'Inicio em 03/09/2026 07:30 Termino em 03/09/2026 09:00';
  rows[5]![19] = 'Início em 03/09/2026 07:30 Término em 03/09/2026 09:00';
  rows[6]![0] = 'PROBLEMA: TROCA'; rows[7]![0] = 'PARECER...: OBRA'; rows[8]![0] = 'PROBLEMA: 03/09/2026 07:30 03/09/2026 09:00';
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'teste.xlsx');
  assert.equal(parsed.length, 1); assert.equal(parsed[0]?.itens.length, 1); assert.equal(parsed[0]?.execucoes.length, 1); assert.equal(parsed[0]?.problema, 'TROCA'); assert.equal(parsed[0]?.natureza, 'INTERNA');
  assert.equal(productUnit(`${String.fromCharCode(211)}LEO LUBRIFICANTE`), 'L'); assert.equal(productUnit('FILTRO DE OLEO'), 'UN');
  assert.equal(classifyNatureza('RETIRAR MATERIAL: ESTOPA', 'JOAO', '', false, true), 'MATERIAL'); assert.equal(classifyNatureza('Troca', null, '', true, false, undefined, false, ['IZAAC EDUARDO']), 'TERCEIRO'); assert.equal(classifyNatureza('Troca', 'Izaac', '', true, false, undefined, false, ['JOAO CARLOS']), 'INTERNA');
  assert.equal(mapStatus('ENCERRADA POR VENDA'), 'FINALIZADA'); assert.equal(mapStatus('STATUS NOVO'), undefined);
});

test('classifica RASTREAMENTO DE FROTA como serviço terceirizado', () => {
  assert.equal(isRastreamentoDeFrota('RASTREAMENTO DE FROTA'), true);
  assert.equal(classifyItemType('RASTREAMENTO DE FROTA'), 'SERVICO');
  assert.equal(classifyImportedService('2375').classificacao_servico, 'TERCEIRO');
  assert.equal(classifyItemType('RASTREAMENTO DE FROTA MENSAL'), 'PRODUTO');
  const rows: unknown[][] = Array.from({ length: 8 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![30] = 'Placa';
  rows[1]![0] = 48076; rows[1]![6] = '07/10/2026'; rows[1]![30] = 'ABC1D23';
  rows[2]![8] = 'Encerrada por Venda';
  rows[5]![3] = 2375; rows[5]![5] = 'RASTREAMENTO DE FROTA'; rows[5]![30] = 1; rows[5]![32] = 53; rows[5]![38] = 53;
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'rastreamento.xlsx')[0]!;
  assert.equal(parsed.itens[0]?.tipo, 'SERVICO'); assert.equal(parsed.itens[0]?.classificacao_servico, 'TERCEIRO'); assert.equal(parsed.natureza, 'TERCEIRO');
});

test('reconcilia natureza com serviços exclusivamente internos, terceiros ou mistos', () => {
  assert.equal(naturezaExclusivaDosServicos([{ tipo: 'SERVICO', classificacao_servico: 'TERCEIRO' }]), 'TERCEIRO');
  assert.equal(naturezaExclusivaDosServicos([{ tipo: 'SERVICO', classificacao_servico: 'INTERNO' }]), 'INTERNA');
  assert.equal(naturezaExclusivaDosServicos([{ tipo: 'SERVICO', classificacao_servico: 'TERCEIRO' }, { tipo: 'SERVICO', classificacao_servico: 'INTERNO' }]), undefined);
  assert.equal(naturezaExclusivaDosServicos([{ tipo: 'SERVICO', classificacao_servico: 'TERCEIRO' }, { tipo: 'PRODUTO' }]), undefined);
  const item = { natureza: 'INTERNA' as const, itens: [{ tipo: 'SERVICO' as const, classificacao_servico: 'TERCEIRO' as const }], execucoes: [] };
  refreshNaturezaFromServiceClassifications(item);
  assert.equal(item.natureza, 'TERCEIRO');
  const conflicting = { natureza: 'INTERNA' as const, itens: [{ tipo: 'SERVICO' as const, classificacao_servico: 'TERCEIRO' as const }], execucoes: [{ funcionarioOriginal: 'JOAO', inicio: '', fim: '' }] };
  refreshNaturezaFromServiceClassifications(conflicting);
  assert.equal(conflicting.natureza, 'INTERNA');
});

test('classifica revisões preventivas por quilometragem e horímetro como TERCEIRO', () => {
  for (const description of [
    'REVISAO VEICULOS 30000 KM',
    'REVISAO VEICULOS 30.000 KM',
    'revisão   veículos 20 000 km',
    'REVISAO 500H CATERPILLAR',
    'REVISAO 1000 H CATERPILLAR',
    'REVISAO 1500H VOLVO',
    'REVISAO 2000H KOMATSU',
    'REVISAO PREVENTIVA',
  ]) {
    assert.equal(isPreventiveReviewService(description), true, description);
    assert.equal(classifyItemType(description), 'SERVICO', description);
    assert.equal(classifyImportedServiceForDescription(description, '1919').classificacao_servico, 'TERCEIRO', description);
  }
  for (const description of ['FILTRO DE OLEO', 'OLEO MOTOR', 'KIT DE JUNTAS', 'REVISAO DE PNEU']) {
    assert.equal(isPreventiveReviewService(description), false, description);
    assert.equal(classifyItemType(description), 'PRODUTO', description);
  }
});

test('preserva o índice lógico do serviço em cada execução Vega', () => {
  const rows: unknown[][] = Array.from({ length: 18 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![30] = 'Placa';
  rows[1]![0] = 47690; rows[1]![6] = '28/09/2026'; rows[1]![30] = 'ASB8E02';
  rows[2]![8] = 'Encerrada por Venda';
  const addService = (row: number, code: number, technician: string, start: string, end: string) => {
    rows[row]![3] = code; rows[row]![5] = 'MAO DE OBRA MECANICO'; rows[row]![24] = 1112; rows[row]![26] = technician;
    rows[row]![30] = 1; rows[row]![32] = 144; rows[row]![38] = 144;
    rows[row + 1]![19] = `Inicio em 28/09/2026 ${start} Termino em 28/09/2026 ${end}`;
  };
  addService(5, 1919, 'JOAO LUCAS', '08:30', '09:30');
  addService(8, 1919, 'JOAO LUCAS', '12:40', '13:50');
  addService(11, 1919, 'JOSIEL DE', '10:00', '11:30');
  addService(14, 1919, 'LUCAS EDUARDO', '12:40', '13:20');
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'teste.xlsx')[0]!;
  assert.deepEqual(parsed.execucoes.map(value => value.serviceItemIndex), [0, 1, 2, 3]);
  assert.deepEqual(parsed.execucoes.map(value => value.funcionarioOriginal), ['JOAO LUCAS', 'JOAO LUCAS', 'JOSIEL DE', 'LUCAS EDUARDO']);
});

test('associa continuacoes ao servico sem duplicar valor e preserva execucao incompleta', () => {
  const rows: unknown[][] = Array.from({ length: 9 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![30] = 'Placa';
  rows[1]![0] = 970111; rows[1]![6] = '10/10/2026'; rows[1]![30] = 'PA901';
  rows[2]![8] = 'Encerrada por Venda';
  rows[5]![3] = 1919; rows[5]![5] = 'MAO DE OBRA MECANICO'; rows[5]![19] = 'Inicio em 10/10/2026 08:00 Termino em 10/10/2026 09:30'; rows[5]![24] = 1112; rows[5]![26] = 'EXECUTOR A'; rows[5]![30] = 1; rows[5]![32] = 150; rows[5]![38] = 150;
  rows[6]![19] = 'Inicio em 10/10/2026 08:30 Termino em 10/10/2026 09:30'; rows[6]![26] = 'EXECUTOR B';
  rows[7]![19] = 'Inicio em 10/10/2026 11:10'; rows[7]![26] = 'EXECUTOR C';
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'multi-executor.xlsx')[0]!;
  assert.equal(parsed.itens.length, 1);
  assert.equal(parsed.itens[0]!.total, 150);
  assert.deepEqual(parsed.execucoes.map(value => [value.funcionarioOriginal, value.serviceItemIndex, value.fim]), [['EXECUTOR A', 0, '2026-10-10T09:30:00'], ['EXECUTOR B', 0, '2026-10-10T09:30:00'], ['EXECUTOR C', 0, null]]);
  assert.equal(parsed.inconsistenciasExecucao?.[0]?.tipo, 'INCOMPLETA');
  assert.equal(parsed.inconsistenciasExecucao?.[0]?.funcionarioOriginal, 'EXECUTOR C');
  assert.ok(parsed.pendencias.some(value => value === 'EXECUCAO_INCOMPLETA'));
});

test('preserva status original e distingue origem automatica de resolucao manual', () => {
  const parseStatus = (status: string) => {
    const rows: unknown[][] = Array.from({ length: 4 }, () => Array(40).fill(null));
    rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S';
    rows[1]![0] = 47563; rows[1]![6] = '25/09/2026'; rows[2]![8] = status;
    const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
    return parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'status.xlsx')[0]!;
  };
  for (const [original, mapped] of [['Aberta', 'ABERTA'], ['Encerrada por Venda', 'FINALIZADA'], ['Cancelada', 'CANCELADA']] as const) {
    const parsed = parseStatus(original);
    assert.equal(parsed.statusOriginal, original); assert.equal(parsed.status, mapped); assert.equal(parsed.statusOrigem, 'AUTOMATICO');
  }
  const cancelada = parseStatus('Não Faturar Nesse Cadastro');
  assert.equal(cancelada.statusOriginal, 'Não Faturar Nesse Cadastro'); assert.equal(cancelada.status, 'CANCELADA'); assert.equal(cancelada.statusOrigem, 'AUTOMATICO');
  const unknown = parseStatus('STATUS NOVO');
  assert.equal(unknown.statusOriginal, 'STATUS NOVO'); assert.equal(unknown.status, undefined); assert.equal(unknown.statusOrigem, null);
  unknown.pendencias = ['STATUS_PENDENTE'];
  assert.equal(resolveManualStatus(unknown, 'CANCELADA'), true);
  assert.equal(unknown.statusOriginal, 'STATUS NOVO'); assert.equal(unknown.status, 'CANCELADA'); assert.equal(unknown.statusOrigem, 'MANUAL');
  assert.equal(unknown.pendencias.includes('STATUS_PENDENTE'), false);
  const automatic = parseStatus('Aberta'); automatic.pendencias = [];
  assert.equal(resolveManualStatus(automatic, 'CANCELADA'), false); assert.equal(automatic.status, 'ABERTA'); assert.equal(automatic.statusOrigem, 'AUTOMATICO');
});

test('reconhece cancelada e consolida pendências repetidas', () => {
  assert.equal(mapStatus('CANCELADA'), 'CANCELADA');
  const pending: string[] = []; addPending(pending, 'FUNCIONARIO_PENDENTE'); addPending(pending, 'FUNCIONARIO_PENDENTE'); addPending(pending, 'FUNCIONARIO_PENDENTE');
  assert.deepEqual(pending, [`FUNCIONARIO_PENDENTE (3 ocorr${eCirc}ncias)`]);
});

test('faz matching de frota por código ou placa sem escolher duplicatas', () => {
  const fleets = [{ id: '1', codigo: 'ON14', placa: 'ABC1D23' }, { id: '2', codigo: 'ON15', placa: 'ABC1D24' }];
  assert.equal(findFleetId('ON14', fleets), '1'); assert.equal(findFleetId('ABC1D23', fleets), '1'); assert.equal(findFleetId('ON', fleets), undefined);
});

test('classifica retiradas com produtos como MATERIAL, mas preserva interna com serviço', () => {
  assert.equal(classifyNatureza('RETIRAR MATERIAL ALMOXARIFADO', 'JOAO', '', false, true), 'MATERIAL');
  assert.equal(classifyNatureza('RETIRAR LONAS DE FREIO', 'JOAO', '', false, true), 'MATERIAL');
  assert.equal(classifyNatureza('RETIRAR FILTROS DE COMBUSTIVEL', 'JOAO', '', false, true), 'MATERIAL');
  assert.equal(classifyNatureza('TROCAR FILTROS DE COMBUSTIVEL', 'JOAO', '', true, true), 'INTERNA');
  assert.equal(classifyNatureza('COMPLETAR OLEO MOTOR', 'JOAO', '', true, true), 'INTERNA');
});

test('classifica ARLA finalizada sem serviço como MATERIAL, mas não presume isso em aberta', () => {
  assert.equal(classifyNatureza('ARLA 32', 'JOAO', '', false, true, 'FINALIZADA', false), 'MATERIAL');
  assert.equal(classifyNatureza('ARLA 32', 'JOAO', '', true, true, 'FINALIZADA', false), 'INTERNA');
  assert.equal(classifyNatureza('ARLA 32', 'JOAO', '', false, true, 'ABERTA', false), 'INTERNA');
});

test('classifica item de servico com IZAAC EDUARDO como TERCEIRO', () => {
  assert.equal(classifyNatureza('NF 25', null, 'SERVICO TAPECARIA', true, false, 'FINALIZADA', false, ['IZAAC EDUARDO']), 'TERCEIRO');
});

test('classifica multiplos servicos quando apenas um tem IZAAC EDUARDO como TERCEIRO', () => {
  assert.equal(classifyNatureza('MANUTENCAO', null, 'SERVICO A SERVICO B', true, false, 'FINALIZADA', false, ['JOAO CARLOS', 'Izaac Eduardo']), 'TERCEIRO');
});

test('nao usa o usuario IZAAC como evidencia de TERCEIRO', () => {
  assert.equal(classifyNatureza('MANUTENCAO', 'IZAAC', 'SERVICO COMUM', true, false, 'FINALIZADA', false, ['JOAO CARLOS']), 'INTERNA');
});

test('prioriza tecnico IZAAC EDUARDO sobre Parecer INTERNA', () => {
  assert.equal(classifyNatureza('INTERNA', null, 'SERVICO COMUM', true, false, 'FINALIZADA', false, ['IZAAC EDUARDO']), 'TERCEIRO');
});

test('classifica servico comum sem texto TERCEIRO pelo tecnico IZAAC EDUARDO', () => {
  assert.equal(classifyNatureza('NF 176', null, 'SERVICO DE GUINCHO', true, false, undefined, false, ['  Izaac   Eduardo  ']), 'TERCEIRO');
});

test('nao cria execucao interna para IZAAC EDUARDO', () => {
  const rows: unknown[][] = Array.from({ length: 8 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[1]![0] = 11; rows[1]![6] = '03/09/2026';
  rows[3]![3] = 1; rows[3]![5] = 'SERVICO DE GUINCHO'; rows[3]![24] = 1; rows[3]![26] = 'IZAAC EDUARDO'; rows[3]![32] = 1200; rows[3]![38] = 1200;
  rows[3]![19] = 'Inicio em 03/09/2026 08:00 Termino em 03/09/2026 09:00';
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'izaac.xlsx');
  assert.equal(parsed[0]?.natureza, 'TERCEIRO'); assert.equal(parsed[0]?.execucoes.length, 0);
});

test('TERCEIRO sem prestador nÃ£o gera pendÃªncia de fornecedor', () => {
  const pending: string[] = [];
  addPending(pending, 'FORNECEDOR_PENDENTE');
  assert.deepEqual(pending, []);
});

test('classifica categorias de serviÃ§o por descriÃ§Ã£o normalizada', () => {
  assert.equal(classifyCategory(['MAO DE OBRA LAVADOR']), 'LAVAGEM');
  assert.equal(classifyCategory(['MAO DE OBRA SOLDADOR']), 'SOLDAGEM');
  assert.equal(classifyCategory(['M'+String.fromCharCode(195)+'O DE OBRA MEC'+String.fromCharCode(194)+'NICO']), 'MECANICA');
  assert.equal(classifyCategory(['M'+String.fromCharCode(195)+'O DE OBRA MEC'+String.fromCharCode(194)+'NICO']), 'MECANICA');
  assert.equal(classifyCategory(['MAO DE OBRA FUNILEIRO']), 'FUNILARIA');
  assert.equal(classifyCategory(['SERVICO BORRACHARIA']), 'BORRACHARIA');
  assert.equal(classifyCategory(['MAO DE OBRA LUBRIFICADOR']), 'LUBRIFICACAO');
  assert.equal(classifyCategory(['MAO DE OBRA LUBRIFICAR']), 'LUBRIFICACAO');
  assert.equal(classifyCategory([]), null);
  assert.equal(classifyCategory(['SERVICO ESPECIAL']), null);
  assert.equal(classifyCategory(['MAO DE OBRA MECANICO', 'SERVICO ESPECIAL']), null);
  assert.equal(classifyCategory(['MAO DE OBRA MECANICO', 'SERVICO BORRACHARIA']), null);
});

test('classifica serviços terceiros explícitos sem transformar produtos reais', () => {
  for (const description of ['FRETE', 'ALINHAR/BALANCEAR', 'ALINHAMENTO DIANTEIRO', 'BALANCEAMENTO', 'SOCORRO PARTE ELETRICA', 'MAO DE OBRA ELETRICISTA', 'MANUTENCAO PREVENTIVA 6000 HOR', 'SERVICO SOLDA TERCEIROS', 'SERVICO DE GUINCHO', 'BORRACHARIA', 'CHAVEIRO', 'AFERICAO TACOGRAFO', 'DESLOCAMENTO', 'INSTALACAO ELETRICA']) {
    assert.equal(classifyItemType(description), 'SERVICO', description);
  }
  assert.equal(classifyItemType('REPARO DE ALTERNADOR'), 'PRODUTO');
  assert.equal(classifyItemType('REPARO DE ALTERNADOR', true), 'SERVICO');
  assert.equal(classifyItemType('REPARO DA VALVULA PEDAL KNORR'), 'PRODUTO');
  assert.equal(classifyItemType('REPARO VALVULA RELE KNORR QA-1'), 'PRODUTO');
  assert.equal(classifyItemType('MENSALIDADE / LICENCA DE USO'), 'PRODUTO');
  assert.equal(classifyItemType('KIT DE JUNTAS'), 'PRODUTO');
  assert.equal(classifyItemType('TROCA DA BUCHA LE'), 'PRODUTO');
  assert.equal(classifyItemType('ITEM SEM DESCRICAO DE SERVICO', true), 'SERVICO');
});

test('classifica MENSALIDADE PEDAGIO como servico terceiro sem generalizar termos parecidos', () => {
  for (const description of ['MENSALIDADE PEDAGIO', 'MENSALIDADE PEDÁGIO', 'mensalidade pedagio', 'MENSALIDADE   PEDAGIO']) {
    assert.equal(classifyItemType(description), 'SERVICO', description);
    assert.equal(classifyNatureza(null, null, description, true, false, 'FINALIZADA', false), 'TERCEIRO', description);
    for (const technician of ['IZAAC', 'LUIS', 'MARCELO']) assert.equal(classifyNatureza(null, technician, description, true, false, 'FINALIZADA', false), 'TERCEIRO', technician);
  }
  for (const description of ['MENSALIDADE / LICENCA DE USO', 'MENSALIDADE SISTEMA', 'PEDAGIO', 'TAXA DE PEDAGIO']) {
    assert.equal(classifyItemType(description), 'PRODUTO', description);
    assert.notEqual(classifyNatureza(null, null, description, true, false, 'FINALIZADA', false), 'TERCEIRO', description);
  }
});

test('classifica PASSAGEM PEDAGIO como servico terceiro sem usar o codigo como regra global', () => {
  for (const description of ['PASSAGEM PEDAGIO', ' passagem pedagio ', 'PASSAGEM   PEDAGIO', 'PASSAGEM PEDÁGIO']) {
    assert.equal(classifyItemType(description), 'SERVICO', description);
  }
  assert.equal(classifyItemType('OUTRO ITEM VEGA', false), 'PRODUTO');
  assert.equal(classifyImportedService('2034').classificacao_servico, 'TERCEIRO');
  assert.equal(classifyImportedService('1919').classificacao_servico, 'INTERNO');
});

test('mantém materiais REPARO da OS 47892 como produtos sem alterar valores', () => {
  const rows: unknown[][] = Array.from({ length: 10 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S';
  rows[1]![0] = 47892; rows[1]![6] = '02/10/2026';
  const items = [
    [885, 'PARAFUSO SEXTAVADO ACO 8.8 MA', 3, 1.83, 5.50],
    [628, 'FILTRO COMBUSTIVEL WDK11102/25', 1, 177.71, 177.71],
    [5205, 'PORCA SEXTAVADA MA 16MM', 3, 0.83, 2.49],
    [16612, 'REPARO DA VALVULA PEDAL KNORR', 1, 133.04, 133.04],
    [2251, 'FILTRO COMBUSTIVEL RACOR VOLVO', 1, 115.90, 115.90],
    [2662, 'REPARO VALVULA RELE KNORR QA-1', 1, 47.85, 47.85],
    [4177, 'OLEO HIDRAULICO ATF DIRECAO -', 1, 43.32, 43.32],
  ];
  items.forEach(([code, description, quantity, unit, total], index) => {
    const row = rows[index + 3]!;
    row[3] = code; row[5] = description; row[30] = quantity; row[32] = unit; row[38] = total;
  });
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), '0210OS.XLS', undefined, { resolveDatabase: false })[0]!;
  assert.equal(parsed.numeroOs, 47892);
  assert.equal(parsed.itens.length, 7);
  assert.equal(parsed.itens.filter(item => item.tipo === 'PRODUTO').length, 7);
  assert.equal(parsed.itens.find(item => item.codigo_poli === '16612')?.tipo, 'PRODUTO');
  assert.equal(parsed.itens.find(item => item.codigo_poli === '2662')?.tipo, 'PRODUTO');
  assert.equal(Number(parsed.itens.reduce((sum, item) => sum + item.total, 0).toFixed(2)), 525.81);
});

test('parser classifica MENSALIDADE PEDAGIO finalizada sem execucao como TERCEIRO', () => {
  const rows: unknown[][] = Array.from({ length: 8 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![12] = 'Cliente'; rows[0]![30] = 'Placa';
  rows[1]![0] = 2309; rows[1]![6] = '23/09/2026'; rows[1]![8] = 'Finalizada'; rows[1]![16] = 'OBRA'; rows[1]![30] = 'BER7C25';
  rows[3]![3] = 1; rows[3]![5] = 'MENSALIDADE PEDAGIO'; rows[3]![24] = 1; rows[3]![32] = 900; rows[3]![38] = 900;
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'mensalidade-pedagio.xlsx');
  assert.equal(parsed[0]?.itens[0]?.tipo, 'SERVICO');
  assert.equal(parsed[0]?.natureza, 'TERCEIRO');
  assert.equal(parsed[0]?.execucoes.length, 0);
});

test('parser identifica o lançador e os campos de item pelo cabeçalho Vega', () => {
  const layoutA: unknown[][] = Array.from({ length: 8 }, () => Array(40).fill(null));
  layoutA[0]![0] = 'O. S.'; layoutA[0]![6] = 'Data O.S'; layoutA[0]![32] = 'Funcionário Abriu O.S.';
  layoutA[1]![0] = 101; layoutA[1]![6] = '23/09/2026'; layoutA[1]![8] = 'Finalizada'; layoutA[1]![16] = 'OBRA'; layoutA[1]![30] = 'ABC1234'; layoutA[1]![34] = '516'; layoutA[1]![36] = 'LUIS';
  layoutA[3]![0] = 'Produtos / Serviços'; layoutA[3]![22] = 'Técnico/Operador'; layoutA[3]![30] = 'Qtde'; layoutA[3]![32] = 'Vlr. Unit. ($)'; layoutA[3]![37] = 'Des($)'; layoutA[3]![38] = 'Total Item ($)';
  layoutA[4]![3] = 1; layoutA[4]![5] = 'SERVICO DE GUINCHO'; layoutA[4]![24] = '999'; layoutA[4]![26] = 'JOAO'; layoutA[4]![30] = 2; layoutA[4]![32] = 100; layoutA[4]![37] = 0; layoutA[4]![38] = 200;
  const layoutB: unknown[][] = Array.from({ length: 8 }, () => Array(40).fill(null));
  layoutB[0]![0] = 'O. S.'; layoutB[0]![6] = 'Data O.S'; layoutB[0]![26] = 'Funcionário Abriu O.S.';
  layoutB[1]![0] = 101; layoutB[1]![6] = '23/09/2026'; layoutB[1]![8] = 'Finalizada'; layoutB[1]![14] = 'OBRA'; layoutB[1]![24] = 'ABC1234'; layoutB[1]![28] = '516'; layoutB[1]![30] = 'LUIS';
  layoutB[3]![0] = 'Produtos / Serviços'; layoutB[3]![16] = 'Técnico/Operador'; layoutB[3]![24] = 'Qtde'; layoutB[3]![26] = 'Vlr. Unit. ($)'; layoutB[3]![31] = 'Des($)'; layoutB[3]![32] = 'Total Item ($)';
  layoutB[4]![3] = 1; layoutB[4]![5] = 'SERVICO DE GUINCHO'; layoutB[4]![18] = '999'; layoutB[4]![20] = 'JOAO'; layoutB[4]![24] = 2; layoutB[4]![26] = 100; layoutB[4]![31] = 0; layoutB[4]![32] = 200;
  const parse = (rows: unknown[][]) => { const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS'); return parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'fixture.xlsx')[0]!; };
  const parsedA = parse(layoutA), parsedB = parse(layoutB);
  for (const parsed of [parsedA, parsedB]) {
    assert.equal(parsed.funcionarioAberturaCodigo, '516'); assert.equal(parsed.funcionarioAberturaNome, 'LUIS');
    assert.equal(parsed.itens[0]?.tecnicoCodigoOriginal, '999'); assert.equal(parsed.itens[0]?.tecnicoOriginal, 'JOAO');
    assert.equal(parsed.itens[0]?.quantidade, 2); assert.equal(parsed.itens[0]?.valorUnitario, 100); assert.equal(parsed.itens[0]?.total, 200);
    assert.equal(parsed.funcionarioAberturaCodigo === parsed.itens[0]?.tecnicoCodigoOriginal, false);
  }
});

test('parser mantém lançador quando não há técnico e aceita código de lançador desconhecido', () => {
  const rows: unknown[][] = Array.from({ length: 6 }, () => Array(40).fill(null));
  rows[0]![0] = 'O. S.'; rows[0]![6] = 'Data O.S'; rows[0]![32] = 'Funcionário Abriu O.S.';
  rows[1]![0] = 102; rows[1]![6] = '28/09/2026'; rows[1]![34] = '1316'; rows[1]![36] = 'MARCELO';
  const sheet = XLSX.utils.aoa_to_sheet(rows); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'OS');
  const parsed = parsePoliOs(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'unknown.xlsx')[0]!;
  assert.equal(parsed.funcionarioAberturaCodigo, '1316'); assert.equal(parsed.funcionarioAberturaNome, 'MARCELO'); assert.equal(parsed.itens.length, 0);
});

test('normaliza filtro de frota sem fazer fuzzy matching', () => {
  assert.equal(normalizeFleetCode(' ct32 '), 'CT32');
  assert.equal(normalizeFleetCode('OFICINA'), 'OFICINA');
  assert.notEqual(normalizeFleetCode('CT'), 'CT32');
  assert.equal(normalizeFleetCode('frota inexistente'), 'FROTAINEXISTENTE');
});

test('mapeia cancelamento apenas em variantes explÃ­citas', () => {
  assert.equal(mapStatus('CANCELADA'), 'CANCELADA');
  assert.equal(mapStatus('CANCELADO'), 'CANCELADA');
  assert.equal(mapStatus('ENCERRADA POR CANCELAMENTO'), 'CANCELADA');
  assert.equal(mapStatus('ABERTA'), 'ABERTA');
  assert.equal(mapStatus('FINALIZADA'), 'FINALIZADA');
  assert.equal(mapStatus('STATUS DESCONHECIDO'), undefined);
});

test('classifica eletricista como ELETRICA somente em TERCEIRO', () => {
  for (const description of ['MAO DE OBRA ELETRICISTA', 'MÃO DE OBRA ELETRICISTA', 'MAO DE OBRA - ELETRICISTA']) {
    assert.equal(classifyCategoryWithNatureza([description], 'TERCEIRO'), 'ELETRICA');
    assert.equal(classifyCategoryWithNatureza([description], 'INTERNA'), null);
  }
  assert.equal(classifyCategoryWithNatureza([], 'TERCEIRO'), null);
  assert.equal(classifyNatureza(null, null, 'TERCEIRO MAO DE OBRA ELETRICISTA', true, false), 'TERCEIRO');
});

test('sincroniza TERCEIRO OUTROS para ELETRICA com segurança', () => {
  const parsed = syncParsed({ natureza: 'TERCEIRO', categoriaServico: 'ELETRICA', itens: [{ descricao: 'MAO DE OBRA ELETRICISTA', quantidade: 1, valorUnitario: 100, total: 100, unidade: 'UN', tipo: 'SERVICO' }] });
  const safe = buildOsUpdateDiff(parsed, syncCurrent({ natureza: 'TERCEIRO', categoria: 'OUTROS' }));
  assert.equal(safe.estado, 'ATUALIZACAO_DISPONIVEL');
  assert.equal(safe.podeAtualizarAutomaticamente, true);
  assert.deepEqual(safe.categoria, { atual: 'OUTROS', novo: 'ELETRICA' });
  assert.equal(buildOsUpdateDiff(parsed, syncCurrent({ natureza: 'TERCEIRO', categoria: 'MECANICA' })).estado, 'REQUER_REVISAO');
});

const execution = (overrides: Partial<{ funcionario_original: string; inicio: string; fim: string }> = {}) => ({
  numero_os: 1, funcionario_original: 'JOSE CARLOS', inicio: '2026-09-01T08:00:00', fim: '2026-09-01T09:00:00', sources: ['a.xls'], ...overrides,
});
const context = (overrides: Partial<ReconcileOrderContext> = {}) => ({
  id: 'os', numero_os: 1, services: [{ id: 'service' }], employees: [{ id: 'employee', nome: 'JOSÉ CARLOS' }], linkedEmployeeIds: ['employee'], executions: [], ...overrides,
});

test('reconciliação escolhe serviço único', () => assert.equal(decideExecution(execution(), context()).kind, 'SEGURA'));
test('reconciliação usa execução geral com múltiplos serviços', () => assert.equal(decideExecution(execution(), context({ services: [{ id: 'a' }, { id: 'b' }] })).kind, 'SEGURA'));
test('reconciliação reconhece execução existente sem exigir serviço', () => assert.equal(decideExecution(execution(), context({ services: [], executions: [{ id: 'old', funcionario_id: 'employee', inicio: '2026-09-01T08:00', fim: '2026-09-01T09:00', servico_os_id: null }] })).kind, 'EXISTENTE'));
test('reconciliação consolida a mesma execução em arquivos sobrepostos', () => assert.equal(consolidateExecutions([execution(), { ...execution(), sources: ['b.xls'] }]).length, 1));
test('reconciliação normaliza acentos no funcionário', () => assert.equal(decideExecution(execution(), context()).kind, 'SEGURA'));
test('reconciliação sinaliza funcionário ambíguo', () => assert.equal(decideExecution(execution(), context({ employees: [{ id: 'a', nome: 'JOSE CARLOS' }, { id: 'b', nome: 'JOSÉ CARLOS' }] })).kind, 'PENDENTE'));
test('reconciliação sinaliza término anterior ao início', () => assert.equal(decideExecution(execution({ fim: '2026-09-01T07:00' }), context()).kind, 'PENDENTE'));
test('reconciliação aceita execução posterior à abertura', () => assert.equal(decideExecution(execution({ inicio: '2026-09-03T08:00', fim: '2026-09-03T09:00' }), context()).kind, 'SEGURA'));
test('reconciliação sinaliza O.S. inexistente', () => assert.equal(decideExecution(execution(), undefined).kind, 'PENDENTE'));
test('reconciliação reconhece execução geral existente na segunda execução', () => assert.equal(decideExecution(execution(), context({ services: [{ id: 'a' }, { id: 'b' }], executions: [{ id: 'old', funcionario_id: 'employee', inicio: '2026-09-01T08:00', fim: '2026-09-01T09:00', servico_os_id: null }] })).kind, 'EXISTENTE'));


test('classifica OS de material finalizada e vazia sem afetar OS de servico', () => {
  for (const descricao of [
    'RETIRAR MATERIAL',
    'RETIRADA DE PECAS',
    'MATERIAL ALMOXARIFADO',
    'RETIRAR FILTRO',
  ]) {
    assert.equal(
      classifyNatureza(descricao, null, '', false, false, 'FINALIZADA', false),
      'MATERIAL',
      descricao,
    );
  }

  assert.equal(classifyNatureza('TROCAR FILTRO', null, '', false, false, 'FINALIZADA', false), 'INTERNA');
  assert.equal(classifyNatureza('RETIRAR MATERIAL', null, '', false, false, 'ABERTA', false), 'INTERNA');
  assert.equal(classifyNatureza('RETIRAR MATERIAL', null, '', false, false, 'FINALIZADA', true), 'INTERNA');
});
