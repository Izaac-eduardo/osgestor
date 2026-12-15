import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test,{before,after} from 'node:test';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import * as XLSX from 'xlsx';
import {pool} from '../src/config/database.js';
import {app} from '../src/app.js';
import {hashPassword} from '../src/services/password.service.js';
import type {AuthenticatedRequestUser} from '../src/types/auth.js';
import {analisarMapa,cancelarMapa,confirmarMapa,getMapa,historicoLotacao,listarLotacoes,revisarMapa,transferirLotacao} from '../src/services/lotacao.service.js';
import {resolveObra} from '../src/services/obra-resolver.service.js';
import {analisarContabilidade,confirmarContabilidadeProntos,atribuirObraContabilidade} from '../src/services/contabilidade-import.service.js';
import {parseMapaEquipamentos} from '../src/imports/mapa-equipamentos.js';
const run=`LT${randomUUID().replaceAll('-','').slice(0,6)}`;
const works:string[]=[],fleets:Array<{id:string;codigo:string}>=[],users:AuthenticatedRequestUser[]=[],mapIds:string[]=[],drafts:string[]=[];
let prefix:string,product:string;let osNumber=940000000+Math.floor(Math.random()*1000000);const password='Lotação local 2026!';
async function createFleet(){const code=`${run}${fleets.length+1}`;const r=(await pool.query("INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,$2,$3,$4) RETURNING id",[prefix,String(fleets.length+1),code,run])).rows[0];const f={id:r.id,codigo:code};fleets.push(f);return f;}
function workbook(rows:unknown[][],headers=['Frota','Obra']){const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet([['Título livre'],[],headers,...rows]),'Aba variável');return XLSX.write(b,{type:'buffer',bookType:'xlsx'})as Buffer;}
function visualWorkbook(sheets:Array<{name:string;rows:unknown[][]}>){const b=XLSX.utils.book_new();for(const sheet of sheets){const ws=XLSX.utils.aoa_to_sheet(sheet.rows);ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:3}}];XLSX.utils.book_append_sheet(b,ws,sheet.name);}return XLSX.write(b,{type:'buffer',bookType:'xlsx'})as Buffer;}
async function analyze(rows:unknown[][],date:string,actor=users[0]!){const p=await analisarMapa(workbook(rows),`${run}-${randomUUID()}.xlsx`,date,actor);if(!mapIds.includes(p.id))mapIds.push(p.id);return p;}
const history=(f:string)=>historicoLotacao(f)as Promise<Array<{id:string;obra_id:string;data_inicio:string;data_fim:string|null;ultima_observacao:string}>>;
const manual=(f:string,w:string,effective:string,observed=effective,retro=false)=>transferirLotacao({frota_id:f,obra_id:w,data_efetiva:effective,data_observada:observed,retroativo_confirmado:retro,justificativa:'Observação real da transferência no cenário de teste'},users[0]);
before(async()=>{
 assert.equal((await pool.query('SELECT current_database() db')).rows[0].db,getTestDatabaseName());prefix=(await pool.query('INSERT INTO prefixos_frota(codigo,descricao) VALUES($1,$1) RETURNING id',[run])).rows[0].id;
 for(let i=0;i<3;i++)works.push((await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$2,'ATIVA') RETURNING id",[`${run}${i}`,`Obra ${run} ${i}`])).rows[0].id);
 product=(await pool.query("INSERT INTO abastecimento_produtos(codigo,nome,tipo,permite_entrada,permite_distribuicao,permite_abastecimento) VALUES($1,$1,'DIESEL',true,true,true) RETURNING id",[run])).rows[0].id;
 for(const role of ['ADMIN','OPERADOR','GESTOR']){const name=`${run}${users.length}`;const r=(await pool.query("INSERT INTO usuarios(username,email,password_hash,role,status,must_change_password) VALUES($1,$2,$3,$4,'ATIVO',false) RETURNING *",[name,`${name}@example.invalid`,await hashPassword(password),role])).rows[0];users.push({...r,sessionId:'test',tokenHash:'test'});}
});
test('cancelamento de prévia exige ADMIN, preserva dados, audita e bloqueia edição/confirmação',async()=>{
 const f=await createFleet();const p=await analyze([[f.codigo,`${run}0`]],'2028-02-01',users[1]);
 await assert.rejects(()=>cancelarMapa(p.id,users[1]),/ADMIN/);
 const cancelled=await cancelarMapa(p.id,users[0]);assert.equal(cancelled.status,'CANCELADA');
 assert.equal((await getMapa(p.id)).status,'CANCELADA');
 await assert.rejects(()=>revisarMapa(p.id,[],users[0]),/cancelado/);
 await assert.rejects(()=>confirmarMapa(p.id,users[0]),/cancelado/);
 assert.equal((await pool.query("SELECT status FROM importacoes_lotacao WHERE id=$1",[p.id])).rows[0].status,'CANCELADA');
 assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='importacao_lotacao' AND entidade_id=$1 AND acao='CANCELAR'",[p.id])).rows[0].n,1);
 const concurrent=await analisarMapa(workbook([[f.codigo,`${run}0`]]),`${run}-cancel-race.xlsx`,'2028-02-02',users[1]);mapIds.push(concurrent.id);
 const results=await Promise.allSettled([cancelarMapa(concurrent.id,users[0]),cancelarMapa(concurrent.id,users[0])]);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(results.filter(result=>result.status==='rejected').length,1);
});
test('leitura por cabeçalhos em posições e abas variáveis rejeita colunas ausentes e ambíguas',()=>{
 const r=parseMapaEquipamentos(workbook([['Obra X','EX01']],['Obra','Frota']));assert.equal(r[0]!.frota_original,'EX01');assert.equal(r[0]!.linha,4);
 assert.throws(()=>parseMapaEquipamentos(workbook([['EX01']],['Equipamento desconhecido'])),/cabeçalhos/);
 assert.throws(()=>parseMapaEquipamentos(workbook([['EX01','EX02','A']],['Frota','Código Frota','Obra'])),/ambíguos/);
});
test('mapa visual lê abas de obra/equipe, cabeçalhos intermediários, mesclagens e coordenadas de origem',()=>{
 const parsed=parseMapaEquipamentos(visualWorkbook([
  {name:'Equipamentos obra COAMO',rows:[['OBRA COAMO'],[],['CAMINHÕES',null,'MOTORISTA'],['CT04',null,'MOTORISTA A'],['CT05',null,'MOTORISTA B']]},
  {name:'Equipe Codorna',rows:[['EQUIPE CODORNA'],[],['ACABADORA',null,'OPERADOR'],['PA06',null,'OPERADOR A']]},
 ]));
 assert.deepEqual(parsed.map(row=>row.frota_original),['CT04','CT05','PA06']);
 assert.deepEqual(parsed.map(row=>row.grupo_tipo),['OBRA','OBRA','EQUIPE']);
 assert.deepEqual(parsed.map(row=>row.obra_original),['COAMO','COAMO','']);
 assert.deepEqual(parsed.map(row=>row.coluna),['A','A','A']);
 assert.deepEqual(parsed.map(row=>row.linha),[4,5,4]);
});
test('códigos repetidos com a mesma obra são consolidados com todas as ocorrências rastreáveis',async()=>{
 const f=await createFleet(),external=`Q${20+Math.floor(Math.random()*70)}`;
 await pool.query("INSERT INTO frota_identificadores_externos(frota_id,origem,identificador,identificador_normalizado) VALUES($1,'VEGA',$2,$2)",[f.id,external]);
 const p=await analisarMapa(visualWorkbook([{name:`Equipamentos obra ${run}0`,rows:[[`OBRA ${run}0`],[],['CAMINHÕES'],[external],[external]]}]),`${run}-same-work.xlsx`,'2028-01-12',users[0]);mapIds.push(p.id);
 assert.equal(p.itens.length,1);assert.equal(p.itens[0]!.acao,'NOVA');assert.equal(p.itens[0]!.ocorrencias!.length,2);assert.equal(p.resumo.EQUIPAMENTOS_CANDIDATOS,1);assert.equal(p.resumo.OCORRENCIAS_ORIGINAIS,2);
 await confirmarMapa(p.id,users[0]);assert.equal((await history(f.id)).length,1);
});
test('duplicidade entre equipes como MC06 exige seleção explícita da ocorrência antes de criar lotação',async()=>{
 const f=await createFleet();const input=visualWorkbook([
  {name:'Equipe Codorna',rows:[['EQUIPE CODORNA'],[],['ACABADORA'],['MC06']]},
  {name:'Equipe Pirulito',rows:[['EQUIPE PIRULITO'],[],['ROLO COMPACTADOR'],['MC06']]},
 ]);
 let p=await analisarMapa(input,`${run}-mc06.xlsx`,'2028-01-20',users[1]);mapIds.push(p.id);
 assert.equal(p.itens.length,2);assert.equal(p.resumo.CONFLITO,2);assert.equal(p.resumo.DUPLICADOS_CONFLITANTES,1);await assert.rejects(()=>confirmarMapa(p.id,users[0]),/Resolva/);
 p=await revisarMapa(p.id,[{chave:p.itens[0]!.chave,selecionar_ocorrencia:true,frota_id:f.id,obra_id:works[0]}],users[1]);
 assert.equal(p.itens.filter(item=>!item.ignorada).length,1);assert.equal(p.itens.find(item=>item.ignorada)?.acao,'IGNORADA');assert.equal(p.itens.find(item=>!item.ignorada)?.acao,'NOVA');
 await confirmarMapa(p.id,users[0]);assert.equal((await history(f.id)).length,1);
});
test('atribuição de obra em lote por grupo atualiza linhas em uma revisão explícita',async()=>{
 const f=await createFleet(),g=await createFleet();let p=await analyze([[f.codigo,''],[g.codigo,'']],'2028-01-25',users[1]);
 assert.equal(p.resumo.OBRA_DESCONHECIDA,2);
 p=await revisarMapa(p.id,p.itens.map(item=>({chave:item.chave,obra_id:works[1]})),users[1]);assert.ok(p.itens.every(item=>item.obra_id===works[1]&&item.acao==='NOVA'));
 await confirmarMapa(p.id,users[0]);assert.equal((await history(f.id))[0]!.obra_id,works[1]);assert.equal((await history(g.id))[0]!.obra_id,works[1]);
});
test('primeira lotação inicia na observação e análise não altera histórico',async()=>{
 const f=await createFleet();const p=await analyze([[f.codigo,`${run}0`]],'2028-01-10');assert.equal(p.resumo.NOVA,1);assert.equal((await history(f.id)).length,0);
 await confirmarMapa(p.id,users[0]);const h=await history(f.id);assert.equal(h.length,1);assert.equal(h[0]!.data_inicio,'2028-01-10');assert.equal((await listarLotacoes('2028-01-09',{busca:f.codigo}))[0]!.obra_id,null);
});
test('mesma obra preserva início e reimportação é idempotente',async()=>{
 const f=await createFleet();const buffer=workbook([[f.codigo,`${run}0`]]);const p=await analisarMapa(buffer,`${run}-repeat.xlsx`,'2028-02-01',users[0]);mapIds.push(p.id);await confirmarMapa(p.id,users[0]);
 const repeat=await analisarMapa(buffer,`${run}-repeat.xlsx`,'2028-02-01',users[1]);assert.equal(repeat.id,p.id);await confirmarMapa(p.id,users[0]);
 const next=await analyze([[f.codigo,`${run}0`]],'2028-02-10');assert.equal(next.resumo.SEM_ALTERACAO,1);await confirmarMapa(next.id,users[0]);const h=await history(f.id);assert.equal(h.length,1);assert.equal(h[0]!.data_inicio,'2028-02-01');assert.equal(h[0]!.ultima_observacao,'2028-02-10');
});
test('transferências sucessivas e consultas antes/depois preservam limites inclusivos',async()=>{
 const f=await createFleet();for(const [date,w]of [['2028-03-01',0],['2028-03-10',1],['2028-03-20',2]]as const){const p=await analyze([[f.codigo,`${run}${w}`]],date);await confirmarMapa(p.id,users[0]);}
 const h=await history(f.id);assert.equal(h.length,3);assert.equal(h[2]!.data_fim,'2028-03-09');assert.equal(h[1]!.data_fim,'2028-03-19');
 assert.equal((await listarLotacoes('2028-03-09',{busca:f.codigo}))[0]!.obra_id,works[0]);assert.equal((await listarLotacoes('2028-03-10',{busca:f.codigo}))[0]!.obra_id,works[1]);assert.equal((await listarLotacoes('2028-03-20',{busca:f.codigo}))[0]!.obra_id,works[2]);
});
test('ausência no mapa sinaliza revisão sem encerrar vigência',async()=>{
 const f=await createFleet(),g=await createFleet();let p=await analyze([[f.codigo,`${run}0`],[g.codigo,`${run}1`]],'2028-04-01');await confirmarMapa(p.id,users[0]);p=await analyze([[f.codigo,`${run}0`]],'2028-04-10');assert.ok(p.ausentes.some(a=>a.frota_id===g.id));await confirmarMapa(p.id,users[0]);assert.equal((await history(g.id))[0]!.data_fim,null);
});
test('frota/obra desconhecidas exigem resolução manual sem cadastrar entidades',async()=>{
 const f=await createFleet();const count=(await pool.query('SELECT count(*)::int n FROM frotas')).rows[0].n;let p=await analyze([['NÃO EXISTE','OBRA DESCONHECIDA']],'2028-05-01',users[1]);assert.equal(p.itens[0]!.acao,'FROTA_DESCONHECIDA');await assert.rejects(()=>confirmarMapa(p.id,users[0]),/Resolva/);
 p=await revisarMapa(p.id,[{chave:p.itens[0]!.chave,frota_id:f.id}],users[1]);assert.equal(p.itens[0]!.acao,'OBRA_DESCONHECIDA');p=await revisarMapa(p.id,[{chave:p.itens[0]!.chave,obra_id:works[0]}],users[1]);await confirmarMapa(p.id,users[0]);assert.equal((await history(f.id))[0]!.obra_id,works[0]);assert.equal((await pool.query('SELECT count(*)::int n FROM frotas')).rows[0].n,count);
});
test('aliases existentes de frota e obra são reaproveitados sem criar vínculos permanentes',async()=>{
 const f=await createFleet();await pool.query("INSERT INTO frota_identificadores_externos(frota_id,origem,identificador,identificador_normalizado) VALUES($1,'VEGA',$2,$2)",[f.id,`${run} ALIAS`.toUpperCase()]);await pool.query("INSERT INTO obra_identificadores_externos(obra_id,origem,identificador,identificador_normalizado) VALUES($1,'VEGA',$2,$2)",[works[0],`${run} OBRA`.toUpperCase()]);const p=await analyze([[`${run} ALIAS`.toUpperCase(),`${run} OBRA`.toUpperCase()]],'2028-05-10');assert.equal(p.itens[0]!.frota_id,f.id);assert.equal(p.itens[0]!.obra_id,works[0]);
});
test('duas obras para a mesma frota no mapa bloqueiam confirmação até decisão explícita',async()=>{
 const f=await createFleet();let p=await analyze([[f.codigo,`${run}0`],[f.codigo,`${run}1`]],'2028-06-01');assert.equal(p.resumo.CONFLITO,2);await assert.rejects(()=>confirmarMapa(p.id,users[0]),/Resolva/);p=await revisarMapa(p.id,[{chave:p.itens[1]!.chave,ignorada:true}],users[1]);await confirmarMapa(p.id,users[0]);assert.equal((await history(f.id)).length,1);
});
test('mapas retroativos não sobrescrevem histórico posterior',async()=>{
 const f=await createFleet();await manual(f.id,works[0]!,'2028-07-10');const before=await history(f.id);const p=await analyze([[f.codigo,`${run}1`]],'2028-07-01');assert.equal(p.resumo.RETROATIVO,1);await assert.rejects(()=>confirmarMapa(p.id,users[0]),/Resolva/);assert.deepEqual(await history(f.id),before);
});
test('transferência manual retroativa exige confirmação e não permite sobrescrever períodos anteriores',async()=>{
 const f=await createFleet();await manual(f.id,works[0]!,'2028-08-01');const map=await analyze([[f.codigo,`${run}0`]],'2028-08-10');await confirmarMapa(map.id,users[0]);
 await assert.rejects(()=>manual(f.id,works[1]!,'2028-08-05','2028-08-15'),/retroativa/);await manual(f.id,works[1]!,'2028-08-05','2028-08-15',true);assert.equal((await history(f.id)).length,2);assert.equal((await history(f.id))[1]!.data_fim,'2028-08-04');await assert.rejects(()=>manual(f.id,works[2]!,'2028-08-02','2028-08-20',true),/sobrescrever/);
});
test('data efetiva conhecida difere da observação e nunca retropreenche a primeira vigência',async()=>{
 const f=await createFleet();await manual(f.id,works[0]!,'2028-09-01');let p=await analyze([[f.codigo,`${run}1`]],'2028-09-20');p=await revisarMapa(p.id,[{chave:p.itens[0]!.chave,data_efetiva:'2028-09-15'}],users[1]);await confirmarMapa(p.id,users[0]);const h=await history(f.id);assert.equal(h[0]!.data_inicio,'2028-09-15');
 const stored=(await pool.query('SELECT data_efetiva_conhecida,to_char(data_observada,\'YYYY-MM-DD\') observada FROM frotas_lotacoes WHERE id=$1',[h[0]!.id])).rows[0];assert.equal(stored.observada,'2028-09-20');assert.equal(stored.data_efetiva_conhecida,true);
});
test('restrição PostgreSQL impede sobreposição mesmo fora do serviço',async()=>{
 const f=await createFleet();await manual(f.id,works[0]!,'2028-10-01');await assert.rejects(()=>pool.query("INSERT INTO frotas_lotacoes(frota_id,obra_id,data_inicio,origem,data_observada,ultima_observacao) VALUES($1,$2,'2028-10-02','MANUAL','2028-10-02','2028-10-02')",[f.id,works[1]]),(e:any)=>e.code==='23P01');
});
test('concorrência entre mapas exige nova revisão e impede duas vigências',async()=>{
 const f=await createFleet();const a=await analyze([[f.codigo,`${run}0`]],'2028-11-01'),b=await analyze([[f.codigo,`${run}1`]],'2028-11-01');const results=await Promise.allSettled([confirmarMapa(a.id,users[0]),confirmarMapa(b.id,users[0])]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await history(f.id)).length,1);
 const c=await analyze([[f.codigo,`${run}2`]],'2028-11-10');await manual(f.id,works[2]!,'2028-11-05');await assert.rejects(()=>confirmarMapa(c.id,users[0]),(e:any)=>e.code==='MAP_STALE');
});
test('falha durante lote reverte vigências, fechamento anterior, importação e auditoria',async()=>{
 const f=await createFleet(),g=await createFleet();await manual(f.id,works[0]!,'2028-12-01');await manual(g.id,works[0]!,'2028-12-01');const p=await analyze([[f.codigo,`${run}1`],[g.codigo,`${run}1`]],'2028-12-10');const before=[await history(f.id),await history(g.id)];const last=[f.id,g.id].sort().at(-1)!;const fn=`fail_${run.toLowerCase()}`;
 await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.frota_id='${last}' THEN RAISE EXCEPTION 'falha lotacao controlada'; END IF; RETURN NEW; END$$`);await pool.query(`CREATE TRIGGER ${fn} BEFORE INSERT ON frotas_lotacoes FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
 try{await assert.rejects(()=>confirmarMapa(p.id,users[0]),/falha lotacao/);}finally{await pool.query(`DROP TRIGGER ${fn} ON frotas_lotacoes`);await pool.query(`DROP FUNCTION ${fn}()`);}
 assert.deepEqual([await history(f.id),await history(g.id)],before);assert.equal((await getMapa(p.id)).status,'EM_REVISAO');assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE modulo='LOTACAO' AND entidade='importacao_lotacao' AND entidade_id=$1 AND acao='IMPORTAR'",[p.id])).rows[0].n,0);await confirmarMapa(p.id,users[0]);
});
test('resolvedor consulta vigência histórica, não futura, e sinaliza conflitos entre fontes',async()=>{
 const f=await createFleet();await manual(f.id,works[0]!,'2026-12-01');await manual(f.id,works[1]!,'2026-12-10');assert.equal((await resolveObra(f.id,'2026-11-30')).situacao,'SEM_HISTORICO');const past=await resolveObra(f.id,'2026-12-05');assert.equal(past.origem_vinculo_obra,'LOTACAO');assert.equal(past.obra_id,works[0]);assert.equal((await resolveObra(f.id,'2026-12-12')).obra_id,works[1]);
 await pool.query("INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,data_abertura,status) VALUES($1,$2,$3,'INTERNA','2026-12-12','ABERTA')",[++osNumber,works[0],f.id]);assert.equal((await resolveObra(f.id,'2026-12-12')).situacao,'CONFLITO');
 const g=await createFleet();await manual(g.id,works[0]!,'2026-12-01');await pool.query("INSERT INTO abastecimentos(origem_sistema,identificador_externo,data_hora,produto_id,obra_id,tipo_destinatario,frota_id,identificacao_original,litros,valor_total,arquivo_nome_original,payload_original) VALUES('MANUAL',$1,'2026-12-12 12:00',$2,$3,'FROTA',$4,$5,10,50,$6,'{}')",[randomUUID(),product,works[1],g.id,run,run]);assert.equal((await resolveObra(g.id,'2026-12-12')).situacao,'CONFLITO');
});
test('integração contábil preserva registros confirmados e vínculos manuais',async()=>{
 const f=await createFleet();await manual(f.id,works[0]!,'2026-12-01');const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet([['Controle','Data Conta','Total','SubCentro','Tipo Movimentacao','Plano de Contas','Produto'],[randomUUID(),'05/12/2026','17,00',f.codigo,'Saída','CUSTO PECAS / OFICINA','FILTRO']]),'Dados');const p=await analisarContabilidade(XLSX.write(b,{type:'buffer',bookType:'xlsx'}),`${run}-account.xlsx`,{inicio:'2026-12-01',fim:'2026-12-31'},users[0]);drafts.push(p.token);assert.equal(p.itens[0]!.origem_vinculo_obra,'LOTACAO');
 await atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[2]},users[0]);const confirmed=await confirmarContabilidadeProntos(p.token,users[0]);assert.equal(confirmed.progresso!.valor_importado,'17.00');const prior=(await pool.query('SELECT * FROM lancamentos_contabeis WHERE importacao_id=$1',[confirmed.importacao_id])).rows;
 await manual(f.id,works[1]!,'2026-12-10');assert.deepEqual((await pool.query('SELECT * FROM lancamentos_contabeis WHERE importacao_id=$1',[confirmed.importacao_id])).rows,prior);assert.equal(prior[0].origem_vinculo_obra,'MANUAL');
});
test('permissões HTTP: operador prepara, ADMIN confirma e GESTOR consulta',async()=>{
 const f=await createFleet();const server=app.listen(0);try{const addr=server.address();assert.ok(addr&&typeof addr==='object');const base=`http://127.0.0.1:${addr.port}`,cookies:string[]=[];
 for(const u of users){const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify({username:u.username,password})});assert.equal(r.status,200);cookies.push(r.headers.get('set-cookie')!.split(';')[0]!);}
 const analyzeRequest=async(cookie:string)=>{const form=new FormData();form.append('arquivo',new Blob([workbook([[f.codigo,`${run}0`]])]),`${run}-http.xlsx`);form.append('data_referencia','2029-01-01');return fetch(`${base}/lotacoes/importacoes/analisar`,{method:'POST',headers:{cookie,origin:'http://localhost:5173'},body:form});};
 assert.equal((await analyzeRequest(cookies[2]!)).status,403);const response=await analyzeRequest(cookies[1]!);assert.equal(response.status,200);const p=await response.json();mapIds.push(p.id);
 const confirm=(cookie:string)=>fetch(`${base}/lotacoes/importacoes/${p.id}/confirmar`,{method:'POST',headers:{cookie,origin:'http://localhost:5173'}});assert.equal((await confirm(cookies[1]!)).status,403);assert.equal((await confirm(cookies[2]!)).status,403);assert.equal((await confirm(cookies[0]!)).status,200);
 assert.equal((await fetch(`${base}/lotacoes?data_referencia=2029-01-01`,{headers:{cookie:cookies[2]!}})).status,200);
 assert.equal((await fetch(`${base}/lotacoes/transferencias`,{method:'POST',headers:{cookie:cookies[1]!,origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify({})})).status,403);
 }finally{await new Promise<void>(r=>server.close(()=>r()));}
});
test('prévia e histórico sobrevivem à reinicialização real do backend',async()=>{
 const f=await createFleet();const p=await analyze([[f.codigo,`${run}0`]],'2029-02-01');await confirmarMapa(p.id,users[0]);const base='http://127.0.0.1:3020';
 async function start(){const c=spawn(process.execPath,['--import','tsx','src/server.ts'],{env:{...process.env,PORT:'3020'},stdio:'pipe'});for(let i=0;i<120;i++){try{if((await fetch(`${base}/health`)).ok)return c;}catch{}await new Promise(r=>setTimeout(r,100));}c.kill();throw Error('Backend não iniciou');}
 let cookie='';const first=await start();try{const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify({username:users[0]!.username,password})});assert.equal(r.status,200);cookie=r.headers.get('set-cookie')!.split(';')[0]!;}finally{const exit=once(first,'exit');first.kill();await exit;}
 const second=await start();try{const response=await fetch(`${base}/lotacoes/importacoes/${p.id}`,{headers:{cookie}});assert.equal(response.status,200);assert.equal((await response.json()).status,'CONFIRMADA');const h=await fetch(`${base}/lotacoes/frotas/${f.id}/historico`,{headers:{cookie}});assert.equal((await h.json())[0].data_inicio,'2029-02-01');}finally{const exit=once(second,'exit');second.kill();await exit;}
});
after(async()=>{
 const ids=(await pool.query('SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE $1',[`${run}-%`])).rows.map(r=>r.id);await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM importacoes_contabeis WHERE id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM previas_contabeis WHERE token=ANY($1::text[])',[drafts]);
 const fids=fleets.map(f=>f.id);await pool.query('DELETE FROM frotas_lotacoes WHERE frota_id=ANY($1::uuid[])',[fids]);await pool.query('DELETE FROM importacoes_lotacao WHERE id=ANY($1::uuid[])',[mapIds]);await pool.query('DELETE FROM abastecimentos WHERE arquivo_nome_original=$1',[run]);await pool.query('DELETE FROM ordens_servico WHERE frota_id=ANY($1::uuid[])',[fids]);await pool.query('DELETE FROM frota_identificadores_externos WHERE frota_id=ANY($1::uuid[])',[fids]);await pool.query('DELETE FROM obra_identificadores_externos WHERE obra_id=ANY($1::uuid[])',[works]);await pool.query('DELETE FROM frotas WHERE id=ANY($1::uuid[])',[fids]);await pool.query('DELETE FROM obras WHERE id=ANY($1::uuid[])',[works]);if(prefix)await pool.query('DELETE FROM prefixos_frota WHERE id=$1',[prefix]);if(product)await pool.query('DELETE FROM abastecimento_produtos WHERE id=$1',[product]);
 for(const u of users){await pool.query('DELETE FROM auditoria WHERE usuario_id=$1',[u.id]);await pool.query('DELETE FROM sessoes WHERE usuario_id=$1',[u.id]);await pool.query('DELETE FROM usuarios WHERE id=$1',[u.id]);}await pool.end();
});
