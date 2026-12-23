import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import 'dotenv/config';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pool } from '../src/config/database.js';
import { getManutencaoDetalhes, getManutencaoTotais } from '../src/services/manutencao-financeira.service.js';

const tag = `EX${randomUUID().replaceAll('-', '').slice(0, 8)}`;
const start = '2031-06-10', end = '2031-06-30';
let prefixId = '', fleetId = '', workId = '', orderId = '';
const employeeIds: string[] = [], serviceIds: string[] = [];
const services: Record<string, string> = {};

before(async () => {
  assert.equal((await pool.query('SELECT current_database() AS db')).rows[0].db, getTestDatabaseName());
  prefixId = (await pool.query('INSERT INTO prefixos_frota(codigo,descricao) VALUES($1,$2) RETURNING id', [tag,tag])).rows[0].id;
  fleetId = (await pool.query('INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,1,$2,$3) RETURNING id', [prefixId,tag,tag])).rows[0].id;
  workId = (await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$2,'ATIVA') RETURNING id", [tag,tag])).rows[0].id;
  orderId = (await pool.query("INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,data_abertura,status,observacoes) VALUES($1,$2,$3,'INTERNA',$4,'FINALIZADA','Problema de teste') RETURNING id", [900000000 + Math.floor(Math.random()*999999), workId, fleetId, start])).rows[0].id;
  for (let i=0;i<2;i++) employeeIds.push((await pool.query('INSERT INTO funcionarios(nome,matricula) VALUES($1,$2) RETURNING id',[`${tag}-func-${i}`,`${tag}-${i}`])).rows[0].id);
  const addService = async (key:string, sequence:number, value:number) => {
    const id=(await pool.query("INSERT INTO servicos_os(ordem_servico_id,descricao,valor,classificacao_servico,classificacao_origem,sequencia_importacao) VALUES($1,$2,$3,'INTERNO','MANUAL',$4) RETURNING id",[orderId,`${tag}-${key}`,value,sequence])).rows[0].id;
    services[key]=id;serviceIds.push(id);return id;
  };
  await addService('direct',1,100);
  await addService('legacy',2,200);
  await addService('ambiguous-a',3,300);
  await addService('ambiguous-b',3,400);
  await addService('without-execution',4,500);
  await pool.query("INSERT INTO servicos_os_execucoes(ordem_servico_id,servico_os_id,funcionario_id,inicio,fim,servico_sequencia_importacao) VALUES($1,$2,$3,'2031-06-12 08:00','2031-06-12 09:15',2),($1,NULL,$4,'2031-06-13 08:30','2031-06-13 10:00',2),($1,NULL,$3,'2031-06-15 08:00','2031-06-15 09:00',3),($1,NULL,$4,'2031-06-16 08:00','2031-06-16 09:00',999)",[orderId,services.direct,employeeIds[0],employeeIds[1]]);
});

test('direct wins; unique legacy association works; ambiguous and orphan executions stay unattached',async()=>{
  const rows=await getManutencaoDetalhes({data_inicio:start,data_fim:end,obra_id:workId,frota_id:fleetId,natureza:'MAO_DE_OBRA_INTERNA'});
  const byDescription=new Map(rows.map((row:any)=>[row.descricao,row]));
  const direct:any=byDescription.get(`${tag}-direct`),legacy:any=byDescription.get(`${tag}-legacy`);
  assert.equal(direct.execucoes.length,1);assert.equal(direct.execucoes[0].funcionario,`${tag}-func-0`);assert.equal(direct.execucoes[0].duracao_minutos,75);
  assert.equal(legacy.execucoes.length,1);assert.equal(legacy.execucoes[0].funcionario,`${tag}-func-1`);assert.equal(legacy.execucoes[0].duracao_minutos,90);
  for(const key of ['ambiguous-a','ambiguous-b','without-execution']) assert.equal((byDescription.get(`${tag}-${key}`) as any).execucoes.length,0);
  assert.ok(rows.every((row:any)=>row.problema==='Problema de teste'));
});

test('multiple services and executions do not multiply informative financial totals; filters remain effective',async()=>{
  const rows=await getManutencaoDetalhes({data_inicio:start,data_fim:end,obra_id:workId,frota_id:fleetId,natureza:'MAO_DE_OBRA_INTERNA'});
  assert.equal(rows.length,5);
  assert.equal(rows.reduce((sum:any,row:any)=>sum+Number(row.valor),0),1500);
  assert.equal((await getManutencaoTotais({data_inicio:start,data_fim:end,obra_id:workId,frota_id:fleetId,natureza:'MAO_DE_OBRA_INTERNA'})).mao_obra_interna,'1500.00');
  assert.equal((await getManutencaoDetalhes({data_inicio:start,data_fim:start,obra_id:workId,frota_id:fleetId,natureza:'MAO_DE_OBRA_INTERNA'})).length,5);
  assert.equal((await getManutencaoDetalhes({data_inicio:start,data_fim:end,obra_id:workId,frota_id:fleetId,natureza:'PECAS_EXTERNAS'})).length,0);
  assert.equal((await getManutencaoDetalhes({data_inicio:start,data_fim:end,frota_id:fleetId,natureza:'MAO_DE_OBRA_INTERNA',sem_obra:true})).length,0);
});

after(async()=>{
  if(orderId) await pool.query('DELETE FROM ordens_servico WHERE id=$1',[orderId]);
  if(employeeIds.length) await pool.query('DELETE FROM funcionarios WHERE id=ANY($1::uuid[])',[employeeIds]);
  if(fleetId) await pool.query('DELETE FROM frotas_lotacoes WHERE frota_id=$1',[fleetId]);
  if(fleetId) await pool.query('DELETE FROM frotas WHERE id=$1',[fleetId]);
  if(prefixId) await pool.query('DELETE FROM prefixos_frota WHERE id=$1',[prefixId]);
  if(workId) await pool.query('DELETE FROM obras WHERE id=$1',[workId]);
  await pool.end();
});
