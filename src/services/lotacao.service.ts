import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from '../config/database.js';
import { recordAudit } from './audit.service.js';
import type { AuthenticatedRequestUser } from '../types/auth.js';
import { validObraDate } from './obra-resolver.service.js';
import { normalizeExternalFleetIdentifier } from './frota-identificadores.service.js';
import { normalizeExternalObraIdentifier, resolveExternalObraIdentifier, VEGA_OBRA_ORIGIN, type ExternalObraIdentifier } from './obra-identificadores.service.js';
import type { MapaRow } from '../imports/mapa-equipamentos.js';
import { parseMapaIsolado } from '../imports/mapa-isolado.js';

export class LotacaoError extends Error { constructor(public statusCode:400|403|404|409,message:string,public code='LOTACAO_ERROR'){super(message);} }
type Db=Pick<typeof pool,'query'>;
type History={id:string;frota_id:string;obra_id:string;data_inicio:string;data_fim:string|null;ultima_observacao:string;data_observada:string};
export type PlanRow=MapaRow & { acao:'NOVA'|'TRANSFERENCIA'|'SEM_ALTERACAO'|'FROTA_DESCONHECIDA'|'OBRA_DESCONHECIDA'|'CONFLITO'|'RETROATIVO'|'IGNORADA'; atual?:History; motivo?:string; efetiva:string; frota_correspondencia?:'EXATA'|'ALIAS'|'MANUAL' };
export type MapaPreview={id:string;arquivo_nome:string;data_referencia:string;status:string;itens:PlanRow[];ausentes:Array<{frota_id:string;codigo:string;obra_id:string}>;resumo:Record<string,number>;assinatura:string};
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export function lotacaoDate(v:unknown):string{if(!validObraDate(v))throw new LotacaoError(400,'Data inválida. Use AAAA-MM-DD.');return v;}
function permission(actor:AuthenticatedRequestUser|undefined,admin=false):asserts actor is AuthenticatedRequestUser{if(!actor||!(admin?['ADMIN']:['ADMIN','OPERADOR']).includes(actor.role))throw new LotacaoError(403,admin?'Somente ADMIN pode confirmar ou registrar alterações no histórico.':'Somente ADMIN e OPERADOR podem preparar mapas.');}
async function transaction<T>(operation:(c:PoolClient)=>Promise<T>):Promise<T>{const c=await pool.connect();try{await c.query('BEGIN');const result=await operation(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK').catch(()=>undefined);if(['23P01','23505'].includes((e as {code?:string}).code??''))throw new LotacaoError(409,'Conflito de vigência ou importação concorrente. Atualize a prévia.','CONCURRENT_CONFLICT');throw e;}finally{c.release();}}
const historySelect="SELECT id,frota_id,obra_id,origem,importacao_id,usuario_id,data_efetiva_conhecida,justificativa,criado_em,atualizado_em,to_char(data_inicio,'YYYY-MM-DD') data_inicio,to_char(data_fim,'YYYY-MM-DD') data_fim,to_char(ultima_observacao,'YYYY-MM-DD') ultima_observacao,to_char(data_observada,'YYYY-MM-DD') data_observada FROM frotas_lotacoes";
async function latest(db:Db,f:string){return(await db.query<History>(historySelect+' WHERE frota_id=$1 ORDER BY data_inicio DESC LIMIT 1',[f])).rows[0];}
async function plan(db:Db,id:string,name:string,date:string,status:string,raw:MapaRow[]):Promise<MapaPreview>{
 const fleets=(await db.query<{id:string;codigo:string}>("SELECT id,codigo FROM frotas WHERE status='ATIVO' ORDER BY id")).rows;
 const works=(await db.query<{id:string;codigo:string;nome:string}>("SELECT id,codigo,nome FROM obras WHERE status='ATIVA' ORDER BY id")).rows;
 const aliases=(await db.query<{frota_id:string;identificador_normalizado:string}>("SELECT frota_id,identificador_normalizado FROM frota_identificadores_externos WHERE origem=$1",[VEGA_OBRA_ORIGIN])).rows;
 const workAliases=(await db.query<ExternalObraIdentifier>("SELECT obra_id,origem,identificador,identificador_normalizado FROM obra_identificadores_externos WHERE origem=$1",[VEGA_OBRA_ORIGIN])).rows;
 const lotacaoAliases=(await db.query<{obra_id:string;nome_normalizado:string}>('SELECT a.obra_id,a.nome_normalizado FROM lotacao_obra_aliases a JOIN obras o ON o.id=a.obra_id WHERE a.ativo AND o.status=\'ATIVA\'')).rows;
 const evaluated:PlanRow[]=[];
 for(const row of raw){
  const code=normalizeExternalFleetIdentifier(row.frota_original);
  const exact=fleets.filter(f=>normalizeExternalFleetIdentifier(f.codigo)===code);
  const aliasIds=[...new Set(aliases.filter(a=>a.identificador_normalizado===code).map(a=>a.frota_id))];
  const exactId=exact.length===1?exact[0]?.id:undefined;
  const aliasId=exact.length===0&&aliasIds.length===1&&fleets.some(f=>f.id===aliasIds[0])?aliasIds[0]:undefined;
  const fleetId=row.frota_id??exactId??aliasId;
  const workKey=normalizeExternalObraIdentifier(row.obra_original);
  const directWorks=works.filter(w=>[w.codigo,w.nome].some(v=>normalizeExternalObraIdentifier(v)===workKey));
  const exactWork=workKey&&directWorks.length===1?directWorks[0]?.id:undefined;
  const lotacaoMatches=lotacaoAliases.filter(a=>a.nome_normalizado===workKey);
  const aliasWork=directWorks.length===0&&lotacaoMatches.length===1?lotacaoMatches[0]?.obra_id:undefined;
  const existingWork=directWorks.length===0&&!aliasWork?await resolveExternalObraIdentifier(row.obra_original,works,workAliases):undefined;
  const manualWork=row.obra_correspondencia==='MANUAL'||(!row.obra_correspondencia&&row.obra_id)?row.obra_id:undefined;
  const workId=manualWork??exactWork??aliasWork??existingWork;
  const effective=lotacaoDate(row.data_efetiva??date);
  const item:PlanRow={...row,frota_id:fleetId,obra_id:workId,acao:'NOVA',efetiva:effective,motivo:row.motivo_ignorada,conflito_duplicidade:false,
   frota_correspondencia:row.frota_correspondencia??(row.frota_id?'MANUAL':exactId?'EXATA':aliasId?'ALIAS':undefined),
   obra_correspondencia:manualWork?'MANUAL':exactWork?'EXATA':aliasWork||existingWork?'ALIAS':undefined,
   ocorrencias:row.ocorrencias?.length?row.ocorrencias:[{chave:row.chave,aba:row.aba,linha:row.linha,coluna:row.coluna,grupo_id:row.grupo_id,grupo_tipo:row.grupo_tipo,contexto_original:row.contexto_original,frota_original:row.frota_original,obra_original:row.obra_original,dados_originais:row.dados_originais}]};
  if(row.ignorada)item.acao='IGNORADA';
  else if(!fleetId||!fleets.some(f=>f.id===fleetId))item.acao='FROTA_DESCONHECIDA';
  else if(!workId||!works.some(w=>w.id===workId))item.acao='OBRA_DESCONHECIDA';
  else{
   const current=await latest(db,fleetId);item.atual=current;
   if(effective>date){item.acao='CONFLITO';item.motivo='A data efetiva é posterior à data de observação do mapa.';}
   else if(current&&(date<current.ultima_observacao||effective<current.data_inicio||current.data_fim!==null)){item.acao='RETROATIVO';item.motivo='Mapa retroativo ou vigência atual encerrada exige decisão explícita de ADMIN.';}
   else if(current?.obra_id===workId)item.acao='SEM_ALTERACAO';
   else if(current&&effective<=current.data_inicio){item.acao='CONFLITO';item.motivo='Different work assignments have the same effective start.';}
   else if(current&&effective<=current.ultima_observacao){item.acao='RETROATIVO';item.motivo='A transferência contradiz uma observação posterior e exige decisão explícita de ADMIN.';}
   else if(current)item.acao='TRANSFERENCIA';
  }
  evaluated.push(item);
 }
 const duplicateGroups=new Map<string,PlanRow[]>();
 for(const item of evaluated){
  if(item.ignorada)continue;
  const key=item.frota_id?`F:${item.frota_id}`:`C:${normalizeExternalFleetIdentifier(item.frota_original)}`;
  const group=duplicateGroups.get(key)??[];group.push(item);duplicateGroups.set(key,group);
 }
 const items:PlanRow[]=[];
 for(const [duplicateKey,group] of duplicateGroups){
  if(group.length===1){items.push({...group[0]!,conflito_duplicidade:false});continue;}
  const workKeys=group.map(item=>{
   if(item.obra_id)return `ID:${item.obra_id}`;
   const sourceWork=normalizeExternalFleetIdentifier(item.obra_original);
   return sourceWork&&item.grupo_tipo!=='EQUIPE'&&item.grupo_tipo!=='INDEFINIDO'?`SRC:${sourceWork}`:'';
  });
  const sameWork=workKeys[0]!==''&&workKeys.every(key=>key===workKeys[0]);
  const groupId=`DUP:${duplicateKey}`;
  if(sameWork){
   const first=group[0]!;
   const occurrences=group.flatMap(item=>item.ocorrencias??[]);
   items.push({...first,ocorrencias:occurrences,grupo_duplicidade_id:groupId,conflito_duplicidade:false});
  }else{
   for(const item of group)items.push({...item,grupo_duplicidade_id:groupId,conflito_duplicidade:true,acao:'CONFLITO',motivo:'O equipamento aparece em contextos de obra diferentes ou ambíguos. Selecione uma ocorrência e ignore as demais.'});
  }
 }
 for(const item of evaluated.filter(row=>row.ignorada))items.push(item);
 const present=[...new Set(evaluated.filter(i=>i.frota_id&&!i.ignorada).map(i=>i.frota_id!))];
 const absent=(await db.query<{frota_id:string;codigo:string;obra_id:string}>("SELECT l.frota_id,f.codigo,l.obra_id FROM frotas_lotacoes l JOIN frotas f ON f.id=l.frota_id WHERE l.data_inicio<=$1::date AND (l.data_fim IS NULL OR l.data_fim>=$1::date) AND NOT(l.frota_id=ANY($2::uuid[])) ORDER BY f.codigo",[date,present])).rows;
 const sourceOccurrences=raw.flatMap(row=>row.ocorrencias?.length?row.ocorrencias:[row]);
 const summary:Record<string,number>={};
 for(const item of items)summary[item.acao]=(summary[item.acao]??0)+1;
 summary.AUSENTES=absent.length;
 summary.EQUIPAMENTOS_CANDIDATOS=new Set(sourceOccurrences.map(row=>normalizeExternalFleetIdentifier(row.frota_original))).size;
 summary.OCORRENCIAS_ORIGINAIS=sourceOccurrences.length;
 summary.FROTAS_IDENTIFICADAS=new Set(items.filter(i=>!i.ignorada&&i.frota_id&&fleets.some(f=>f.id===i.frota_id)).map(i=>i.frota_id)).size;
 summary.FROTAS_IDENTIFICADAS_EXATAS=new Set(items.filter(i=>!i.ignorada&&i.frota_id&&i.frota_correspondencia==='EXATA').map(i=>i.frota_id)).size;
 summary.FROTAS_IDENTIFICADAS_POR_ALIAS=new Set(items.filter(i=>!i.ignorada&&i.frota_id&&i.frota_correspondencia==='ALIAS').map(i=>i.frota_id)).size;
 summary.OBRAS_IDENTIFICADAS=new Set(items.filter(i=>!i.ignorada&&i.obra_id&&works.some(w=>w.id===i.obra_id)).map(i=>i.obra_id)).size;
 summary.FROTAS_NAO_IDENTIFICADAS=new Set(items.filter(i=>!i.ignorada&&(!i.frota_id||!fleets.some(f=>f.id===i.frota_id))).map(i=>normalizeExternalFleetIdentifier(i.frota_original))).size;
 summary.OBRAS_NAO_IDENTIFICADAS=items.filter(i=>!i.ignorada&&(!i.obra_id||!works.some(w=>w.id===i.obra_id))).length;
 summary.DUPLICADOS_CONFLITANTES=new Set(items.filter(i=>i.conflito_duplicidade).map(i=>i.grupo_duplicidade_id)).size;
 summary.ABAS_DE_EQUIPE=new Set(sourceOccurrences.filter(row=>row.grupo_tipo==='EQUIPE').map(row=>row.aba)).size;
 const signature=hash(JSON.stringify(items.map(i=>[i.chave,i.frota_id,i.obra_id,i.acao,i.efetiva,i.atual??null,i.ignorada,i.ocorrencias?.map(o=>o.chave)])));
 return{id,arquivo_nome:name,data_referencia:date,status,itens:items,ausentes:absent,resumo:summary,assinatura:signature};
}

async function stored(c:Db,id:string,lock=false){if(!uuid(id))throw new LotacaoError(400,'Identificador de importação inválido.');const row=(await c.query('SELECT *,to_char(data_referencia,\'YYYY-MM-DD\') referencia FROM importacoes_lotacao WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];if(!row)throw new LotacaoError(404,'Importação de lotação não encontrada.');return row;}
export async function analisarMapa(buffer:Buffer,name:string,dateInput:unknown,actor?:AuthenticatedRequestUser):Promise<MapaPreview>{
 permission(actor);const date=lotacaoDate(dateInput);let rows:MapaRow[];try{rows=await parseMapaIsolado(buffer);}catch(e){throw new LotacaoError(400,(e as Error).message);}
 return transaction(async c=>{
  await c.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-lotacao'))");
  const existing=(await c.query('SELECT id,previa FROM importacoes_lotacao WHERE hash_arquivo=$1 AND data_referencia=$2',[hash(buffer),date])).rows[0];if(existing)return existing.previa;
  const id=(await c.query("INSERT INTO importacoes_lotacao(arquivo_nome,hash_arquivo,arquivo_original,data_referencia,previa,criado_por) VALUES($1,$2,$3,$4,'{}',$5) RETURNING id",[name,hash(buffer),buffer,date,actor.id])).rows[0].id;
  const preview=await plan(c,id,name,date,'EM_REVISAO',rows);await c.query('UPDATE importacoes_lotacao SET previa=$2::jsonb WHERE id=$1',[id,JSON.stringify(preview)]);
  await recordAudit({actor,acao:'CRIAR',modulo:'LOTACAO',entidade:'importacao_lotacao',entidadeId:id,dadosPosteriores:{arquivo_nome:name,data_referencia:date,resumo:preview.resumo}},c);return preview;
 });
}
export async function getMapa(id:string){const row=await stored(pool,id);return {...row.previa as MapaPreview,status:row.status};}
export async function revisarMapa(id:string,changes:unknown,actor?:AuthenticatedRequestUser):Promise<MapaPreview>{
 permission(actor);if(!Array.isArray(changes))throw new LotacaoError(400,'Informe as linhas a revisar.');
 return transaction(async c=>{
  const row=await stored(c,id,true);if(row.status!=='EM_REVISAO')throw new LotacaoError(409,row.status==='CANCELADA'?'Mapa cancelado não pode ser editado.':'Mapa já confirmado.','MAP_CANCELLED');
  const raw:MapaRow[]=row.previa.itens;
  for(const change of changes){
   if(!change||typeof change.chave!=='string')throw new LotacaoError(400,'Chave de linha inválida.');
   const item=raw.find(i=>i.chave===change.chave);if(!item)throw new LotacaoError(400,'Linha não pertence ao mapa.');
   if(change.selecionar_ocorrencia===true){
    const groupId=item.grupo_duplicidade_id;
    const siblings=groupId?raw.filter(i=>i.grupo_duplicidade_id===groupId):[];
    if(!groupId||siblings.length<2)throw new LotacaoError(409,'Esta linha não pertence a um conflito de equipamento repetido.');
    for(const sibling of siblings)sibling.ignorada=sibling.chave!==item.chave;
   }
   for(const field of ['frota_id','obra_id'] as const)if(change[field]!==undefined){
    if(!uuid(change[field]))throw new LotacaoError(400,'Identificação inválida.');
    item[field]=change[field];
    if(field==='frota_id')item.frota_correspondencia='MANUAL';
    if(field==='obra_id')item.obra_correspondencia='MANUAL';
   }
   if(change.data_efetiva!==undefined){if(change.data_efetiva===null)delete item.data_efetiva;else item.data_efetiva=lotacaoDate(change.data_efetiva);}
   if(change.ignorada!==undefined){if(typeof change.ignorada!=='boolean')throw new LotacaoError(400,'Decisão de ignorar inválida.');item.ignorada=change.ignorada;}
  }
  const preview=await plan(c,id,row.arquivo_nome,row.referencia,row.status,raw);
  await c.query('UPDATE importacoes_lotacao SET previa=$2::jsonb,atualizado_em=now() WHERE id=$1',[id,JSON.stringify(preview)]);
  await recordAudit({actor,acao:'EDITAR',modulo:'LOTACAO',entidade:'importacao_lotacao',entidadeId:id,dadosPosteriores:{alteracoes:changes,resumo:preview.resumo}},c);
  return preview;
 });
}

async function move(c:PoolClient,args:{frota:string;obra:string;effective:string;observed:string;known:boolean;origin:'MANUAL'|'IMPORTACAO';importId?:string;justification?:string;retro?:boolean},actor:AuthenticatedRequestUser){
 const current=await latest(c,args.frota);
 if(current){
  if(args.effective<current.data_inicio||current.data_fim!==null)throw new LotacaoError(409,'Não é permitido sobrescrever períodos anteriores ou posteriores.','RETROACTIVE_BLOCKED');
  if(current.obra_id===args.obra){await c.query('UPDATE frotas_lotacoes SET ultima_observacao=GREATEST(ultima_observacao,$2::date),atualizado_em=now() WHERE id=$1',[current.id,args.observed]);await recordAudit({actor,acao:'EDITAR',modulo:'LOTACAO',entidade:'frota_lotacao',entidadeId:current.id,dadosAnteriores:current,dadosPosteriores:{observada_em:args.observed,sem_alteracao_obra:true,importacao_id:args.importId??null,justificativa:args.justification??null}},c);return {acao:'SEM_ALTERACAO',id:current.id};}
  if(args.effective<=current.data_inicio)throw new LotacaoError(409,'A transferência precisa ocorrer depois do início da última vigência.');
  if(args.effective<=current.ultima_observacao&&!args.retro)throw new LotacaoError(409,'Transferência retroativa exige confirmação explícita e justificativa.','RETROACTIVE_CONFIRMATION_REQUIRED');
  await c.query('UPDATE frotas_lotacoes SET data_fim=$2::date-1,atualizado_em=now() WHERE id=$1',[current.id,args.effective]);
  await recordAudit({actor,acao:'EDITAR',modulo:'LOTACAO',entidade:'frota_lotacao',entidadeId:current.id,dadosAnteriores:current,dadosPosteriores:{encerrada_antes_de:args.effective,justificativa:args.justification??null}},c);
 }
 const inserted=(await c.query('INSERT INTO frotas_lotacoes(frota_id,obra_id,data_inicio,origem,importacao_id,usuario_id,data_observada,ultima_observacao,data_efetiva_conhecida,justificativa) VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9) RETURNING id',[args.frota,args.obra,args.effective,args.origin,args.importId??null,actor.id,args.observed,args.known,args.justification??null])).rows[0].id;
 await recordAudit({actor,acao:'CRIAR',modulo:'LOTACAO',entidade:'frota_lotacao',entidadeId:inserted,dadosPosteriores:args},c);return{acao:current?'TRANSFERENCIA':'NOVA',id:inserted};
}
export async function confirmarMapa(id:string,actor?:AuthenticatedRequestUser):Promise<MapaPreview>{
 permission(actor,true);return transaction(async c=>{const row=await stored(c,id,true);if(row.status==='CANCELADA')throw new LotacaoError(409,'Mapa cancelado nÃ£o pode ser confirmado.','MAP_CANCELLED');if(row.status==='CONFIRMADA')return row.previa;
  await c.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-lotacao'))");
  if(hash(row.arquivo_original)!==row.hash_arquivo)throw new LotacaoError(409,'Integridade do arquivo inválida.');
  const p=await plan(c,id,row.arquivo_nome,row.referencia,row.status,row.previa.itens);
  if(p.assinatura!==row.previa.assinatura)throw new LotacaoError(409,'Histórico alterado desde a análise. Atualize e revise a prévia.','MAP_STALE');
  if(p.itens.some(i=>!['NOVA','TRANSFERENCIA','SEM_ALTERACAO','IGNORADA'].includes(i.acao)))throw new LotacaoError(409,'Resolva todas as identificações, conflitos e retroatividades antes de confirmar.');
  const results=[];for(const item of p.itens.filter(i=>i.acao!=='IGNORADA').sort((a,b)=>a.frota_id!.localeCompare(b.frota_id!))){results.push(await move(c,{frota:item.frota_id!,obra:item.obra_id!,effective:item.efetiva,observed:p.data_referencia,known:Boolean(item.data_efetiva),origin:'IMPORTACAO',importId:id},actor));}
  p.status='CONFIRMADA';await c.query("UPDATE importacoes_lotacao SET status='CONFIRMADA',previa=$2::jsonb,resultado=$3::jsonb,atualizado_em=now() WHERE id=$1",[id,JSON.stringify(p),JSON.stringify(results)]);await recordAudit({actor,acao:'IMPORTAR',modulo:'LOTACAO',entidade:'importacao_lotacao',entidadeId:id,dadosPosteriores:{resumo:p.resumo,alteracoes:results.length}},c);return p;
 });
}
export async function cancelarMapa(id:string,actor?:AuthenticatedRequestUser):Promise<{id:string;status:'CANCELADA'}>{
 permission(actor,true);return transaction(async c=>{
  const row=await stored(c,id,true);
  if(row.status==='CONFIRMADA')throw new LotacaoError(409,'Mapa jÃ¡ confirmado nÃ£o pode ser cancelado.','MAP_ALREADY_CONFIRMED');
  if(row.status==='CANCELADA')throw new LotacaoError(409,'Mapa jÃ¡ estÃ¡ cancelado.','MAP_ALREADY_CANCELLED');
  const updated=await c.query("UPDATE importacoes_lotacao SET status='CANCELADA',atualizado_em=now() WHERE id=$1 AND status='EM_REVISAO' RETURNING id",[id]);
  if(updated.rowCount!==1)throw new LotacaoError(409,'A prÃ©via mudou de estado durante o cancelamento.','MAP_STATE_CHANGED');
  await recordAudit({actor,acao:'CANCELAR',modulo:'LOTACAO',entidade:'importacao_lotacao',entidadeId:id,dadosAnteriores:{status:'EM_REVISAO'},dadosPosteriores:{status:'CANCELADA'}},c);
  return {id,status:'CANCELADA'};
 });
}
export async function transferirLotacao(body:Record<string,unknown>,actor?:AuthenticatedRequestUser){
 permission(actor,true);if(!uuid(body.frota_id)||!uuid(body.obra_id))throw new LotacaoError(400,'Selecione frota e obra válidas.');const effective=lotacaoDate(body.data_efetiva),observed=lotacaoDate(body.data_observada);if(effective>observed)throw new LotacaoError(400,'Data efetiva não pode ser posterior à data observada.');
 if(body.retroativo_confirmado!==undefined&&typeof body.retroativo_confirmado!=='boolean')throw new LotacaoError(400,'Confirmação retroativa inválida.');const justification=typeof body.justificativa==='string'?body.justificativa.trim():'';if(justification.length<5)throw new LotacaoError(400,'Informe uma justificativa com ao menos cinco caracteres.');
 return transaction(async c=>{await c.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-lotacao'))");
  if(!(await c.query("SELECT id FROM frotas WHERE id=$1 AND status='ATIVO' FOR SHARE",[body.frota_id])).rowCount||!(await c.query("SELECT id FROM obras WHERE id=$1 AND status='ATIVA' FOR SHARE",[body.obra_id])).rowCount)throw new LotacaoError(400,'Frota ou obra inexistente ou inativa.');
  const current=await latest(c,body.frota_id as string);if(current&&observed<current.ultima_observacao&&body.retroativo_confirmado!==true)throw new LotacaoError(409,'Registro retroativo exige confirmação explícita.','RETROACTIVE_CONFIRMATION_REQUIRED');
  return move(c,{frota:body.frota_id as string,obra:body.obra_id as string,effective,observed,known:true,origin:'MANUAL',justification,retro:body.retroativo_confirmado===true},actor);
 });
}
export async function listarLotacoes(date:unknown,filters:{obra_id?:string;busca?:string;sem_lotacao?:boolean}={}){
 const reference=lotacaoDate(date);if(filters.obra_id&&!uuid(filters.obra_id))throw new LotacaoError(400,'Obra inválida.');
 return(await pool.query(`SELECT f.id frota_id,f.codigo,f.descricao,l.id,l.obra_id,o.codigo obra_codigo,o.nome obra_nome,to_char(l.data_inicio,'YYYY-MM-DD') data_inicio,to_char(l.data_fim,'YYYY-MM-DD') data_fim,l.origem,l.data_efetiva_conhecida,to_char(l.data_observada,'YYYY-MM-DD') data_observada FROM frotas f LEFT JOIN frotas_lotacoes l ON l.frota_id=f.id AND l.data_inicio<=$1::date AND(l.data_fim IS NULL OR l.data_fim>=$1::date) LEFT JOIN obras o ON o.id=l.obra_id WHERE ($2::uuid IS NULL OR l.obra_id=$2) AND ($3::text IS NULL OR f.codigo ILIKE '%'||$3||'%' OR f.descricao ILIKE '%'||$3||'%') AND (NOT $4::boolean OR l.id IS NULL) ORDER BY f.codigo`,[reference,filters.obra_id??null,filters.busca?.trim()||null,filters.sem_lotacao??false])).rows;
}
export async function historicoLotacao(frota:string){if(!uuid(frota))throw new LotacaoError(400,'Frota inválida.');return(await pool.query(historySelect+' WHERE frota_id=$1 ORDER BY data_inicio DESC',[frota])).rows;}
export async function listarMapas(){return(await pool.query('SELECT id,arquivo_nome,to_char(data_referencia,\'YYYY-MM-DD\') data_referencia,status,criado_por,criado_em,atualizado_em,previa->\'resumo\' resumo FROM importacoes_lotacao ORDER BY criado_em DESC')).rows;}
