import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import { atribuirFrotaContabilidade, revisarItemContabil } from './helpers/contabilidade-work-fixture.js';
import { analisarContabilidade, cleanupWorkFixture, importContabilidade } from './helpers/contabilidade-work-fixture.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { hashPassword } from '../src/services/password.service.js';
import { confirmarContabilidadeProntos, getContabilidadePreview, revisarDuplicidadeContabil, decidirDespesaCompartilhada, cancelContabilidadePreview } from '../src/services/contabilidade-import.service.js';
import type { AuthenticatedRequestUser } from '../src/types/auth.js';

const run = `PC${randomUUID().replaceAll('-', '').slice(0, 6)}`;
const tokens: string[] = [];
let actor: AuthenticatedRequestUser;
let fleetId: string;
let prefixId: string;
const password = 'Parcial HTTP 2026!';
const children: ChildProcess[] = [];
function workbook(key: string, duplicate = false) {
  const data = [
    ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas', 'Produto'],
    [key, '05/11/2026', '10,00', `${run}1`, 'Saida', 'CUSTO PECAS / OFICINA', `${key}-FILTRO`],
    [key + '2', '05/11/2026', '20,00', 'OFICINA/MECANICA', 'Saida', 'CUSTO PECAS / OFICINA', `${key}-BOMBA`],
  ];
  if (duplicate) { data[1]![3] = 'FROTAS DIVERSAS'; data[2] = [...data[1]!]; }
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(data), 'Relatorio');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
function semanticWorkbook(key: string, options: { alias?: boolean; total?: string; date?: string; product?: string; movement?: string; second?: boolean } = {}) {
  const headers = ['Controle', options.alias ? 'Data-Conta' : 'Data Conta', 'Nro. Nota', 'Cód Produto', 'Produto', 'Tipo de Movimentação', 'Quantidade', 'Valor Unitário', options.alias ? 'Valor Total' : 'Total', 'Cód. SubCentro', 'SubCentro', 'Cód. Plano de Contas', 'Plano de Contas'];
  const row = [key, options.date ?? '06/11/2026', 'NF-100', '0012', options.product ?? 'Filtro Oficina', options.movement ?? 'Saída', '1,0000', options.total ?? '100,00', options.total ?? '100,00', '0009', `${run}1`, '0001', 'CUSTO SERVICOS'];
  const data = [headers, row];
  if (options.second) data.push([key, '07/11/2026', 'NF-101', '0012', 'Material novo', 'Saída', '1', '250,00', '250,00', '0009', `${run}1`, '0001', 'CUSTO SERVICOS']);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(data), options.alias ? 'Nova aba' : 'Relatorio');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
async function draft(key = randomUUID(), duplicate = false) {
  const preview = await analisarContabilidade(workbook(key, duplicate), `${run}-${key}.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  tokens.push(preview.token); return preview;
}
const snapshot = async (token: string) => (await pool.query('SELECT previa,status,versao FROM previas_contabeis WHERE token=$1', [token])).rows[0];
const total = async (id: string) => (await pool.query('SELECT count(*)::int n, sum(valor_total)::text valor FROM lancamentos_contabeis WHERE importacao_id=$1', [id])).rows[0];
before(async () => {
  assert.equal((await pool.query('SELECT current_database() db')).rows[0].db, getTestDatabaseName());
  prefixId = (await pool.query("INSERT INTO prefixos_frota(codigo,descricao) VALUES($1,$1) RETURNING id", [run])).rows[0].id;
  fleetId = (await pool.query("INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,'1',$2,$3) RETURNING id", [prefixId, `${run}1`, run])).rows[0].id;
  const user = (await pool.query("INSERT INTO usuarios(username,email,password_hash,role,status,must_change_password) VALUES($1,$2,$3,'ADMIN','ATIVO',false) RETURNING *", [run, `${run}@example.invalid`, await hashPassword(password)])).rows[0];
  actor = { ...user, sessionId: 'test', tokenHash: 'test' };
});
test('duas confirmações, idempotência, totais e bloqueio de edição/cancelamento', async () => {
  const preview = await draft();
  let current = await confirmarContabilidadeProntos(preview.token, actor);
  assert.deepEqual(current.progresso, { importados: 1, prontos: 0, pendentes: 1, desconsiderados: 0, valor_importado: '10.00', valor_pronto: '0.00', valor_pendente: '20.00' });
  const id = current.importacao_id!;
  assert.deepEqual(await total(id), { n: 1, valor: '10.00' });
  assert.equal((await snapshot(preview.token)).status, 'PARCIALMENTE_IMPORTADA');
  await confirmarContabilidadeProntos(preview.token, actor);
  const protectedBatch = await atribuirFrotaContabilidade(preview.token, [2], fleetId, actor);
  assert.equal(protectedBatch.atribuicao_lote?.sucessos.length, 0);
  assert.equal(protectedBatch.atribuicao_lote?.pendencias[0]?.linha_original, 2);
  await assert.rejects(() => revisarItemContabil(preview.token, 2, {}, actor), /já confirmado/);
  await assert.rejects(() => cancelContabilidadePreview(preview.token, actor));
  await atribuirFrotaContabilidade(preview.token, [3], fleetId, actor);
  current = await confirmarContabilidadeProntos(preview.token, actor);
  assert.equal(current.importacao_id, id); assert.equal(current.encerrada, true, JSON.stringify({ progresso: current.progresso, pendencias: current.itens.map(item => ({ linha: item.linha_original, motivo: item.motivo_pendencia, bloqueios: item.bloqueios_decisao, status: item.situacao_importacao })) }));
  assert.equal(current.confirmacoes!.length, 2);
  assert.deepEqual(await total(id), { n: 2, valor: '30.00' });
  await confirmarContabilidadeProntos(preview.token, actor);
  assert.deepEqual(await total(id), { n: 2, valor: '30.00' });
});
test('confirmações simultâneas no mesmo rascunho geram um único custo', async () => {
  const p = await draft();
  const [a,b] = await Promise.all([confirmarContabilidadeProntos(p.token, actor), confirmarContabilidadeProntos(p.token, actor)]);
  assert.equal(a.importacao_id, b.importacao_id); assert.deepEqual(await total(a.importacao_id!), { n: 1, valor: '10.00' });
});
test('reenvio e mesmo conteúdo em rascunhos distintos permanecem bloqueados', async () => {
  const key = randomUUID(); const a = await draft(key); const b = await draft(key);
  const outcomes = await Promise.allSettled([confirmarContabilidadeProntos(a.token, actor), confirmarContabilidadeProntos(b.token, actor)]);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  const c = await draft(key); await assert.rejects(() => confirmarContabilidadeProntos(c.token, actor), /outra importação/);
  // Mesmo conteúdo com hash de arquivo diferente (nome da aba alterado).
  const book = XLSX.read(workbook(key), { type: 'buffer' }); book.Sheets.Outra = book.Sheets.Relatorio!; delete book.Sheets.Relatorio; book.SheetNames = ['Outra'];
  const p = await analisarContabilidade(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), `${run}-different.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(p.token);
  const r = await confirmarContabilidadeProntos(p.token, actor); assert.equal(r.progresso!.importados, 0);
});
test('falha no salvamento reverte cabeçalho, custos, auditoria e prévia', async () => {
  const p = await draft(); const before = await snapshot(p.token);
  const fn = `fail_${run.toLowerCase()}`;
  await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.token='${p.token}' THEN RAISE EXCEPTION 'falha parcial controlada'; END IF; RETURN NEW; END $$`);
  await pool.query(`CREATE TRIGGER ${fn} BEFORE UPDATE ON previas_contabeis FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
  try { await assert.rejects(() => confirmarContabilidadeProntos(p.token, actor), /falha parcial/); }
  finally { await pool.query(`DROP TRIGGER ${fn} ON previas_contabeis`); await pool.query(`DROP FUNCTION ${fn}()`); }
  assert.deepEqual(await snapshot(p.token), before);
  assert.equal((await pool.query('SELECT count(*)::int n FROM importacoes_contabeis WHERE hash_arquivo=$1', [p.hash_arquivo])).rows[0].n, 0);
  assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='confirmacao_parcial' AND entidade_id=$1", [p.token])).rows[0].n, 0);
});
test('decisões de duplicidade preservadas entre parcelas; desconsiderado não gera custo', async () => {
  const p = await draft(randomUUID(), true);
  await revisarDuplicidadeContabil(p.token, 2, 'APROVAR', null, actor);
  await decidirDespesaCompartilhada(p.token, 2, 'APROVAR', null, actor);
  const first = await confirmarContabilidadeProntos(p.token, actor);
  assert.equal(first.progresso!.importados, 1); assert.equal(first.progresso!.pendentes, 1);
  await revisarDuplicidadeContabil(p.token, 3, 'DESCONSIDERAR', null, actor);
  const last = await confirmarContabilidadeProntos(p.token, actor);
  assert.equal(last.encerrada, true); assert.equal(last.progresso!.desconsiderados, 1);
  assert.deepEqual(await total(last.importacao_id!), { n: 1, valor: '10.00' });
});
test('recuperação por HTTP após reinicialização real e permissões', async () => {
  const p = await draft(); await confirmarContabilidadeProntos(p.token, actor);
  const base = 'http://127.0.0.1:3017';
  async function start() {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { env: { ...process.env, PORT: '3017' }, stdio: 'pipe' }); children.push(child);
    for (let i=0; i<100; i++) { try { if ((await fetch(`${base}/health`)).ok) return child; } catch {} await new Promise(resolve => setTimeout(resolve, 100)); }
    throw new Error('Backend não iniciou');
  }
  const first = await start();
  const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify({ username: actor.username, password }) });
  assert.equal(login.status, 200); const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const exit = once(first, 'exit'); first.kill(); await exit; const second = await start();
  try {
    const recovered = await fetch(`${base}/contabilidade/importacoes/previas/${p.token}`, { headers: { cookie } });
    assert.equal(recovered.status, 200); const body = await recovered.json(); assert.equal(body.progresso.valor_importado, '10.00'); assert.equal(body.confirmacoes.length, 1);
    const url = `${base}/contabilidade/importacoes/${p.token}/confirmar-prontos`;
    assert.equal((await fetch(url, { method: 'POST', headers: { origin: 'http://localhost:5173' } })).status, 401);
    await pool.query("UPDATE usuarios SET role='GESTOR' WHERE id=$1", [actor.id]);
    assert.equal((await fetch(url, { method: 'POST', headers: { cookie, origin: 'http://localhost:5173' } })).status, 403);
    await pool.query("UPDATE usuarios SET role='OPERADOR' WHERE id=$1", [actor.id]);
    assert.equal((await fetch(url, { method: 'POST', headers: { cookie, origin: 'http://localhost:5173' } })).status, 200);
    await pool.query("UPDATE previas_contabeis SET criado_por='outro-operador' WHERE token=$1", [p.token]);
    assert.equal((await fetch(url, { method: 'POST', headers: { cookie, origin: 'http://localhost:5173' } })).status, 404);
  } finally { const exit = once(second, 'exit'); second.kill(); await exit; await pool.query("UPDATE usuarios SET role='ADMIN' WHERE id=$1", [actor.id]); }
});
test('bloqueios individuais deixam passar outras linhas; integridade do arquivo bloqueia tudo', async () => {
  const key = randomUUID(); const book = XLSX.read(workbook(key), { type: 'buffer' });
  const data = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Relatorio!, { header: 1 });
  data[2]![1] = '05/10/2026'; data[2]![2] = 'valor inválido';
  book.Sheets.Relatorio = XLSX.utils.aoa_to_sheet(data);
  const p = await analisarContabilidade(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), `${run}-critical.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(p.token);
  const result = await confirmarContabilidadeProntos(p.token, actor);
  assert.equal(result.progresso!.importados, 1); assert.equal(result.progresso!.pendentes, 1);
  assert.ok(result.itens[1]!.bloqueios_decisao.some(block => block.codigo === 'INVALID_TOTAL_VALUE'));
  const other = await draft(); const original = await snapshot(other.token);
  await pool.query("UPDATE previas_contabeis SET hash_lancamentos=repeat('0',64) WHERE token=$1", [other.token]);
  await assert.rejects(() => confirmarContabilidadeProntos(other.token, actor), /Integridade/);
  assert.equal((await pool.query('SELECT count(*)::int n FROM importacoes_contabeis WHERE hash_arquivo=$1', [other.hash_arquivo])).rows[0].n, 0);
  assert.deepEqual((await snapshot(other.token)).previa, original.previa);
});
test('duplicidades aprovadas em parcelas distintas respeitam decisões ADMIN', async () => {
  const p = await draft(randomUUID(), true);
  await revisarDuplicidadeContabil(p.token, 2, 'APROVAR', null, actor);
  await decidirDespesaCompartilhada(p.token, 2, 'APROVAR', null, actor);
  await confirmarContabilidadeProntos(p.token, actor);
  await revisarDuplicidadeContabil(p.token, 3, 'APROVAR', null, actor);
  await decidirDespesaCompartilhada(p.token, 3, 'APROVAR', null, actor);
  const r = await confirmarContabilidadeProntos(p.token, actor);
  assert.equal(r.encerrada, true); assert.equal(r.progresso!.valor_importado, '20.00');
  assert.deepEqual(await total(r.importacao_id!), { n: 2, valor: '20.00' });
});
test('estoque e fora do escopo permanecem sem custo e permitem encerramento', async () => {
  const p = await draft();
  await revisarItemContabil(p.token, 3, { natureza: 'ESTOQUE_ALMOXARIFADO', destinacao: 'ESTOQUE_ALMOXARIFADO', classificacao: 'PENDENTE' }, actor);
  const r = await confirmarContabilidadeProntos(p.token, actor);
  assert.equal(r.encerrada, true); assert.equal(r.progresso!.desconsiderados, 1);
  assert.deepEqual(await total(r.importacao_id!), { n: 1, valor: '10.00' });
});
test('frota inativada após análise torna somente suas linhas pendentes', async () => {
  const p = await draft();
  await pool.query("UPDATE frotas SET status='INATIVO' WHERE id=$1", [fleetId]);
  try {
    const r = await confirmarContabilidadeProntos(p.token, actor);
    assert.equal(r.progresso!.importados, 0); assert.equal(r.itens[0]!.frota_inativa, true);
  } finally { await pool.query("UPDATE frotas SET status='ATIVO' WHERE id=$1", [fleetId]); }
  const r = await confirmarContabilidadeProntos(p.token, actor);
  assert.equal(r.progresso!.importados, 1);
});
test('normalized signature: recognized header and display variants require review before cost', async () => {
  const source = semanticWorkbook(`${run}-SEM-100`, { total: '100,00' });
  const prior = await importContabilidade(source, `${run}-normalized-original.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  assert.equal(prior.total, 1);
  const reformatted = semanticWorkbook(`${run}-SEM-100`, { alias: true, total: 'R$ 100,000', date: '2026-11-06', product: '  filtro oficina  ' });
  const preview = await analisarContabilidade(reformatted, `${run}-normalized-equivalent.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(preview.token);
  assert.equal(preview.itens[0]!.status_duplicidade, 'POSSIVEL');
  assert.equal(preview.itens[0]!.duplicado_em_importacao_anterior, true);
  assert.equal(preview.itens[0]!.correspondencias_anteriores[0]!.arquivo_nome, `${run}-normalized-original.xlsx`);
  const before = (await pool.query<{ total: string }>('SELECT coalesce(sum(valor_total),0)::text total FROM lancamentos_contabeis')).rows[0]!.total;
  const held = await confirmarContabilidadeProntos(preview.token, actor);
  assert.equal(held.progresso!.importados, 0); assert.equal(held.progresso!.pendentes, 1);
  assert.equal((await pool.query<{ total: string }>('SELECT coalesce(sum(valor_total),0)::text total FROM lancamentos_contabeis')).rows[0]!.total, before);
  await revisarDuplicidadeContabil(preview.token, 2, 'APROVAR', null, actor);
  const approved = await confirmarContabilidadeProntos(preview.token, actor);
  assert.equal(approved.progresso!.importados, 1);
  assert.equal((await total(approved.importacao_id!)).valor, '100.00');
});
test('historical possible duplicate can be disregarded without adding cost', async () => {
  const source = semanticWorkbook(`${run}-SEM-DISCARD`, { total: '200,00' });
  await importContabilidade(source, `${run}-normalized-discard-source.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  const preview = await analisarContabilidade(semanticWorkbook(`${run}-SEM-DISCARD`, { alias: true, total: 'R$ 200,00' }), `${run}-normalized-discard-target.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(preview.token);
  await revisarDuplicidadeContabil(preview.token, 2, 'DESCONSIDERAR', null, actor);
  const result = await confirmarContabilidadeProntos(preview.token, actor);
  assert.equal(result.progresso!.importados, 0); assert.equal(result.progresso!.desconsiderados, 1); assert.equal(result.encerrada, true);
});
test('same Control with a different movement is not automatically a duplicate', async () => {
  const source = semanticWorkbook(`${run}-SAME-CONTROL`, { total: '300,00', movement: 'Entrada' });
  await importContabilidade(source, `${run}-same-control-source.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  const incoming = await analisarContabilidade(semanticWorkbook(`${run}-SAME-CONTROL`, { total: '300,00', movement: 'Saída' }), `${run}-same-control-new.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(incoming.token);
  assert.equal(incoming.itens[0]!.status_duplicidade, 'NOVO');
  assert.equal(incoming.itens[0]!.correspondencias_anteriores.length, 0);
});
test('legacy draft refreshes historical candidates after the earlier import is committed', async () => {
  const value = semanticWorkbook(`${run}-OLD-DRAFT`, { total: '400,00', alias: true });
  const source = semanticWorkbook(`${run}-OLD-DRAFT`, { total: '400,00' });
  const stale = await analisarContabilidade(value, `${run}-old-draft-target.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(stale.token);
  assert.equal(stale.itens[0]!.status_duplicidade, 'NOVO');
  await importContabilidade(source, `${run}-old-draft-source.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  await pool.query("UPDATE previas_contabeis SET previa=previa #- '{itens,0,correspondencias_anteriores}' #- '{itens,0,status_duplicidade}' #- '{itens,0,ids_correspondencias_revisadas}' WHERE token=$1", [stale.token]);
  const recovered = await getContabilidadePreview(stale.token, actor);
  assert.equal(recovered.itens[0]!.status_duplicidade, 'POSSIVEL');
  assert.equal(recovered.itens[0]!.correspondencias_anteriores.length, 1);
});
test('historical possible duplicate does not block partial confirmation of new items', async () => {
  const source = semanticWorkbook(`${run}-MIXED`, { total: '500,00' });
  await importContabilidade(source, `${run}-mixed-source.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  const mixed = await analisarContabilidade(semanticWorkbook(`${run}-MIXED`, { total: '500,00', alias: true, second: true }), `${run}-mixed-target.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor); tokens.push(mixed.token);
  const result = await confirmarContabilidadeProntos(mixed.token, actor);
  assert.equal(result.progresso!.importados, 1); assert.equal(result.progresso!.pendentes, 1);
  assert.equal((await total(result.importacao_id!)).n, 1);
  assert.equal(result.itens.find(item => item.linha_original === 2)!.situacao_importacao, 'PENDENTE');
});
test('multi-sheet occurrences retain distinct identity and reject ambiguous legacy line selectors', async () => {
  const book = XLSX.utils.book_new();
  const headers = ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas', 'Produto'];
  for (const [name, suffix] of [['Obra A', 'A'], ['Obra B', 'B']] as const) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      headers,
      [`${run}-${suffix}`, '05/11/2026', '10,00', `${run}1`, 'Saida', 'CUSTO PECAS / OFICINA', `${run}-${suffix}-FILTRO`],
    ]), name);
  }
  const preview = await analisarContabilidade(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), `${run}-multi-sheet.xlsx`, { inicio: '2026-11-01', fim: '2026-11-30' }, actor);
  tokens.push(preview.token);
  assert.deepEqual(preview.itens.map(item => [item.identificador_ocorrencia, item.planilha_original, item.linha_original]), [
    ['aba-0-linha-2', 'Obra A', 2], ['aba-1-linha-2', 'Obra B', 2],
  ]);
  const ambiguousBatch = await atribuirFrotaContabilidade(preview.token, [2], fleetId, actor);
  assert.equal(ambiguousBatch.atribuicao_lote?.sucessos.length, 0);
  assert.equal(ambiguousBatch.atribuicao_lote?.pendencias[0]?.linha_original, 2);
  const before = preview.itens.map(item => item.frota_id);
  const afterOne = await atribuirFrotaContabilidade(preview.token, ['aba-1-linha-2'], fleetId, actor);
  assert.equal(afterOne.itens[0]!.frota_id, before[0]);
  assert.equal(afterOne.itens[1]!.frota_id, fleetId);
});
after(async () => {
  for (const child of children) if (child.exitCode === null) child.kill();
  const ids = (await pool.query('SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE $1', [`${run}-%`])).rows.map(row=>row.id);
  await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id=ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM importacoes_contabeis WHERE id=ANY($1::uuid[])', [ids]);
  await pool.query('DELETE FROM previas_contabeis WHERE token=ANY($1::text[])', [tokens]);
  if (actor) { await pool.query('DELETE FROM auditoria WHERE usuario_id=$1', [actor.id]); await pool.query('DELETE FROM sessoes WHERE usuario_id=$1', [actor.id]); await pool.query('DELETE FROM usuarios WHERE id=$1', [actor.id]); }
  if (fleetId) await pool.query('DELETE FROM frotas WHERE id=$1', [fleetId]);
  if (prefixId) await pool.query('DELETE FROM prefixos_frota WHERE id=$1', [prefixId]);
  await cleanupWorkFixture(); await pool.end();
});
