import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { pool } from '../../src/config/database.js';
import { getTestDatabaseName } from '../../src/config/test-database-guard.js';
import { analisarContabilidade as analyzeRaw, importContabilidade as importRaw, atribuirFrotaContabilidade as fleetRaw, revisarItemContabil as reviewRaw, atribuirObraContabilidade, type ContabilPreview } from '../../src/services/contabilidade-import.service.js';
import { requiresObra } from '../../src/services/contabilidade-obra.service.js';
import { parseContabilidade } from '../../src/imports/contabilidade.js';
import type { AuthenticatedRequestUser } from '../../src/types/auth.js';
let workId: string | undefined;
const fixtureActor = {id:null,username:'fixture.contabilidade',role:'ADMIN',status:'ATIVO',must_change_password:false} as unknown as AuthenticatedRequestUser;
async function work() {
  if(!workId){
    if((await pool.query('SELECT current_database() db')).rows[0].db!==getTestDatabaseName())throw Error('Banco não autorizado');
    workId=(await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$2,'ATIVA') RETURNING id",[`TW${randomUUID().slice(0,6)}`,'Obra isolada do cenário contábil'])).rows[0].id;
  }
  return workId!;
}
export async function attachTestWork(p: ContabilPreview,actor=fixtureActor) {
  const lines=p.itens.filter(item=>!item.importado_em && requiresObra(item)).map(item=>item.identificador_ocorrencia);
  return lines.length ? atribuirObraContabilidade(p.token,{linhas_originais:lines,obra_id:await work()},actor) : p;
}
export async function analisarContabilidade(...args: Parameters<typeof analyzeRaw>) {return attachTestWork(await analyzeRaw(...args),args[3] ?? fixtureActor);}
export async function atribuirFrotaContabilidade(...args: Parameters<typeof fleetRaw>) {return attachTestWork(await fleetRaw(...args),args[3] ?? fixtureActor);}
export async function revisarItemContabil(...args: Parameters<typeof reviewRaw>) {return attachTestWork(await reviewRaw(...args),args[3] ?? fixtureActor);}
export async function importContabilidade(...args: Parameters<typeof importRaw>) {
  const decisions=args[4] ?? new Map();
  for(const row of parseContabilidade(args[0],args[1])) decisions.set(row.identificadorOcorrencia,{...decisions.get(row.identificadorOcorrencia),status:decisions.get(row.identificadorOcorrencia)?.status ?? row.despesaCompartilhadaStatus,obra:{obra_id:await work(),origem_vinculo_obra:'MANUAL',data_referencia_obra:row.dataConta,data_referencia_obra_estimada:true}});
  args[4]=decisions;return importRaw(...args);
}
export async function cleanupWorkFixture(db: Pick<Pool,'query'> = pool){if(workId)await db.query('DELETE FROM obras WHERE id=$1',[workId]);}
