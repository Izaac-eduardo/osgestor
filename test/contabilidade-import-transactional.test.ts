import { analisarContabilidade, cleanupWorkFixture, attachTestWork } from './helpers/contabilidade-work-fixture.js';
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { analyze, confirm } from '../src/controllers/contabilidade-import.controller.js';
import { listContabilidadePreviews, getContabilidadePreview, cancelContabilidadePreview, confirmarContabilidade, confirmarContabilidadeProntos, ContabilidadeImportError, revisarDuplicidadeContabil, decidirDespesaCompartilhada } from '../src/services/contabilidade-import.service.js';
import type { AuthenticatedRequestUser } from '../src/types/auth.js';
import { parseContabilidade } from '../src/imports/contabilidade.js';

const expectedDatabase = process.env.CONTABILIDADE_TEST_DATABASE;
const admin = { id: null, username: 'accounting-duplicate-test-admin', role: 'ADMIN', status: 'ATIVO' } as unknown as AuthenticatedRequestUser;
if (!expectedDatabase) throw new Error('Defina CONTABILIDADE_TEST_DATABASE para executar somente no banco descartável.');

const requestFor = (buffer: Buffer, name: string) => ({ file: { buffer, originalname: name }, body: { periodo_inicio: '2026-11-01', periodo_fim: '2026-11-30' } }) as never;
function responseCapture() { let body: any; let statusCode = 200; return { response: { status(code: number) { statusCode = code; return this; }, json(value: unknown) { body = value; return this; } } as never, get: () => ({ statusCode, body }) }; }
function workbook(subcentro = 'TMP01', values = ['10,00', '20,00'], dates = ['05/11/2026 00:00', '06/11/2026 00:00'], controls = ['T1', 'T2']): Buffer { const sheet = XLSX.utils.aoa_to_sheet([['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas', 'Produto'], [controls[0], dates[0], values[0], subcentro, 'Saida', 'CUSTO PECAS / OFICINA', `Teste ${dates[0]}`], [controls[1], dates[1], values[1], subcentro, 'Saida', 'CUSTO SERVICOS', `Teste ${dates[1]}`]]); const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio'); return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer; }
function reorderedWorkbook(): Buffer { const sheet = XLSX.utils.aoa_to_sheet([['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas', 'Produto'], ['T2', '06/11/2026 00:00', '20,00', 'TMP01', 'Saida', 'CUSTO SERVICOS', 'Teste 06/11/2026 00:00'], ['T1', '05/11/2026 00:00', '10,00', 'TMP01', 'Saida', 'CUSTO PECAS / OFICINA', 'Teste 05/11/2026 00:00']]); const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio'); return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer; }
function duplicateWorkbook(date = '05/05/2027'): Buffer { const sheet = XLSX.utils.aoa_to_sheet([['Data Conta', 'Nro Nota', 'Cod Produto', 'Produto', 'Quantidade', 'Valor Unitario', 'Total', 'SubCentro', 'Plano de Contas', 'Tipo Movimentacao'], [date, 'D1', 'P1', `PALHETA TESTE ${date}`, '1', '140,00', '140,00', 'FROTAS DIVERSAS', 'CUSTO PECAS / OFICINA', 'Saida'], [date, 'D1', 'P1', `PALHETA TESTE ${date}`, '1', '140,00', '140,00', 'FROTAS DIVERSAS', 'CUSTO PECAS / OFICINA', 'Saida']]); const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio'); return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer; }
function duplicateWithInvalidValueWorkbook(): Buffer { const sheet = XLSX.utils.aoa_to_sheet([['Data Conta', 'Nro Nota', 'Cod Produto', 'Produto', 'Quantidade', 'Valor Unitario', 'Total', 'SubCentro', 'Plano de Contas', 'Tipo Movimentacao'], ['05/06/2027', 'D2', 'P2', 'PALHETA REPETIDA', '1', '140,00', 'valor ruim', 'FROTAS DIVERSAS', 'CUSTO PECAS / OFICINA', 'Saida'], ['05/06/2027', 'D2', 'P2', 'PALHETA REPETIDA', '1', '140,00', 'valor ruim', 'FROTAS DIVERSAS', 'CUSTO PECAS / OFICINA', 'Saida']]); const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio'); return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer; }

let fleetId = '';
const countForFile = async (fileName: string) => {
  const result = await pool.query<{ imports: number; items: number; audits: number }>(`SELECT
    (SELECT count(*)::int FROM importacoes_contabeis WHERE arquivo_nome=$1) AS imports,
    (SELECT count(*)::int FROM lancamentos_contabeis WHERE importacao_id IN (SELECT id FROM importacoes_contabeis WHERE arquivo_nome=$1)) AS items,
    (SELECT count(*)::int FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND entidade='importacoes_contabeis' AND dados_posteriores->>'arquivo_nome'=$1) AS audits`, [fileName]);
  return result.rows[0]!;
};

const assertNoPartialImport = async (fileName: string, fingerprints: string[]) => {
  assert.deepEqual(await countForFile(fileName), { imports: 0, items: 0, audits: 0 });
  assert.equal((await pool.query('SELECT count(*)::int AS total FROM lancamentos_contabeis WHERE fingerprint = ANY($1::char(64)[])', [fingerprints])).rows[0]!.total, 0);
};
before(async () => { const db = (await pool.query<{ current_database: string }>('SELECT current_database()')).rows[0]?.current_database; assert.equal(db, expectedDatabase); await pool.query("DELETE FROM previas_contabeis WHERE arquivo_nome LIKE 'transacional-%'"); await pool.query('DROP TRIGGER IF EXISTS fail_contabil_insert_trigger ON lancamentos_contabeis'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_insert()'); await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id IN (SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE \'transacional-%\')'); await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id IN (SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE \'transacional-%\')'); await pool.query('DELETE FROM importacoes_contabeis WHERE arquivo_nome LIKE \'transacional-%\''); await pool.query('DELETE FROM frotas WHERE prefixo_frota_id IN (SELECT id FROM prefixos_frota WHERE codigo=\'TMP\')'); await pool.query("DELETE FROM prefixos_frota WHERE codigo='TMP'"); fleetId = (await pool.query<{ id: string }>(`INSERT INTO prefixos_frota(codigo,descricao) VALUES('TMP','Temporário') RETURNING id`)).rows[0]!.id; fleetId = (await pool.query<{ id: string }>(`INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,'01','TMP01','Temporária') RETURNING id`, [fleetId])).rows[0]!.id; });

before(async () => { await pool.query(`INSERT INTO frota_identificadores_externos(frota_id,origem,identificador,identificador_normalizado) SELECT id,'CONTABILIDADE','TMP01','TMP01' FROM frotas WHERE codigo='TMP01' ON CONFLICT DO NOTHING`); });

test('A análise pelo controller não grava e a confirmação grava somente após ação explícita', async () => {
  const name = 'transacional-a.xlsx'; const buffer = workbook(); const beforeImports = (await pool.query('SELECT count(*)::int total FROM importacoes_contabeis')).rows[0].total; const beforeItems = (await pool.query('SELECT count(*)::int total FROM lancamentos_contabeis')).rows[0].total;
  const captured = responseCapture(); await analyze(requestFor(buffer, name), captured.response); const preview = captured.get(); assert.equal(preview.statusCode, 200, JSON.stringify(preview.body)); assert.equal(preview.body.somente_leitura, true); assert.equal((await pool.query('SELECT count(*)::int total FROM importacoes_contabeis')).rows[0].total, beforeImports); assert.equal((await pool.query('SELECT count(*)::int total FROM lancamentos_contabeis')).rows[0].total, beforeItems);
  await attachTestWork(preview.body); const confirmed = responseCapture(); await confirm({ params: { id: preview.body.token }, authUser: undefined } as never, confirmed.response); assert.equal(confirmed.get().statusCode, 201, JSON.stringify(confirmed.get().body)); assert.equal(confirmed.get().body.total, 2); const persisted = (await pool.query<{ valor_total: string; classificacao: string; frota_id: string | null }>('SELECT valor_total::text, classificacao, frota_id FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [confirmed.get().body.id])).rows; assert.deepEqual(persisted.map(row => row.valor_total), ['10.00', '20.00']); assert.deepEqual(persisted.map(row => row.classificacao), ['PECAS_EXTERNAS', 'SERVICOS_TERCEIRIZADOS']); assert.ok(persisted.every(row => row.frota_id)); assert.equal((await pool.query('SELECT coalesce(sum(valor_total),0)::text total FROM lancamentos_contabeis WHERE importacao_id=$1', [confirmed.get().body.id])).rows[0].total, '30.00'); assert.equal((await pool.query('SELECT count(*)::int total FROM lancamentos_contabeis')).rows[0].total, beforeItems + 2);
});

test('confirmação repetida e concorrente são idempotentes', async () => {
  const source = workbook('TMP01', ['30,00', '40,00'], ['01/12/2026', '02/12/2026']); const preview = await analisarContabilidade(source, 'transacional-b.xlsx', { inicio: '2026-12-01', fim: '2026-12-31' }); const results = await Promise.all([confirmarContabilidade(preview.token), confirmarContabilidade(preview.token)]); assert.ok(results.every(result => result.total === 2)); assert.equal(results[0]!.reimportada, false); const count = (await pool.query('SELECT count(*)::int total FROM lancamentos_contabeis WHERE importacao_id=$1', [results[0]!.id])).rows[0].total; assert.equal(count, 2); const repeated = await confirmarContabilidade(preview.token); assert.equal(repeated.reimportada, false); const resendPreview = await analisarContabilidade(source, 'transacional-b-reenvio.xlsx', { inicio: '2026-12-01', fim: '2026-12-31' }); assert.equal(resendPreview.arquivo_ja_importado, true); assert.equal(resendPreview.confirmacao_bloqueada, true); await assert.rejects(() => confirmarContabilidade(resendPreview.token), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 409); assert.equal((await pool.query('SELECT count(*)::int total FROM lancamentos_contabeis WHERE fingerprint IN (SELECT fingerprint FROM lancamentos_contabeis WHERE importacao_id=$1)', [results[0]!.id])).rows[0].total, 2);
});

test('falha após o cabeçalho reverte a transação inteira', async () => {
  const fileName = 'transacional-rollback-header.xlsx'; const source = workbook('TMP01', ['50,00', '60,00'], ['01/01/2027', '02/01/2027']); const preview = await analisarContabilidade(source, fileName, { inicio: '2027-01-01', fim: '2027-01-31' });
  await pool.query('DROP TRIGGER IF EXISTS fail_contabil_header_trigger ON importacoes_contabeis'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_header()'); await pool.query(`CREATE FUNCTION fail_contabil_header() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'falha controlada no cabeçalho'; END$$`); await pool.query('CREATE TRIGGER fail_contabil_header_trigger BEFORE INSERT ON importacoes_contabeis FOR EACH ROW EXECUTE FUNCTION fail_contabil_header()');
  await assert.rejects(() => confirmarContabilidade(preview.token)); await pool.query('DROP TRIGGER fail_contabil_header_trigger ON importacoes_contabeis'); await pool.query('DROP FUNCTION fail_contabil_header()'); await assertNoPartialImport(fileName, parseContabilidade(source).map(row => row.fingerprint));
});

test('falha durante os lançamentos reverte cabeçalho e itens', async () => {
  const fileName = 'transacional-rollback-items.xlsx'; const source = workbook('TMP01', ['70,00', '80,00'], ['01/02/2027', '02/02/2027']); const preview = await analisarContabilidade(source, fileName, { inicio: '2027-02-01', fim: '2027-02-28' });
  await pool.query('DROP TRIGGER IF EXISTS fail_contabil_item_trigger ON lancamentos_contabeis'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_item()'); await pool.query(`CREATE FUNCTION fail_contabil_item() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'falha controlada no lançamento'; END$$`); await pool.query('CREATE TRIGGER fail_contabil_item_trigger BEFORE INSERT ON lancamentos_contabeis FOR EACH ROW EXECUTE FUNCTION fail_contabil_item()');
  await assert.rejects(() => confirmarContabilidade(preview.token)); await pool.query('DROP TRIGGER fail_contabil_item_trigger ON lancamentos_contabeis'); await pool.query('DROP FUNCTION fail_contabil_item()'); await assertNoPartialImport(fileName, parseContabilidade(source).map(row => row.fingerprint));
});

test('falha na auditoria reverte dados e permite nova tentativa válida', async () => {
  const fileName = 'transacional-rollback-audit.xlsx'; const source = workbook('TMP01', ['90,00', '100,00'], ['01/03/2027', '02/03/2027']); const preview = await analisarContabilidade(source, fileName, { inicio: '2027-03-01', fim: '2027-03-31' });
  await pool.query('DROP TRIGGER IF EXISTS fail_contabil_audit_trigger ON auditoria'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_audit()'); await pool.query(`CREATE FUNCTION fail_contabil_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'falha controlada na auditoria'; END$$`); await pool.query("CREATE TRIGGER fail_contabil_audit_trigger BEFORE INSERT ON auditoria FOR EACH ROW WHEN (NEW.modulo='IMPORTACOES_CONTABEIS') EXECUTE FUNCTION fail_contabil_audit()");
  await assert.rejects(() => confirmarContabilidade(preview.token)); await pool.query('DROP TRIGGER fail_contabil_audit_trigger ON auditoria'); await pool.query('DROP FUNCTION fail_contabil_audit()'); await assertNoPartialImport(fileName, parseContabilidade(source).map(row => row.fingerprint));
  const retry = await confirmarContabilidade(preview.token); assert.equal(retry.total, 2); assert.equal((await pool.query('SELECT count(*)::int total FROM lancamentos_contabeis WHERE importacao_id=$1', [retry.id])).rows[0]!.total, 2);
});

test('exact fingerprint blocks only its row and imports the other ready item', async () => {
  const period = { inicio: '2034-06-01', fim: '2034-06-30' };
  const dates = ['05/06/2034', '06/06/2034'];
  const prior = await analisarContabilidade(workbook('TMP01', ['110,00', '120,00'], dates), 'transacional-fingerprint-anterior.xlsx', period, admin);
  const priorImport = await confirmarContabilidade(prior.token, admin);
  const priorRows = (await pool.query<{ linha_original: number; fingerprint: string; valor_total: string; frota_id: string | null; obra_id: string | null }>('SELECT linha_original,fingerprint,valor_total::text,frota_id,obra_id FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [priorImport.id])).rows;
  assert.equal(priorRows.length, 2);
  const later = await analisarContabilidade(workbook('TMP01', ['110,00', '130,00'], dates), 'transacional-fingerprint-posterior.xlsx', period, admin);
  const resumed = await getContabilidadePreview(later.token, admin);
  const conflict = resumed.itens.find(item => item.linha_original === 2)!;
  assert.equal(conflict.status_duplicidade, 'COMPROVADA');
  assert.equal(conflict.correspondencias_anteriores[0]?.tipo_correspondencia, 'FINGERPRINT');
  assert.equal(conflict.correspondencias_anteriores[0]?.importacao_id, priorImport.id);
  assert.equal(conflict.correspondencias_anteriores[0]?.arquivo_nome, 'transacional-fingerprint-anterior.xlsx');
  assert.equal(conflict.correspondencias_anteriores[0]?.linha_original, 2);
  assert.equal(resumed.progresso?.prontos, 1);
  assert.equal(resumed.progresso?.pendentes, 1);
  await assert.rejects(() => revisarDuplicidadeContabil(later.token, conflict.identificador_ocorrencia, 'APROVAR', null, admin), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'FINGERPRINT_ALREADY_IMPORTED');
  await assert.rejects(() => confirmarContabilidade(later.token, admin), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'DUPLICATE_IN_PREVIOUS_IMPORT');
  const confirmed = await confirmarContabilidadeProntos(later.token, admin);
  assert.equal(confirmed.progresso?.importados, 1);
  assert.equal(confirmed.progresso?.prontos, 0);
  assert.equal(confirmed.progresso?.pendentes, 1);
  assert.equal(confirmed.itens.find(item => item.linha_original === 2)?.situacao_importacao, 'PENDENTE');
  const inserted = (await pool.query<{ linha_original: number; valor_total: string; frota_id: string | null; obra_id: string | null }>('SELECT linha_original,valor_total::text,frota_id,obra_id FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [confirmed.importacao_id])).rows;
  assert.deepEqual(inserted.map(row => row.linha_original), [3]);
  assert.equal(inserted[0]?.valor_total, '130.00');
  assert.ok(inserted[0]?.frota_id);
  assert.ok(inserted[0]?.obra_id);
  assert.deepEqual((await pool.query<{ total: number }>("SELECT count(*)::int total FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND entidade='confirmacao_parcial' AND entidade_id=$1", [later.token])).rows[0], { total: 1 });
  const preserved = (await pool.query<{ linha_original: number; fingerprint: string; valor_total: string; frota_id: string | null; obra_id: string | null }>('SELECT linha_original,fingerprint,valor_total::text,frota_id,obra_id FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [priorImport.id])).rows;
  assert.deepEqual(preserved, priorRows);
});

test('confirmation refresh catches a fingerprint imported after preview analysis', async () => {
  const period = { inicio: '2037-09-01', fim: '2037-09-30' };
  const dates = ['05/09/2037', '06/09/2037'];
  const pendingPreview = await analisarContabilidade(workbook('TMP01', ['410,00', '420,00'], dates), 'transacional-fingerprint-race-preview.xlsx', period, admin);
  assert.equal(pendingPreview.progresso?.prontos, 2);
  assert.equal(pendingPreview.itens.find(item => item.linha_original === 2)?.status_duplicidade, 'NOVO');
  const earlier = await analisarContabilidade(workbook('TMP01', ['410,00', '430,00'], dates), 'transacional-fingerprint-race-anterior.xlsx', period, admin);
  await confirmarContabilidade(earlier.token, admin);
  const confirmed = await confirmarContabilidadeProntos(pendingPreview.token, admin);
  const collision = confirmed.itens.find(item => item.linha_original === 2)!;
  assert.equal(collision.status_duplicidade, 'COMPROVADA');
  assert.equal(collision.correspondencias_anteriores[0]?.arquivo_nome, 'transacional-fingerprint-race-anterior.xlsx');
  assert.equal(confirmed.progresso?.importados, 1);
  assert.equal(confirmed.progresso?.pendentes, 1);
  assert.equal(confirmed.progresso?.prontos, 0);
  assert.deepEqual((await pool.query<{ linha_original: number }>('SELECT linha_original FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [confirmed.importacao_id])).rows, [{ linha_original: 3 }]);
});

test('normalized-only match stays possible and can be reviewed individually', async () => {
  const period = { inicio: '2035-07-01', fim: '2035-07-31' };
  const dates = ['05/07/2035', '06/07/2035'];
  const previous = await analisarContabilidade(workbook('TMP01', ['210,00', '220,00'], dates, ['OLD-A', 'OLD-B']), 'transacional-normalizada-anterior.xlsx', period, admin);
  await confirmarContabilidade(previous.token, admin);
  const candidate = await analisarContabilidade(workbook('TMP01', ['210,00', '220,00'], dates, ['NEW-A', 'NEW-B']), 'transacional-normalizada-candidata.xlsx', period, admin);
  const resumed = await getContabilidadePreview(candidate.token, admin);
  const item = resumed.itens.find(value => value.linha_original === 2)!;
  assert.equal(item.status_duplicidade, 'POSSIVEL');
  assert.equal(item.correspondencias_anteriores[0]?.tipo_correspondencia, 'NORMALIZADA');
  const reviewed = await revisarDuplicidadeContabil(candidate.token, item.identificador_ocorrencia, 'APROVAR', null, admin);
  assert.equal(reviewed.itens.find(value => value.identificador_ocorrencia === item.identificador_ocorrencia)?.decisao_duplicidade, 'APROVADA');
});

test('resume re-evaluates legacy classification without replacing a valid fleet', async () => {
  const period = { inicio: '2036-08-01', fim: '2036-08-31' };
  const preview = await analisarContabilidade(workbook('TMP01', ['310,00', '320,00'], ['05/08/2036', '06/08/2036']), 'transacional-classificacao-antiga.xlsx', period, admin);
  const first = preview.itens.find(item => item.linha_original === 2)!;
  const fleetId = first.frota_id;
  assert.ok(fleetId);
  const stored = (await pool.query<{ previa: any }>('SELECT previa FROM previas_contabeis WHERE token=$1', [preview.token])).rows[0]!.previa;
  const old = stored.itens.find((item: { linha_original: number }) => item.linha_original === 2);
  old.classificacao = 'PENDENTE'; old.classificacao_financeira = null; old.natureza_revisao = 'PENDENTE'; old.destinacao_revisao = 'PENDENTE'; old.revisao_status = 'PENDENTE'; old.motivo_pendencia = 'CLASSIFICACAO_NAO_MAPEADA,FROTA_NAO_IDENTIFICADA';
  await pool.query('UPDATE previas_contabeis SET previa=$2::jsonb WHERE token=$1', [preview.token, JSON.stringify(stored)]);
  const resumed = await getContabilidadePreview(preview.token, admin);
  const reevaluated = resumed.itens.find(item => item.linha_original === 2)!;
  assert.equal(reevaluated.classificacao, 'PECAS_EXTERNAS');
  assert.equal(reevaluated.frota_id, fleetId);
  assert.equal(reevaluated.destinacao_revisao, 'APLICACAO_DIRETA_FROTA');
  assert.equal(reevaluated.motivo_pendencia?.includes('FROTA_NAO_IDENTIFICADA') ?? false, false);
  assert.equal(reevaluated.situacao_importacao, 'PRONTO');
  assert.equal(resumed.progresso?.pendentes, 0);
});

test('despesas compartilhadas pendentes persistem sem elegibilidade financeira', async () => {
  const fileName = 'transacional-shared-pendente.xlsx'; const source = workbook('FROTAS DIVERSAS', ['110,00', '120,00'], ['01/04/2027', '02/04/2027']); const preview = await analisarContabilidade(source, fileName, { inicio: '2027-04-01', fim: '2027-04-30' });
  assert.equal(preview.confirmacao_bloqueada, false); assert.equal(preview.compartilhadas_aguardando, 2); assert.equal(preview.total_elegivel, '0.00');
  const result = await confirmarContabilidade(preview.token); const rows = (await pool.query<{ despesa_compartilhada_status: string; valor_total: string }>('SELECT despesa_compartilhada_status,valor_total::text FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [result.id])).rows;
  assert.equal(rows.length, 2); assert.ok(rows.every(row => row.despesa_compartilhada_status === 'AGUARDANDO_DECISAO')); assert.deepEqual(rows.map(row => row.valor_total), ['110.00', '120.00']);
});

test('historico sem periodo continua NULL e bloqueia nova confirmacao ate reconciliacao', async () => {
  const legacyName = 'transacional-legacy-unknown-period.xlsx';
  const newName = 'transacional-blocked-by-legacy.xlsx';
  const legacy = (await pool.query<{ id: string }>("INSERT INTO importacoes_contabeis(arquivo_nome,hash_arquivo,tamanho_bytes) VALUES($1,$2,0) RETURNING id", [legacyName, 'f'.repeat(64)])).rows[0]!;
  try {
    const source = workbook('TMP01', ['25,00', '26,00'], ['01/07/2027', '02/07/2027']);
    const preview = await analisarContabilidade(source, newName, { inicio: '2027-07-01', fim: '2027-07-31' });
    assert.equal(preview.historico_sem_periodo, 1);
    assert.equal(preview.confirmacao_bloqueada, true);
    await assert.rejects(() => confirmarContabilidade(preview.token), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'LEGACY_PERIODS_UNRECONCILED');
    assert.deepEqual(await countForFile(newName), { imports: 0, items: 0, audits: 0 });
    const preserved = await pool.query('SELECT periodo_inicio,periodo_fim FROM importacoes_contabeis WHERE id=$1', [legacy.id]);
    assert.deepEqual(preserved.rows[0], { periodo_inicio: null, periodo_fim: null });
  } finally {
    await pool.query('DELETE FROM importacoes_contabeis WHERE id=$1', [legacy.id]);
  }
});

test('Relatorio reordenado continua bloqueado por duplicidade de conteudo', async () => {
  const source = reorderedWorkbook();
  const preview = await analisarContabilidade(source, 'transacional-reordered.xlsx', { inicio: '2026-11-01', fim: '2026-11-30' });
  assert.ok(preview.itens.every(item => item.duplicado_em_importacao_anterior));
  assert.equal(preview.confirmacao_bloqueada, true);
});

test('Data Conta fora do intervalo declarado bloqueia sem persistir', async () => {
  const source = workbook('TMP01', ['15,00', '16,00'], ['05/11/2026', '06/11/2026']);
  const preview = await analisarContabilidade(source, 'transacional-date-outside.xlsx', { inicio: '2026-11-05', fim: '2026-11-05' });
  assert.equal(preview.fora_periodo, 1);
  assert.equal(preview.confirmacao_bloqueada, true);
  await assert.rejects(() => confirmarContabilidade(preview.token), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'INVALID_ACCOUNTING_PERIOD');
  assert.equal((await countForFile('transacional-date-outside.xlsx')).imports, 0);
});

test('Data Conta anterior ao inicio do intervalo declarado bloqueia sem persistir', async () => {
  const source = workbook('TMP01', ['17,00', '18,00'], ['04/11/2026', '05/11/2026']);
  const preview = await analisarContabilidade(source, 'transacional-date-before.xlsx', { inicio: '2026-11-05', fim: '2026-11-05' });
  assert.equal(preview.fora_periodo, 1);
  assert.equal(preview.confirmacao_bloqueada, true);
  await assert.rejects(() => confirmarContabilidade(preview.token), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'INVALID_ACCOUNTING_PERIOD');
  assert.equal((await countForFile('transacional-date-before.xlsx')).imports, 0);
});

test('Mesmo periodo permite arquivo com lancamentos distintos', async () => {
  const source = workbook('TMP01', ['33,00', '44,00']);
  const preview = await analisarContabilidade(source, 'transacional-overlap.xlsx', { inicio: '2026-11-01', fim: '2026-11-30' });
  assert.equal(preview.confirmacao_bloqueada, false);
  const result = await confirmarContabilidade(preview.token);
  assert.equal(result.total, 2);
  assert.equal((await countForFile('transacional-overlap.xlsx')).items, 2);
});

test('Intervalo parcialmente sobreposto permite lancamentos distintos', async () => {
  const source = workbook('TMP01', ['45,00', '46,00'], ['15/12/2026', '02/01/2027']);
  const preview = await analisarContabilidade(source, 'transacional-overlap-partial.xlsx', { inicio: '2026-12-15', fim: '2027-01-15' });
  assert.equal(preview.confirmacao_bloqueada, false);
  const result = await confirmarContabilidade(preview.token);
  assert.equal(result.total, 2);
  assert.equal((await countForFile('transacional-overlap-partial.xlsx')).items, 2);
});

test('Importacoes concorrentes com conteudo duplicado permitem apenas uma confirmacao', async () => {
  const source = workbook('TMP01', ['151,00', '152,00'], ['01/06/2028', '02/06/2028']);
  const book = XLSX.read(source, { type: 'buffer' });
  const sheet = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets['Relatorio']!, { header: 1 });
  book.Sheets['Relatorio'] = XLSX.utils.aoa_to_sheet([sheet[0]!, sheet[2]!, sheet[1]!]);
  const reordered = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const period = { inicio: '2028-06-01', fim: '2028-06-30' };
  const first = await analisarContabilidade(source, 'transacional-race-duplicate-a.xlsx', period);
  const second = await analisarContabilidade(reordered, 'transacional-race-duplicate-b.xlsx', period);
  assert.equal(first.confirmacao_bloqueada, false);
  assert.equal(second.confirmacao_bloqueada, false);
  const outcomes = await Promise.allSettled([confirmarContabilidade(first.token), confirmarContabilidade(second.token)]);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  const rejected = outcomes.find(outcome => outcome.status === 'rejected');
  assert.ok(rejected && rejected.reason instanceof ContabilidadeImportError && rejected.reason.code === 'POSSIBLE_DUPLICATE_REVIEW_REQUIRED');
  const a = await countForFile('transacional-race-duplicate-a.xlsx');
  const b = await countForFile('transacional-race-duplicate-b.xlsx');
  assert.equal(a.imports + b.imports, 1);
  assert.equal(a.items + b.items, 2);
});

test('Importacoes concorrentes de lancamentos distintos no mesmo periodo', async () => {
  const first = await analisarContabilidade(workbook('TMP01', ['81,00', '82,00'], ['01/05/2028', '02/05/2028']), 'transacional-race-a.xlsx', { inicio: '2028-05-01', fim: '2028-05-31' });
  const second = await analisarContabilidade(workbook('TMP01', ['91,00', '92,00'], ['01/05/2028', '02/05/2028']), 'transacional-race-b.xlsx', { inicio: '2028-05-01', fim: '2028-05-31' });
  const outcomes = await Promise.allSettled([confirmarContabilidade(first.token), confirmarContabilidade(second.token)]);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 2);
  assert.equal((await pool.query("SELECT count(*)::int count FROM importacoes_contabeis WHERE arquivo_nome IN ('transacional-race-a.xlsx','transacional-race-b.xlsx')")).rows[0]?.count, 2);
});

test('duplicidade leg?tima exige revis?o ADMIN auditada e decis?o manual separada', async () => {
  const source = duplicateWorkbook();
  const fileName = 'transacional-duplicate-review.xlsx';
  const preview = await analisarContabilidade(source, fileName, { inicio: '2027-05-01', fim: '2027-05-31' });
  assert.equal(preview.confirmacao_bloqueada, true);
  assert.deepEqual(preview.itens.find(item => item.linha_original === 3)?.linhas_duplicadas, [2, 3]);
  const result = await pool.query<{ id: string; username: string; email: string; role: 'ADMIN'; status: 'ATIVO'; must_change_password: boolean }>("SELECT id,username,email,role,status,must_change_password FROM usuarios WHERE role='ADMIN' AND status='ATIVO' LIMIT 1");
  assert.ok(result.rows[0], 'O banco descart?vel precisa de um ADMIN de teste.');
  const admin = { ...result.rows[0], sessionId: 'test-session', tokenHash: 'test-token' } as AuthenticatedRequestUser;
  const operator = { ...admin, role: 'OPERADOR' } as AuthenticatedRequestUser;
  await assert.rejects(() => revisarDuplicidadeContabil(preview.token, 3, 'APROVAR', null, operator), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 403);
  await assert.rejects(() => revisarDuplicidadeContabil(preview.token, 3, 'AGUARDAR', null, admin), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 400);
  const reviewed = await revisarDuplicidadeContabil(preview.token, 3, 'APROVAR', null, admin);
  assert.equal(reviewed.itens.find(item => item.linha_original === 3)?.duplicidade_revisada, true);
  assert.equal(reviewed.itens.find(item => item.linha_original === 3)?.despesa_compartilhada_status, 'AGUARDANDO_DECISAO');
  assert.equal(reviewed.total_elegivel, '0.00');
  assert.equal(reviewed.confirmacao_bloqueada, true, 'the other matching occurrence still needs its own ADMIN decision');
  await assert.rejects(() => revisarDuplicidadeContabil(preview.token, 3, 'APROVAR', null, admin), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'DUPLICATE_REVIEW_ALREADY_DECIDED');
  const reviewedPair = await revisarDuplicidadeContabil(preview.token, 2, 'APROVAR', null, admin);
  assert.equal(reviewedPair.confirmacao_bloqueada, false);
  assert.equal(reviewedPair.total_elegivel, '0.00');
  await decidirDespesaCompartilhada(preview.token, 2, 'APROVAR', null, admin);
  await decidirDespesaCompartilhada(preview.token, 3, 'APROVAR', null, admin);
  assert.equal((await getContabilidadePreview(preview.token, admin)).total_elegivel, '280.00');
  const auditPair = await pool.query<{ dados_posteriores: Record<string, unknown> }>("SELECT dados_posteriores FROM auditoria WHERE entidade='revisao_duplicidade_previa' AND entidade_id=ANY($1::text[])", [[preview.token + ':2', preview.token + ':3']]);
  assert.equal(auditPair.rows.length, 2);
  assert.deepEqual(auditPair.rows.map(row => row.dados_posteriores.linha_original).sort(), [2, 3]);
  assert.ok(auditPair.rows.every(row => row.dados_posteriores.arquivo_nome === fileName && row.dados_posteriores.hash_arquivo === preview.hash_arquivo && row.dados_posteriores.decisao === 'APROVAR'));
  const audit = await pool.query<{ username: string; role: string; created_at: Date; dados_posteriores: Record<string, unknown> }>("SELECT username,role,created_at,dados_posteriores FROM auditoria WHERE entidade='revisao_duplicidade_previa' AND entidade_id=$1", [preview.token + ':3']);
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0]?.username, admin.username);
  assert.equal(audit.rows[0]?.role, 'ADMIN');
  assert.ok(audit.rows[0]?.created_at instanceof Date);
  assert.equal(audit.rows[0]?.dados_posteriores.decisao, 'APROVAR');
  assert.equal(audit.rows[0]?.dados_posteriores.arquivo_nome, fileName);
  assert.equal(audit.rows[0]?.dados_posteriores.hash_arquivo, preview.hash_arquivo);
  assert.equal(audit.rows[0]?.dados_posteriores.linha_original, 3);
  assert.deepEqual(audit.rows[0]?.dados_posteriores.linhas_envolvidas, [2, 3]);
  await assert.rejects(() => decidirDespesaCompartilhada(preview.token, 3, 'DESCONSIDERAR', null, admin), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'MANUAL_DECISION_ALREADY_SET');
  const imported = await confirmarContabilidade(preview.token, admin);
  const persisted = await pool.query<{ count: number; total: string }>('SELECT count(*)::int count,coalesce(sum(valor_total),0)::numeric(18,2)::text total FROM lancamentos_contabeis WHERE importacao_id=$1', [imported.id]);
  assert.deepEqual(persisted.rows[0], { count: 2, total: '280.00' });
});

test('revisao ADMIN permite desconsiderar somente a ocorrencia selecionada e audita a decisao', async () => {
  const fileName = 'transacional-duplicate-disregard.xlsx';
  const preview = await analisarContabilidade(duplicateWorkbook('05/07/2027'), fileName, { inicio: '2027-07-01', fim: '2027-07-31' });
  const adminResult = await pool.query<{ id: string; username: string; email: string; role: 'ADMIN'; status: 'ATIVO'; must_change_password: boolean }>("SELECT id,username,email,role,status,must_change_password FROM usuarios WHERE role='ADMIN' AND status='ATIVO' LIMIT 1");
  assert.ok(adminResult.rows[0]);
  const admin = { ...adminResult.rows[0], sessionId: 'test-session', tokenHash: 'test-token' } as AuthenticatedRequestUser;
  const reviewed = await revisarDuplicidadeContabil(preview.token, 3, 'DESCONSIDERAR', null, admin);
  assert.equal(reviewed.itens.find(item => item.linha_original === 3)?.despesa_compartilhada_status, 'AGUARDANDO_DECISAO');
  assert.equal(reviewed.itens.find(item => item.linha_original === 3)?.decisao_duplicidade, 'DESCONSIDERADA');
  assert.equal(reviewed.itens.find(item => item.linha_original === 2)?.despesa_compartilhada_status, 'AGUARDANDO_DECISAO');
  assert.equal(reviewed.total_elegivel, '0.00');
  const audit = await pool.query<{ dados_posteriores: Record<string, unknown> }>("SELECT dados_posteriores FROM auditoria WHERE entidade='revisao_duplicidade_previa' AND entidade_id=$1", [preview.token + ':3']);
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0]?.dados_posteriores.decisao, 'DESCONSIDERAR');
  assert.equal(audit.rows[0]?.dados_posteriores.arquivo_nome, fileName);
  assert.equal(audit.rows[0]?.dados_posteriores.linha_original, 3);
});

test('revisao ADMIN nao remove bloqueio de valor invalido', async () => {
  const preview = await analisarContabilidade(duplicateWithInvalidValueWorkbook(), 'transacional-duplicate-invalid.xlsx', { inicio: '2027-06-01', fim: '2027-06-30' });
  const adminResult = await pool.query<{ id: string; username: string; email: string; role: 'ADMIN'; status: 'ATIVO'; must_change_password: boolean }>("SELECT id,username,email,role,status,must_change_password FROM usuarios WHERE role='ADMIN' AND status='ATIVO' LIMIT 1");
  assert.ok(adminResult.rows[0]);
  const admin = { ...adminResult.rows[0], sessionId: 'test-session', tokenHash: 'test-token' } as AuthenticatedRequestUser;
  await assert.rejects(() => revisarDuplicidadeContabil(preview.token, 3, 'APROVAR', null, admin), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 409 && error.code === 'INVALID_TOTAL_VALUE');
  assert.equal(preview.itens.find(item => item.linha_original === 3)?.duplicidade_revisada, false);
  assert.equal((await pool.query("SELECT count(*)::int count FROM auditoria WHERE entidade='revisao_duplicidade_previa' AND entidade_id=$1", [preview.token + ':3'])).rows[0]?.count, 0);
});

test('token inválido não confirma', async () => { const captured = responseCapture(); await confirm({ params: { id: 'x' }, authUser: undefined } as never, captured.response); assert.equal(captured.get().statusCode, 400); });

async function previewTestAdmin(): Promise<AuthenticatedRequestUser> {
  const result = await pool.query("SELECT id,username,email,role,status,must_change_password FROM usuarios WHERE role='ADMIN' AND status='ATIVO' LIMIT 1");
  assert.ok(result.rows[0]);
  return { ...result.rows[0], sessionId: 'test-session', tokenHash: 'test-token' } as AuthenticatedRequestUser;
}

test('rascunhos respeitam propriedade e permissoes', async () => {
  const admin = await previewTestAdmin();
  const owner = { ...admin, role: 'OPERADOR' } as AuthenticatedRequestUser;
  const other = { ...owner, id: '00000000-0000-4000-8000-000000000099' };
  const preview = await analisarContabilidade(workbook('TMP01', ['301,00', '302,00']), 'transacional-preview-owner.xlsx', { inicio: '2026-11-01', fim: '2026-11-30' }, owner);

  assert.equal((await getContabilidadePreview(preview.token, owner)).token, preview.token);
  assert.equal((await getContabilidadePreview(preview.token, admin)).token, preview.token);
  assert.ok((await listContabilidadePreviews(owner)).some(row => row.token === preview.token));
  assert.ok((await listContabilidadePreviews(admin)).some(row => row.token === preview.token));
  assert.ok(!(await listContabilidadePreviews(other)).some(row => row.token === preview.token));

  await assert.rejects(() => getContabilidadePreview(preview.token, other), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 404);
  await assert.rejects(() => confirmarContabilidade(preview.token, other), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 404);
  await assert.rejects(() => cancelContabilidadePreview(preview.token, owner), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 403);
});

test('revisoes concorrentes preservam ambas as decisoes no banco', async () => {
  const admin = await previewTestAdmin();
  const preview = await analisarContabilidade(duplicateWorkbook('05/09/2028'), 'transacional-preview-concurrent.xlsx', { inicio: '2028-09-01', fim: '2028-09-30' }, admin);
  const initialVersion = (await pool.query('SELECT versao FROM previas_contabeis WHERE token=$1',[preview.token])).rows[0].versao;

  await Promise.all([
    revisarDuplicidadeContabil(preview.token, 2, 'APROVAR', null, admin),
    revisarDuplicidadeContabil(preview.token, 3, 'DESCONSIDERAR', null, admin)
  ]);

  const recovered = await getContabilidadePreview(preview.token, admin);
  assert.equal(recovered.itens.find(item => item.linha_original === 2)?.decisao_duplicidade, 'APROVADA');
  assert.equal(recovered.itens.find(item => item.linha_original === 3)?.decisao_duplicidade, 'DESCONSIDERADA');
  assert.equal(recovered.total_elegivel, '0.00');
  assert.equal(recovered.itens.find(item => item.linha_original === 2)?.despesa_compartilhada_status, 'AGUARDANDO_DECISAO');
  await decidirDespesaCompartilhada(preview.token, 2, 'APROVAR', null, admin);
  const afterSharedDecision = await getContabilidadePreview(preview.token, admin);
  assert.equal(afterSharedDecision.total_elegivel, '140.00');

  const persisted = await pool.query('SELECT previa, versao FROM previas_contabeis WHERE token=$1', [preview.token]);
  assert.deepEqual(persisted.rows[0].previa, afterSharedDecision);
  assert.equal(persisted.rows[0].versao, initialVersion + 3);
});

test('cancelamento preserva historico sem gerar custos', async () => {
  const admin = await previewTestAdmin();
  const name = 'transacional-preview-cancel.xlsx';
  const preview = await analisarContabilidade(workbook('TMP01', ['401,00', '402,00']), name, { inicio: '2026-11-01', fim: '2026-11-30' }, admin);

  await cancelContabilidadePreview(preview.token, admin);

  const persisted = await pool.query('SELECT status FROM previas_contabeis WHERE token=$1', [preview.token]);
  assert.equal(persisted.rows[0].status, 'CANCELADA');
  assert.ok(!(await listContabilidadePreviews(admin)).some(row => row.token === preview.token));
  await assert.rejects(() => getContabilidadePreview(preview.token, admin));
  await assert.rejects(() => confirmarContabilidade(preview.token, admin));

  const counts = await countForFile(name);
  assert.equal(counts.imports, 0);
  assert.equal(counts.items, 0);
});

after(async () => { await pool.query("DELETE FROM previas_contabeis WHERE arquivo_nome LIKE 'transacional-%'");  await pool.query('DROP TRIGGER IF EXISTS fail_contabil_header_trigger ON importacoes_contabeis'); await pool.query('DROP TRIGGER IF EXISTS fail_contabil_item_trigger ON lancamentos_contabeis'); await pool.query('DROP TRIGGER IF EXISTS fail_contabil_audit_trigger ON auditoria'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_header()'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_item()'); await pool.query('DROP FUNCTION IF EXISTS fail_contabil_audit()'); await pool.query("DELETE FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND (entidade_id LIKE 'transacional-%' OR dados_posteriores->>'arquivo_nome' LIKE 'transacional-%')"); await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id IN (SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE \'transacional-%\')'); await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id IN (SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE \'transacional-%\')'); await pool.query('DELETE FROM importacoes_contabeis WHERE arquivo_nome LIKE \'transacional-%\''); await pool.query('DELETE FROM frotas WHERE id=$1', [fleetId]); await pool.query("DELETE FROM prefixos_frota WHERE codigo='TMP'"); await cleanupWorkFixture(); await pool.end(); });
