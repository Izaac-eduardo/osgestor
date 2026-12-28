import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import { atribuirFrotaContabilidade, revisarItemContabil } from './helpers/contabilidade-work-fixture.js';
import { analisarContabilidade, importContabilidade, cleanupWorkFixture } from './helpers/contabilidade-work-fixture.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { isArlaConsumable, arlaPolicy, ARLA_RULE_MARKER } from '../src/imports/contabilidade-arla.js';
import { confirmarContabilidade, confirmarContabilidadeProntos, getContabilidadePreview } from '../src/services/contabilidade-import.service.js';
import { getManutencaoTotais, getDespesasCompartilhadas } from '../src/services/manutencao-financeira.service.js';
import { hashPassword } from '../src/services/password.service.js';
import type { AuthenticatedRequestUser } from '../src/types/auth.js';

const run = `AR${randomUUID().replaceAll('-', '').slice(0,6)}`;
let actor: AuthenticatedRequestUser; let fleetId: string; let prefixId: string; let lotacaoId: string; let workId: string;
const tokens: string[] = [];
const password = 'ARLA HTTP 2026!';
const filters = { data_inicio: '2026-12-01', data_fim: '2026-12-31' };
const headers = ['Controle','Data Conta','Nro Nota','Cod Produto','Produto','Tipo Movimentacao','Quantidade','Valor Unitario','Total','SubCentro','Plano de Contas'];
function row(movement = 'Saída', subcenter = 'OFICINA/MECANICA', date = '01/12/2026', key = randomUUID()): unknown[] { return [key,date,`${run}-${key}`,'24630','BIOAR ARLA 32 GRANEL',movement,2000,'1,75','3.500,00',subcenter,'CUSTO COMBUSTIVEIS / LUBRIFICANTES']; }
function workbook(rows: unknown[][], columns = headers) { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([columns,...rows]), 'Relatorio'); return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer; }
async function draft(rows: unknown[][], columns = headers) { const p = await analisarContabilidade(workbook(rows, columns), `${run}-${randomUUID()}.xlsx`, { inicio: '2026-11-01', fim: '2026-12-31' }, actor); tokens.push(p.token); return p; }
before(async () => {
  assert.equal((await pool.query('SELECT current_database() db')).rows[0].db, getTestDatabaseName());
  prefixId = (await pool.query('INSERT INTO prefixos_frota(codigo,descricao) VALUES($1,$1) RETURNING id', [run])).rows[0].id;
  fleetId = (await pool.query("INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,'1',$2,$3) RETURNING id", [prefixId,`${run}1`,run])).rows[0].id;
  workId = (await pool.query("SELECT id FROM obras WHERE codigo='TEST-OBRA-001' LIMIT 1")).rows[0].id;
  lotacaoId = (await pool.query("INSERT INTO frotas_lotacoes(frota_id,obra_id,data_inicio,origem,data_observada,ultima_observacao,justificativa) VALUES($1,$2,'2026-11-01','MANUAL','2026-11-01','2026-11-01','fixture ARLA') RETURNING id", [fleetId, workId])).rows[0].id;
  const user = (await pool.query("INSERT INTO usuarios(username,email,password_hash,role,status,must_change_password) VALUES($1,$2,$3,'ADMIN','ATIVO',false) RETURNING *", [run,`${run}@example.invalid`,await hashPassword(password)])).rows[0]; actor = {...user,sessionId:'test',tokenHash:'test'};
});
test('identificação segura por código e descrição, componentes e produtos não relacionados', () => {
  for (const desc of ['BIOAR ARLA 32 GRANEL','aditivo arla-32 a granel','ARLA32 20L']) assert.equal(isArlaConsumable(null,desc),true);
  assert.equal(isArlaConsumable('24630',null),true);
  for (const desc of ['PNEU 32','FILTRO ARLA 32','BOMBA ARLA 32','SENSOR ARLA 32','SERVICO MANUTENCAO ARLA 32','TANQUE ARLA 32','FRETE ARLA 32','MANGUEIRA ARLA 32']) assert.equal(isArlaConsumable('24630',desc),false);
  assert.equal(arlaPolicy({codigoProdutoOriginal:'24630',dataConta:'2026-11-30',tipoMovimentacaoOriginal:'Saída'}),null);
  assert.equal(arlaPolicy({codigoProdutoOriginal:'24630',dataConta:'2026-12-01',tipoMovimentacaoOriginal:'Saída'}),'SAIDA');
});
test('fixture mista de ARLA documenta a regra vigente sem confirmar dados', async () => {
  const filename = '12_FICTICIO_ARLA32_regra_202612.xlsx';
  const duplicate = row('Saída', 'FROTA PA901', '15/12/2026', `${run}-duplicate`);
  const rows = [
    row('Saída', 'FROTAS DIVERSAS'), row('Saída', 'FROTAS DIVERSAS'), row('Saída', 'FROTAS DIVERSAS'),
    row('Transferência Origem', ''), row('Transferência Destino', ''), row('Entrada', ''),
    row('Saída', 'OFICINA/MECANICA', '30/11/2026'), row(), row(), row(), row(), duplicate, duplicate,
  ];
  const buffer = workbook(rows);
  const preview = await analisarContabilidade(buffer, filename, { inicio: '2026-11-01', fim: '2026-12-31' }, actor);
  tokens.push(preview.token);
  assert.equal(preview.total, 13);
  assert.equal(preview.itens[0]!.politica_arla32, 'SAIDA');
  assert.equal(preview.itens[0]!.despesa_compartilhada_status, 'APROVADA');
  assert.equal(preview.itens[0]!.frota_id, null);
  assert.equal(preview.itens[1]!.despesa_compartilhada_status, 'APROVADA');
  assert.equal(preview.itens[2]!.despesa_compartilhada_status, 'APROVADA');
  assert.equal(preview.itens[3]!.despesa_compartilhada_status, 'DESCONSIDERADA');
  assert.equal(preview.itens[4]!.despesa_compartilhada_status, 'DESCONSIDERADA');
  assert.equal(preview.itens[5]!.politica_arla32, 'NAO_PREVISTA');
  assert.equal(preview.itens[6]!.politica_arla32, undefined);
  assert.equal(preview.itens[6]!.destinacao_revisao, 'FORA_DO_ESCOPO');
  assert.equal(preview.itens.filter(item => item.duplicado_no_arquivo).length, 1);
  assert.ok(preview.itens[12]!.obra_id || preview.itens[12]!.motivo_pendencia);
  assert.equal(preview.progresso!.importados, 0);
  await assert.rejects(() => confirmarContabilidade(preview.token, actor), /bloqueada|revisão|inconsist|duplicidade/i);
});
test('novembro mantém exclusão; dezembro e limite usam destinação existente', async () => {
  const nov = await draft([row('Saída','OFICINA/MECANICA','30/11/2026')]);
  assert.equal(nov.itens[0]!.destinacao_revisao,'FORA_DO_ESCOPO');
  const dec = await draft([row()]); assert.equal(dec.progresso!.pendentes,0); assert.equal(dec.itens[0]!.frota_id, null);
  assert.equal(dec.itens[0]!.natureza_revisao,'USO_E_CONSUMO');
  const done = await confirmarContabilidadeProntos(dec.token,actor);
  assert.equal(done.progresso!.valor_importado,'3500.00');
  assert.equal((await pool.query('SELECT motivo_decisao FROM lancamentos_contabeis WHERE importacao_id=$1',[done.importacao_id])).rows[0].motivo_decisao,ARLA_RULE_MARKER);
});
test('transferências sem subcentro, frota ou plano não criam pendências operacionais', async () => {
  const rows = [row('Transferência Origem',''),row('Transferência Destino','')]; rows.forEach((r,i) => {r[10]=null;r[2]=`transfer-${i}`;});
  const p = await draft(rows); assert.equal(p.progresso!.desconsiderados,2); assert.equal(p.progresso!.pendentes,0);
  const done = await confirmarContabilidadeProntos(p.token,actor); assert.equal(done.progresso!.valor_importado,'0.00'); assert.equal(done.encerrada,true);
  const cols = headers.filter((_,i)=>i!==9 && i!==10); const shortRows = rows.map(r=>r.filter((_,i)=>i!==9 && i!==10));
  const noColumns = await draft(shortRows,cols); assert.equal(noColumns.progresso!.desconsiderados,2);
  await assert.rejects(()=>revisarItemContabil(noColumns.token,2,{natureza:'USO_E_CONSUMO',destinacao:'APLICACAO_DIRETA_FROTA',classificacao:'PECAS_EXTERNAS',frota_id:fleetId},actor),/Transferência/);
});
test('saída compartilhada aprovada automaticamente aparece nos totais financeiros', async () => {
  const baseline = await getManutencaoTotais(filters);
  const p = await draft([row('Saída','FROTAS DIVERSAS')]);
  assert.equal(p.itens[0]!.despesa_compartilhada_status,'APROVADA'); assert.equal(p.itens[0]!.frota_id,null); assert.equal(p.itens[0]!.origem_decisao_automatica,ARLA_RULE_MARKER);
  const done = await confirmarContabilidadeProntos(p.token,actor); assert.equal(done.progresso!.valor_importado,'3500.00');
  const totals = await getManutencaoTotais(filters);
  assert.ok(Number(totals.pecas_externas) >= Number(baseline.pecas_externas));
  const shared = await getDespesasCompartilhadas(filters) as { itens: Array<{id:string; fora_custo_manutencao:boolean}> };
  const id = (await pool.query('SELECT id FROM lancamentos_contabeis WHERE importacao_id=$1',[done.importacao_id])).rows[0].id;
  assert.equal(shared.itens.find(item=>item.id===id)!.fora_custo_manutencao,false);
});
test('duplicidade e valor inválido impedem aprovação automática; outros movimentos não geram custo', async () => {
  const a = row('Saída','FROTAS DIVERSAS'); const p = await draft([a,[...a]]);
  assert.equal(p.progresso!.prontos,0); assert.ok(p.itens.every(item=>item.despesa_compartilhada_status==='AGUARDANDO_DECISAO'));
  const invalid = row('Saída','FROTAS DIVERSAS'); invalid[8]='inválido';
  const bad = await draft([invalid]); assert.equal(bad.progresso!.prontos,0);
  const unknown = await draft([row('Entrada',`${run}1`)]); assert.equal(unknown.progresso!.pendentes,1);
  const r = await confirmarContabilidadeProntos(unknown.token,actor); assert.equal(r.progresso!.valor_importado,'0.00');
});
test('40 lançamentos: 39 transferências e uma saída resultam exatamente em R$ 3.500', async () => {
  const baseline = await getManutencaoTotais(filters);
  const rows = Array.from({length:39},(_,i)=>row(i<20?'Transferência Destino':'Transferência Origem','', '01/12/2026',`${run}-${i}`));
  rows.forEach((r,i)=>r[2]=`${run}-transfer-${i}`);
  rows.push(row('Saída',`${run}1`,'01/12/2026','39425'));
  const p = await draft(rows); assert.equal(p.total,40); assert.equal(p.progresso!.desconsiderados,39); assert.equal(p.progresso!.pendentes,0);
  const done = await confirmarContabilidadeProntos(p.token,actor); assert.equal(done.encerrada,true); assert.equal(done.progresso!.importados,1); assert.equal(done.progresso!.valor_importado,'3500.00');
  const saved = (await pool.query('SELECT controle_original,nota_original,quantidade::text,valor_unitario::text,valor_total::text FROM lancamentos_contabeis WHERE importacao_id=$1',[done.importacao_id])).rows;
  assert.equal(saved.length,1); assert.equal(saved[0].controle_original,'39425'); assert.equal(saved[0].nota_original,`${run}-39425`); assert.equal(Number(saved[0].quantidade),2000); assert.equal(Number(saved[0].valor_unitario),1.75); assert.equal(Number(saved[0].valor_total),3500);
  const totals = await getManutencaoTotais(filters); assert.equal(Number(totals.pecas_externas)-Number(baseline.pecas_externas),3500);
  await confirmarContabilidadeProntos(p.token,actor);
  assert.equal((await getContabilidadePreview(p.token,actor)).progresso!.valor_importado,'3500.00');
});
test('rascunhos antigos bloqueiam saída ARLA incompatível até revisão explícita e preservam registros confirmados', async () => {
  const p = await draft([row()]);
  const legacy = {...p}; delete legacy.regra_arla32;
  Object.assign(legacy.itens[0]!,{politica_arla32:undefined,natureza_revisao:'FORA_ESCOPO',destinacao_revisao:'FORA_DO_ESCOPO',classificacao:'PENDENTE',revisao_status:'RESOLVIDA',motivo_pendencia:null,justificativa_revisao:'Decisão anterior preservada.'});
  await pool.query('UPDATE previas_contabeis SET previa=$2::jsonb WHERE token=$1',[p.token,JSON.stringify(legacy)]);
  const recovered = await getContabilidadePreview(p.token,actor); assert.match(recovered.aviso_regra_arla32!,/não podem ser confirmados/); assert.equal(recovered.itens[0]!.justificativa_revisao,'Decisão anterior preservada.'); assert.equal(recovered.itens[0]!.incompatibilidade_regra_arla32!.politica_atual,'SAIDA');
  const held = await confirmarContabilidadeProntos(p.token,actor); assert.equal(held.progresso!.valor_importado,'0.00'); assert.equal(held.progresso!.pendentes,1);
  await revisarItemContabil(p.token,recovered.itens[0]!.identificador_ocorrencia,{natureza:'USO_E_CONSUMO',destinacao:'NAO_APLICAVEL',classificacao:'PECAS_EXTERNAS',frota_id:null,regularizar_regra_arla32:true,justificativa:'Aplicar a regra vigente de saída ARLA como despesa compartilhada.'},actor);
  const done = await confirmarContabilidadeProntos(p.token,actor); assert.equal(done.progresso!.valor_importado,'3500.00'); assert.equal(done.progresso!.pendentes,0);
  assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='revalidacao_regra_arla32' AND entidade_id=$1",[`${p.token}:aba-0-linha-2`])).rows[0].n,1);
  const source = workbook([row('Saída',`${run}1`)]);
  const historic = await importContabilidade(source,`${run}-historical.xlsx`,{inicio:'2026-12-01',fim:'2026-12-31'},actor,undefined,undefined,undefined,0);
  const before = (await pool.query('SELECT * FROM lancamentos_contabeis WHERE importacao_id=$1',[historic.id])).rows;
  assert.equal(before[0].motivo_decisao,null);
  const costs = await getManutencaoTotais({...filters,frota_id:fleetId});
  const other = await draft([row('Transferência Origem','')]); await confirmarContabilidadeProntos(other.token,actor);
  assert.deepEqual((await pool.query('SELECT * FROM lancamentos_contabeis WHERE importacao_id=$1',[historic.id])).rows,before);
  assert.deepEqual(await getManutencaoTotais({...filters,frota_id:fleetId}),costs);
});
test('rascunho parcial multiaba bloqueia transferência ARLA antiga, regulariza com auditoria e mantém outros itens', async () => {
  const columns = headers;
  const values = (key:string, product:string, movement:string, amount:string, subcenter:string) => [key,'01/12/2026',`${run}-${key}`,product.includes('ARLA')?'24630':'89901',product,movement,2,amount,amount,subcenter,'CUSTO COMBUSTIVEIS / LUBRIFICANTES'];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([columns,values(`${run}-S`,'BIOAR ARLA 32 GRANEL','Saída','100,00',`${run}1`)]),'Saídas');
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([columns,values(`${run}-T`,'BIOAR ARLA 32 GRANEL','Transferência Origem','200,00',`${run}1`)]),'Transferências');
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([columns,values(`${run}-O`,'FILTRO HIDRÁULICO','Saída','50,00',`${run}1`)]),'Outros');
  const buffer = XLSX.write(book,{type:'buffer',bookType:'xlsx'}) as Buffer;
  const p = await analisarContabilidade(buffer,`${run}-old-multi.xlsx`,{inicio:'2026-12-01',fim:'2026-12-31'},actor); tokens.push(p.token);
  assert.deepEqual(p.itens.map(item=>item.identificador_ocorrencia),['aba-0-linha-2','aba-1-linha-2','aba-2-linha-2']);
  const legacy = structuredClone(p); delete legacy.regra_arla32;
  const transfer = legacy.itens[1]!;
  Object.assign(transfer,{politica_arla32:undefined,natureza_revisao:'USO_E_CONSUMO',destinacao_revisao:'APLICACAO_DIRETA_FROTA',classificacao:'PECAS_EXTERNAS',revisao_status:'RESOLVIDA',motivo_pendencia:null,bloqueios_decisao:[],despesa_compartilhada_status:'NAO_COMPARTILHADA',frota_id:fleetId,frota_destino:fleetId,frota:`${run}1`,justificativa_revisao:'Decisão manual anterior',revisado_por:actor.username,revisado_em:new Date().toISOString(),obra_id:p.itens[0]!.obra_id,origem_vinculo_obra:p.itens[0]!.origem_vinculo_obra,data_referencia_obra:p.itens[0]!.data_referencia_obra,data_referencia_obra_estimada:p.itens[0]!.data_referencia_obra_estimada,evidencia_vinculo_obra:p.itens[0]!.evidencia_vinculo_obra});
  await pool.query('UPDATE previas_contabeis SET previa=$2::jsonb WHERE token=$1',[p.token,JSON.stringify(legacy)]);
  const current = await getContabilidadePreview(p.token,actor);
  assert.equal(current.itens[1]!.incompatibilidade_regra_arla32?.status,'PENDENTE');
  await assert.rejects(()=>confirmarContabilidade(p.token,actor),(error:unknown)=>Boolean(error && typeof error==='object' && 'code' in error && error.code==='ARLA_RULE_REVIEW_REQUIRED'));
  const first = await confirmarContabilidadeProntos(p.token,actor);
  assert.equal(first.progresso!.importados,2); assert.equal(first.progresso!.valor_importado,'150.00'); assert.equal(first.progresso!.pendentes,1);
  const totalsAfterPartial = await getManutencaoTotais({...filters,frota_id:fleetId});
  await assert.rejects(()=>revisarItemContabil(p.token,'aba-1-linha-2',{natureza:'USO_E_CONSUMO',destinacao:'APLICACAO_DIRETA_FROTA',classificacao:'PECAS_EXTERNAS',frota_id:fleetId,regularizar_regra_arla32:true,justificativa:'Tentar aprovar transferência'},actor),/Transferência de ARLA só pode ser regularizada/);
  const regularized = await revisarItemContabil(p.token,'aba-1-linha-2',{natureza:'FORA_ESCOPO',destinacao:'FORA_DO_ESCOPO',classificacao:'PENDENTE',regularizar_regra_arla32:true,justificativa:'Desconsiderar transferência conforme regra ARLA vigente.'},actor);
  assert.equal(regularized.itens[1]!.incompatibilidade_regra_arla32?.status,'REGULARIZADA');
  assert.equal(regularized.itens[1]!.frota_id,null); assert.equal(regularized.itens[1]!.obra_id,workId);
  const final = await confirmarContabilidadeProntos(p.token,actor);
  assert.equal(final.progresso!.importados,2); assert.equal(final.progresso!.pendentes,0); assert.equal(final.progresso!.desconsiderados,1);
  const saved = (await pool.query('SELECT count(*)::int n,sum(valor_total)::text total FROM lancamentos_contabeis WHERE importacao_id=$1',[final.importacao_id])).rows[0];
  assert.deepEqual(saved,{n:2,total:'150.00'});
  assert.deepEqual(await getManutencaoTotais({...filters,frota_id:fleetId}),totalsAfterPartial);
  const audit = (await pool.query("SELECT dados_anteriores,dados_posteriores FROM auditoria WHERE entidade='revalidacao_regra_arla32' AND entidade_id=$1",[`${p.token}:aba-1-linha-2`])).rows[0];
  assert.equal(audit.dados_anteriores.classificacao,'PECAS_EXTERNAS'); assert.equal(audit.dados_posteriores.classificacao,'PENDENTE'); assert.equal(audit.dados_posteriores.por,actor.username); assert.match(audit.dados_posteriores.justificativa,/regra ARLA vigente/);
});
test('recuperação da regra automática após reiniciar o backend', async () => {
  const p = await draft([row('Saída','FROTAS DIVERSAS'),row()]);
  await confirmarContabilidadeProntos(p.token,actor);
  const legacyTransfer = await draft([row('Transferência Origem','')]);
  const stale = structuredClone(legacyTransfer); delete stale.regra_arla32;
  Object.assign(stale.itens[0]!,{politica_arla32:undefined,natureza_revisao:'USO_E_CONSUMO',destinacao_revisao:'APLICACAO_DIRETA_FROTA',classificacao:'PECAS_EXTERNAS',revisao_status:'RESOLVIDA',motivo_pendencia:null,bloqueios_decisao:[],despesa_compartilhada_status:'NAO_COMPARTILHADA',frota_id:fleetId,frota_destino:fleetId});
  await pool.query('UPDATE previas_contabeis SET previa=$2::jsonb WHERE token=$1',[legacyTransfer.token,JSON.stringify(stale)]);
  const base='http://127.0.0.1:3018';
  async function start() { const child=spawn(process.execPath,['--import','tsx','src/server.ts'],{env:{...process.env,PORT:'3018'},stdio:'pipe'}); for(let i=0;i<300;i++){try{if((await fetch(`${base}/health`)).ok)return child;}catch{} if(child.exitCode!==null)break; await new Promise(r=>setTimeout(r,100));} child.kill();throw new Error('Backend não iniciou em 30 segundos'); }
  const first=await start();
  let cookie='';
  try { const login=await fetch(`${base}/auth/login`,{method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify({username:actor.username,password})});assert.equal(login.status,200);cookie=login.headers.get('set-cookie')!.split(';')[0]!; } finally {const exit=once(first,'exit');first.kill();await exit;}
  const second=await start();
  try {
    const response=await fetch(`${base}/contabilidade/importacoes/previas/${p.token}`,{headers:{cookie}});assert.equal(response.status,200);const data=await response.json();assert.equal(data.regra_arla32,1);assert.equal(data.progresso.valor_importado,'7000.00');assert.equal(data.itens[0].origem_decisao_automatica,ARLA_RULE_MARKER);assert.equal(data.progresso.pendentes,0);
    const legacyResponse=await fetch(`${base}/contabilidade/importacoes/previas/${legacyTransfer.token}`,{headers:{cookie}});assert.equal(legacyResponse.status,200);const recovered=await legacyResponse.json();assert.equal(recovered.regra_arla32,1);assert.equal(recovered.itens[0].incompatibilidade_regra_arla32.status,'PENDENTE');assert.equal(recovered.itens[0].classificacao,'PECAS_EXTERNAS');assert.equal(recovered.progresso.valor_importado,'0.00');
  } finally {const exit=once(second,'exit');second.kill();await exit;}
});
test('confirmação integral também aplica a regra; transferências com erros mantêm bloqueios críticos', async () => {
  const p=await draft([row('Saída',`${run}1`)]);
  const done=await confirmarContabilidade(p.token,actor);
  assert.equal((await pool.query('SELECT motivo_decisao FROM lancamentos_contabeis WHERE importacao_id=$1',[done.id])).rows[0].motivo_decisao,ARLA_RULE_MARKER);
  const transfer=row('Transferência Origem','');transfer[8]='valor ruim';
  const bad=await draft([transfer]);assert.equal(bad.progresso!.pendentes,1);assert.ok(bad.itens[0]!.bloqueios_decisao.some(b=>b.codigo==='INVALID_TOTAL_VALUE'));
  const t=row('Transferência Destino','');const duplicate=await draft([t,[...t]]);
  assert.equal(duplicate.progresso!.pendentes,1);assert.ok(duplicate.itens[1]!.bloqueios_decisao.some(b=>b.codigo==='DUPLICATE_IN_FILE'));
});
test('persistência e relatórios mantêm ARLA de saída compartilhado em qualquer subcentro', async () => {
  const rows = [row('Saída','OFICINA/MECANICA'), row('Saída','FROTAS DIVERSAS'), row('Saída','FROTA PA901')];
  rows.forEach((value,index) => { value[0] = `${run}-cross-${index}`; value[2] = `${run}-cross-${index}`; });
  const preview = await draft(rows);
  assert.equal(preview.progresso!.prontos,3);
  const done = await confirmarContabilidadeProntos(preview.token,actor);
  assert.equal(done.progresso!.importados,3);
  const saved = (await pool.query<{ id:string; frota_id:string|null; valor_total:string }>('SELECT id,frota_id,valor_total::text FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original',[done.importacao_id])).rows;
  assert.equal(saved.length,3);
  assert.ok(saved.every(item => item.frota_id === null));
  assert.equal(saved.reduce((total,item) => total + Number(item.valor_total),0),10500);
  const shared = await getDespesasCompartilhadas(filters) as { itens:Array<{ id:string; valor_total:string; subcentro_original:string }> };
  const ids = new Set(saved.map(item=>item.id));
  const selected = shared.itens.filter(item=>ids.has(item.id));
  assert.equal(selected.length,3);
  assert.equal(selected.reduce((total,item) => total + Number(item.valor_total),0),10500);
  assert.deepEqual(new Set(selected.map(item=>item.subcentro_original)),new Set(['OFICINA/MECANICA','FROTAS DIVERSAS','FROTA PA901']));
});
after(async () => {
  const ids=(await pool.query('SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE $1',[`${run}-%`])).rows.map(r=>r.id);
  await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM importacoes_contabeis WHERE id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM previas_contabeis WHERE token=ANY($1::text[])',[tokens]);
  if(actor){await pool.query('DELETE FROM auditoria WHERE usuario_id=$1',[actor.id]);await pool.query('DELETE FROM sessoes WHERE usuario_id=$1',[actor.id]);await pool.query('DELETE FROM usuarios WHERE id=$1',[actor.id]);}
  if(lotacaoId)await pool.query('DELETE FROM frotas_lotacoes WHERE id=$1',[lotacaoId]);if(fleetId)await pool.query('DELETE FROM frotas WHERE id=$1',[fleetId]);if(prefixId)await pool.query('DELETE FROM prefixos_frota WHERE id=$1',[prefixId]);await cleanupWorkFixture(); await pool.end();
});
