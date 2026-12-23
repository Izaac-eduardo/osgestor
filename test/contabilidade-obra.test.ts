import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test,{before,after} from 'node:test';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { resolveObra } from '../src/services/obra-resolver.service.js';
import { analisarContabilidade, atribuirObraContabilidade, atribuirFrotaContabilidade, confirmarContabilidadeProntos, confirmarContabilidade } from '../src/services/contabilidade-import.service.js';
import { getManutencaoTotais } from '../src/services/manutencao-financeira.service.js';
import { hashPassword } from '../src/services/password.service.js';
import type {AuthenticatedRequestUser} from '../src/types/auth.js';
const run=`WO${randomUUID().replaceAll('-','').slice(0,6)}`;
const works:string[]=[];const fleets:string[]=[];const users:AuthenticatedRequestUser[]=[];const tokens:string[]=[];
let prefix:string;let product:string;let orderNumber=950000000+Math.floor(Math.random()*1000000);
const password='Obras local 2026!';
const ref='2026-12-10';
async function user(role:'ADMIN'|'OPERADOR'|'GESTOR'){
 const username=`${run}${users.length}`;
 const r=(await pool.query("INSERT INTO usuarios(username,email,password_hash,role,status,must_change_password) VALUES($1,$2,$3,$4,'ATIVO',false) RETURNING *",[username,`${username}@example.invalid`,await hashPassword(password),role])).rows[0];const actor={...r,sessionId:'test',tokenHash:'test'};users.push(actor);return actor as AuthenticatedRequestUser;
}
async function fleet(){const id=(await pool.query("INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,$2,$3,$4) RETURNING id",[prefix,String(fleets.length+1),`${run}${fleets.length+1}`,run])).rows[0].id;fleets.push(id);return id as string;}
async function fuel(f:string,w:string,date=ref,deleted=false){return(await pool.query("INSERT INTO abastecimentos(origem_sistema,identificador_externo,data_hora,produto_id,obra_id,tipo_destinatario,frota_id,identificacao_original,litros,valor_total,arquivo_nome_original,payload_original,excluido_at,motivo_exclusao) VALUES('MANUAL',$1,$2,$3,$4,'FROTA',$5,$8,10,50,$6,'{}',CASE WHEN $7::boolean THEN now() ELSE NULL END,CASE WHEN $7::boolean THEN 'Exclusão controlada do teste' ELSE NULL END) RETURNING id",[randomUUID(),`${date} 12:00:00`,product,w,f,run,deleted,run])).rows[0].id;}
async function os(f:string,w:string,date=ref,cancelled=false){return(await pool.query("INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,data_abertura,data_fechamento,status) VALUES($1,$2,$3,'INTERNA',$4,$4,$5) RETURNING id",[++orderNumber,w,f,date,cancelled?'CANCELADA':'FINALIZADA'])).rows[0].id;}
async function draft(f:string|null,actor=users[0]!,date=ref,shared=false,secondFleet?:string){
 const code=f?(await pool.query('SELECT codigo FROM frotas WHERE id=$1',[f])).rows[0].codigo:'OFICINA/MECANICA';
 const rows:unknown[][]=[['Controle','Data Conta','Total','SubCentro','Tipo Movimentacao','Plano de Contas','Produto','Cod Produto'],[randomUUID(),date,'10,00',shared?'FROTAS DIVERSAS':code,'Saída',shared?'CUSTO COMBUSTIVEIS / LUBRIFICANTES':'CUSTO PECAS / OFICINA',shared?'BIOAR ARLA 32 GRANEL':'FILTRO',shared?'24630':'P1']];
 if(secondFleet){const otherCode=(await pool.query('SELECT codigo FROM frotas WHERE id=$1',[secondFleet])).rows[0].codigo;rows.push([randomUUID(),date,'10,00',otherCode,'Saída','CUSTO PECAS / OFICINA','FILTRO','P1']);}
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'Relatorio');
 const p=await analisarContabilidade(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),`${run}-${randomUUID()}.xlsx`,{inicio:'2026-11-01',fim:'2026-12-31'},actor);tokens.push(p.token);return p;
}
before(async()=>{
 assert.equal((await pool.query('SELECT current_database() db')).rows[0].db,getTestDatabaseName());
 prefix=(await pool.query('INSERT INTO prefixos_frota(codigo,descricao) VALUES($1,$1) RETURNING id',[run])).rows[0].id;
 for(let i=0;i<2;i++)works.push((await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$2,'ATIVA') RETURNING id",[`${run}${i}`,`Obra teste ${i}`])).rows[0].id);
 product=(await pool.query("INSERT INTO abastecimento_produtos(codigo,nome,tipo,permite_entrada,permite_distribuicao,permite_abastecimento) VALUES($1,$1,'DIESEL',true,true,true) RETURNING id",[run])).rows[0].id;
 await user('ADMIN');await user('OPERADOR');await user('OPERADOR');await user('GESTOR');
});
test('abastecimento na janela identifica obra com evidências e referência estimada',async()=>{
 const f=await fleet();await fuel(f,works[0]!, '2026-12-08');
 const p=await draft(f);assert.equal(p.itens[0]!.obra_id,works[0]);assert.equal(p.itens[0]!.origem_vinculo_obra,'ABASTECIMENTO');assert.equal(p.itens[0]!.data_referencia_obra,ref);assert.equal(p.itens[0]!.data_referencia_obra_estimada,true);assert.equal(p.progresso!.prontos,1);
 const done=await confirmarContabilidadeProntos(p.token,users[0]);const stored=(await pool.query('SELECT obra_id,origem_vinculo_obra,data_conta::text,data_referencia_obra::text,evidencia_vinculo_obra FROM lancamentos_contabeis WHERE importacao_id=$1',[done.importacao_id])).rows[0];assert.equal(stored.obra_id,works[0]);assert.equal(stored.data_conta,ref);assert.equal(stored.data_referencia_obra,ref);assert.equal(stored.evidencia_vinculo_obra.evidencias.length,1);
});
test('OS identifica obra e abastecimento tem prioridade quando fontes concordam',async()=>{
 const f=await fleet();await os(f,works[0]!);assert.equal((await resolveObra(f,ref)).origem_vinculo_obra,'OS');await fuel(f,works[0]!);const r=await resolveObra(f,ref);assert.equal(r.origem_vinculo_obra,'ABASTECIMENTO');assert.equal(r.evidencias.length,2);
});
test('conflito na mesma fonte ou entre fontes sempre exige revisão manual',async()=>{
 const f=await fleet();await fuel(f,works[0]!);await fuel(f,works[1]!);assert.equal((await resolveObra(f,ref)).situacao,'CONFLITO');
 const g=await fleet();await fuel(g,works[0]!);await os(g,works[1]!);const p=await draft(g);assert.equal(p.itens[0]!.obra_id,null);assert.equal(p.itens[0]!.evidencia_vinculo_obra!.situacao,'CONFLITO');assert.equal(p.progresso!.pendentes,1);
});
test('ausência de histórico, registros excluídos, cancelados e fora da janela',async()=>{
 const f=await fleet();await fuel(f,works[0]!,ref,true);await os(f,works[0]!,ref,true);await fuel(f,works[0]!,'2026-12-07');await os(f,works[0]!,'2026-12-11');assert.equal((await resolveObra(f,ref)).situacao,'SEM_HISTORICO');assert.equal((await draft(f)).progresso!.prontos,0);
});
test('integração futura de lotação usa somente histórico fornecido',async()=>{
 const f=await fleet();const r=await resolveObra(f,ref,pool,async()=>[{origem:'LOTACAO',registro_id:'fixture-historico',obra_id:works[0]!,data:ref}]);assert.equal(r.origem_vinculo_obra,'LOTACAO');assert.equal((await resolveObra(f,ref)).situacao,'SEM_HISTORICO');
});
test('atribuição individual e em massa preservam valores e registram auditoria',async()=>{
 const p=await draft(null,users[1]);const before=p.itens[0]!;
 const r=await atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[0]},users[1]);assert.equal(r.itens[0]!.origem_vinculo_obra,'MANUAL');assert.equal(r.itens[0]!.valor_total,before.valor_total);assert.equal(r.itens[0]!.data_conta,before.data_conta);assert.equal(r.itens[0]!.classificacao,before.classificacao);
 assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='previa_contabil_obra' AND entidade_id=$1",[`${p.token}:2`])).rows[0].n,1);
});
test('alteração da frota invalida inclusive vínculo manual e resolve novamente',async()=>{
 const f=await fleet(),g=await fleet();await fuel(f,works[0]!);await fuel(g,works[1]!);
 const p=await draft(f);await atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[0]},users[0]);
 const changed=await atribuirFrotaContabilidade(p.token,[2],g,users[0]);assert.equal(changed.itens[0]!.obra_id,works[0]);assert.equal(changed.itens[0]!.origem_vinculo_obra,'MANUAL');assert.equal(changed.itens[0]!.obra_invalida,true);assert.equal(changed.progresso!.pendentes,1);
 const h=await fleet();const missing=await atribuirFrotaContabilidade(p.token,[2],h,users[0]);assert.equal(missing.itens[0]!.obra_id,works[0]);assert.equal(missing.itens[0]!.origem_vinculo_obra,'MANUAL');assert.equal(missing.itens[0]!.obra_invalida,false);assert.equal(missing.progresso!.prontos,1);
});
test('correção da referência consulta manutenção anterior à transferência e mantém competência',async()=>{
 const f=await fleet();await fuel(f,works[0]!,'2026-12-01');await fuel(f,works[1]!,ref);
 const p=await draft(f);assert.equal(p.itens[0]!.obra_id,works[1]);const r=await atribuirObraContabilidade(p.token,{linhas_originais:[2],data_referencia_obra:'2026-12-01',consultar_historico:true},users[0]);assert.equal(r.itens[0]!.obra_id,works[0]);assert.equal(r.itens[0]!.data_conta,ref);assert.equal(r.itens[0]!.data_referencia_obra_estimada,false);
});
test('ARLA compartilhado aprova financeiramente, exige obra e dispensa frota fictícia',async()=>{
 const p=await draft(null,users[1],ref,true);assert.equal(p.itens[0]!.despesa_compartilhada_status,'APROVADA');assert.equal(p.progresso!.pendentes,1);
 assert.equal((await confirmarContabilidadeProntos(p.token,users[1])).progresso!.importados,0);
 await atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[0]},users[1]);const done=await confirmarContabilidadeProntos(p.token,users[1]);assert.equal(done.progresso!.valor_importado,'10.00');assert.equal(done.itens[0]!.frota_id,null);
});
test('rota antiga não confirma novos custos sem obra',async()=>{
 const f=await fleet(),p=await draft(f);await assert.rejects(()=>confirmarContabilidade(p.token,users[0]),(e:any)=>e.code==='OBRA_REQUIRED');assert.equal((await pool.query('SELECT count(*)::int n FROM importacoes_contabeis WHERE hash_arquivo=$1',[p.hash_arquivo])).rows[0].n,0);
});
test('rollback de lote inválido e concorrência preservam vínculo e versão',async()=>{
 const p=await draft(null);const before=(await pool.query('SELECT previa,versao FROM previas_contabeis WHERE token=$1',[p.token])).rows[0];await assert.rejects(()=>atribuirObraContabilidade(p.token,{linhas_originais:[2,99],obra_id:works[0]},users[0]));assert.deepEqual((await pool.query('SELECT previa,versao FROM previas_contabeis WHERE token=$1',[p.token])).rows[0],before);
 await Promise.all([atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[0]},users[0]),atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[1]},users[0])]);const persisted=(await pool.query('SELECT previa,versao FROM previas_contabeis WHERE token=$1',[p.token])).rows[0];assert.equal(persisted.versao,before.versao+2);assert.ok(works.includes(persisted.previa.itens[0].obra_id));
});
test('permissões HTTP e recuperação de vínculo manual após reinicialização real',async()=>{
 const p=await draft(null,users[1]);const base='http://127.0.0.1:3019';
 async function start(){const c=spawn(process.execPath,['--import','tsx','src/server.ts'],{env:{...process.env,PORT:'3019'},stdio:'pipe'});for(let i=0;i<100;i++){try{if((await fetch(`${base}/health`)).ok)return c;}catch{}await new Promise(r=>setTimeout(r,100));}c.kill();throw Error('Backend não iniciou');}
 const first=await start();const cookies:string[]=[];
 try{for(const u of users){const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify({username:u.username,password})});assert.equal(r.status,200);cookies.push(r.headers.get('set-cookie')!.split(';')[0]!);}
 const req=(cookie:string)=>fetch(`${base}/contabilidade/importacoes/${p.token}/itens/obra`,{method:'PATCH',headers:{cookie,origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify({linhas_originais:[2],obra_id:works[0]})});assert.equal((await req(cookies[1]!)).status,200);assert.equal((await req(cookies[2]!)).status,404);assert.equal((await req(cookies[3]!)).status,403);assert.equal((await req(cookies[0]!)).status,200);
 }finally{const exit=once(first,'exit');first.kill();await exit;}
 const second=await start();try{const r=await fetch(`${base}/contabilidade/importacoes/previas/${p.token}`,{headers:{cookie:cookies[1]!}});assert.equal(r.status,200);const body=await r.json();assert.equal(body.itens[0].obra_id,works[0]);assert.equal(body.itens[0].origem_vinculo_obra,'MANUAL');}finally{const exit=once(second,'exit');second.kill();await exit;}
});
test('importação parcial retém falta de obra e preserva linhas confirmadas em rascunho antigo',async()=>{
 const f=await fleet(),g=await fleet();const p=await draft(f,users[0],ref,false,g);
 const baseline=await getManutencaoTotais({data_inicio:ref,data_fim:ref});
 assert.equal(p.progresso!.pendentes,2);await atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[0]},users[0]);
 const first=await confirmarContabilidadeProntos(p.token,users[0]);assert.equal(first.progresso!.importados,1);assert.equal(first.progresso!.pendentes,1);assert.equal(first.encerrada,false);
 const original=(await pool.query('SELECT * FROM lancamentos_contabeis WHERE importacao_id=$1',[first.importacao_id])).rows[0];
 assert.equal(Number((await getManutencaoTotais({data_inicio:ref,data_fim:ref})).pecas_externas)-Number(baseline.pecas_externas),10);
 await assert.rejects(()=>atribuirObraContabilidade(p.token,{linhas_originais:[2],obra_id:works[1]},users[0]),/já confirmado/);
 const legacy=JSON.parse(JSON.stringify(first));delete legacy.itens[1].obra_id;delete legacy.itens[1].evidencia_vinculo_obra;delete legacy.itens[1].obra_obrigatoria;
 await pool.query('UPDATE previas_contabeis SET previa=$2::jsonb WHERE token=$1',[p.token,JSON.stringify(legacy)]);
 assert.equal((await confirmarContabilidadeProntos(p.token,users[0])).progresso!.importados,1);
 await atribuirObraContabilidade(p.token,{linhas_originais:[3],obra_id:works[1]},users[0]);const last=await confirmarContabilidadeProntos(p.token,users[0]);assert.equal(last.progresso!.valor_importado,'20.00');assert.equal(last.encerrada,true);
 assert.deepEqual((await pool.query('SELECT * FROM lancamentos_contabeis WHERE id=$1',[original.id])).rows[0],original);
 assert.equal(Number((await getManutencaoTotais({data_inicio:ref,data_fim:ref})).pecas_externas)-Number(baseline.pecas_externas),20);
});
test('lote de duas linhas e falha de gravação revertem vínculos e auditoria integralmente',async()=>{
 const f=await fleet(),g=await fleet();const p=await draft(f,users[0],ref,false,g);
 const before=(await pool.query('SELECT previa,versao FROM previas_contabeis WHERE token=$1',[p.token])).rows[0];const fn=`fail_${run.toLowerCase()}`;
 await pool.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.token='${p.token}' THEN RAISE EXCEPTION 'falha obra controlada'; END IF; RETURN NEW; END $$`);await pool.query(`CREATE TRIGGER ${fn} BEFORE UPDATE ON previas_contabeis FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
 try{await assert.rejects(()=>atribuirObraContabilidade(p.token,{linhas_originais:[2,3],obra_id:works[0]},users[0]),/falha obra/);}finally{await pool.query(`DROP TRIGGER ${fn} ON previas_contabeis`);await pool.query(`DROP FUNCTION ${fn}()`);}
 assert.deepEqual((await pool.query('SELECT previa,versao FROM previas_contabeis WHERE token=$1',[p.token])).rows[0],before);
 assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='previa_contabil_obra' AND entidade_id LIKE $1",[`${p.token}:%`])).rows[0].n,0);
 const r=await atribuirObraContabilidade(p.token,{linhas_originais:[2,3],obra_id:works[0]},users[0]);assert.ok(r.itens.every(item=>item.obra_id===works[0]));assert.equal(r.progresso!.valor_pronto,'20.00');
});
test('novas evidências conflitantes são revalidadas antes da confirmação',async()=>{
 const f=await fleet();await fuel(f,works[0]!);const p=await draft(f);assert.equal(p.progresso!.prontos,1);
 await os(f,works[1]!);const r=await confirmarContabilidadeProntos(p.token,users[0]);assert.equal(r.progresso!.importados,0);assert.equal(r.itens[0]!.evidencia_vinculo_obra!.situacao,'CONFLITO');
});
after(async()=>{
 const ids=(await pool.query('SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE $1',[`${run}-%`])).rows.map(r=>r.id);
 await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM importacoes_contabeis WHERE id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM previas_contabeis WHERE token=ANY($1::text[])',[tokens]);
 await pool.query('DELETE FROM abastecimentos WHERE arquivo_nome_original=$1',[run]);await pool.query('DELETE FROM ordens_servico WHERE frota_id=ANY($1::uuid[])',[fleets]);await pool.query('DELETE FROM frotas WHERE id=ANY($1::uuid[])',[fleets]);if(product)await pool.query('DELETE FROM abastecimento_produtos WHERE id=$1',[product]);if(prefix)await pool.query('DELETE FROM prefixos_frota WHERE id=$1',[prefix]);await pool.query('DELETE FROM obras WHERE id=ANY($1::uuid[])',[works]);
 for(const u of users){await pool.query('DELETE FROM auditoria WHERE usuario_id=$1',[u.id]);await pool.query('DELETE FROM sessoes WHERE usuario_id=$1',[u.id]);await pool.query('DELETE FROM usuarios WHERE id=$1',[u.id]);}await pool.end();
});
