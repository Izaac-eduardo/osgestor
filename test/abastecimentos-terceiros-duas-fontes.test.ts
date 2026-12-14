import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as XLSX from 'xlsx';
import { pool } from '../src/config/database.js';
import { analyzePoliFrota, getImportacao, reavaliarDestinatarios, resolveItem } from '../src/services/abastecimentos-import.service.js';

test('prévia combina identificações das duas tabelas e reavalia sem alterar obra ou atribuição manual', async () => {
  const tag=randomUUID().replaceAll('-','').slice(0,8).toUpperCase();
  const ids=Array.from({length:15},(_,i)=>`${tag}${i}`);
  const t1=(await pool.query("INSERT INTO abastecimento_terceiros(codigo,nome,status) VALUES($1,$1,'ATIVO') RETURNING id",[tag])).rows[0].id;
  const t2=(await pool.query("INSERT INTO abastecimento_terceiros(codigo,nome,status) VALUES($1,$1,'ATIVO') RETURNING id",[`${tag}B`])).rows[0].id;
  const obra=(await pool.query("SELECT id FROM obras WHERE status='ATIVA' LIMIT 1")).rows[0].id;
  const imports:string[]=[];
  try {
    for (const id of ids) await pool.query("INSERT INTO abastecimento_frotas_terceiras(identificacao,identificacao_normalizada,tipo,terceiro_id,status) VALUES($1,$1,'OUTRO',$2,'ATIVO')",[id,t1]);
    await pool.query("INSERT INTO abastecimento_terceiro_identificacoes(terceiro_id,identificacao,identificacao_normalizada,tipo,status) VALUES($1,$2,$2,'GERAL','ATIVO')",[t1,ids[0]]);
    const rows=[['Nro. Abast.','Data','Placa','Frota','Abastecida','Valor Total($)','Km/Hr.','Bico','Frentista'],...ids.map((id,i)=>[`${Date.now()}${i}`,'21/09/2026 07:00',id,'',10,100,0,'9 - OLEO DIESEL S500','Teste']),[`${Date.now()}99`,'21/09/2026 07:00',`${tag}PEND`,'',10,100,0,'9 - OLEO DIESEL S500','Teste']];
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'Relatorio');
    const p=await analyzePoliFrota(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),`${tag}.xlsx`);imports.push(p.id);
    assert.equal(p.items.filter(i=>i.terceiro_id===t1).length,15);
    await resolveItem(p.id,p.items[0]!.id!,{tipo_destinatario:'TERCEIRO',terceiro_id:t2});
    const pending=p.items.find(i=>i.placa_original===`${tag}PEND`)!;
    await resolveItem(p.id,pending.id!,{obra_id:obra});
    await pool.query("INSERT INTO abastecimento_frotas_terceiras(identificacao,identificacao_normalizada,tipo,terceiro_id,status) VALUES($1,$1,'OUTRO',$2,'ATIVO')",[`${tag}PEND`,t2]);
    assert.equal((await reavaliarDestinatarios(p.id)).atualizados,1);
    const refreshed=await getImportacao(p.id); const updated=refreshed.items.find(i=>i.id===pending.id)!;
    assert.equal(updated.terceiro_id,t2);assert.equal(updated.obra_id,obra);assert.equal(updated.litros,10);assert.equal(updated.valor_total,100);
    assert.equal(refreshed.items.find(i=>i.id===p.items[0]!.id)!.terceiro_id,t2);
    assert.equal((await reavaliarDestinatarios(p.id)).atualizados,0);
    const prefix=`${tag}Z`;
    await pool.query("INSERT INTO abastecimento_terceiro_identificacoes(terceiro_id,identificacao,identificacao_normalizada,tipo,status) VALUES($1,$2,$2,'GERAL','ATIVO'),($1,$3,$3,'GERAL','ATIVO')",[t1,`${prefix}ONLY`,`${prefix}CONFLICT`]);
    await pool.query("INSERT INTO abastecimento_frotas_terceiras(identificacao,identificacao_normalizada,tipo,terceiro_id,status) VALUES($1,$1,'OUTRO',$2,'ATIVO'),($3,$3,'OUTRO',NULL,'ATIVO'),($4,$4,'OUTRO',$2,'INATIVO')",[`${prefix}CONFLICT`,t2,`${prefix}EMPTY`,`${prefix}INACTIVE`]);
    const samples=[`${prefix}ONLY`,`${prefix}CONFLICT`,`${prefix}EMPTY`,`${prefix}INACTIVE`];
    const more=XLSX.utils.book_new();XLSX.utils.book_append_sheet(more,XLSX.utils.aoa_to_sheet([rows[0]!,...samples.map((id,i)=>[`${Date.now()}7${i}`,'21/09/2026 07:00',id,'',10,100,0,'9 - OLEO DIESEL S500','Teste'])]),'Relatorio');
    const p2=await analyzePoliFrota(XLSX.write(more,{type:'buffer',bookType:'xlsx'}),`${tag}-more.xlsx`); imports.push(p2.id);
    assert.equal(p2.items[0]!.terceiro_id,t1);
    assert.ok(p2.items[1]!.pendencias.motivos.includes('CONFLITO_TERCEIRO_IDENTIFICACAO'));
    assert.equal(p2.items[2]!.tipo_destinatario,null);assert.equal(p2.items[3]!.tipo_destinatario,null);
    await pool.query("UPDATE abastecimento_terceiros SET status='INATIVO' WHERE id=$1",[t2]);
    const inactive=XLSX.utils.book_new();XLSX.utils.book_append_sheet(inactive,XLSX.utils.aoa_to_sheet([rows[0]!,[`${Date.now()}8`,'21/09/2026 07:00',`${tag}PEND`,'',10,100,0,'9 - OLEO DIESEL S500','Teste']]),'Relatorio');
    const p3=await analyzePoliFrota(XLSX.write(inactive,{type:'buffer',bookType:'xlsx'}),`${tag}-inactive.xlsx`);imports.push(p3.id);
    assert.equal(p3.items[0]!.tipo_destinatario,null);
  } finally {
    if(imports.length)await pool.query('DELETE FROM abastecimento_importacoes WHERE id=ANY($1::uuid[])',[imports]);
    await pool.query('DELETE FROM abastecimento_frotas_terceiras WHERE terceiro_id=ANY($1::uuid[])',[[t1,t2]]);
    await pool.query('DELETE FROM abastecimento_terceiro_identificacoes WHERE terceiro_id=ANY($1::uuid[])',[[t1,t2]]);
    await pool.query('DELETE FROM abastecimento_terceiros WHERE id=ANY($1::uuid[])',[[t1,t2]]);
    await pool.end();
  }
});
