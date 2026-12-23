import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExecutions } from '../src/services/maintenance-execution-model.js';

test('calcula duração real incluindo execução que cruza a meia-noite',()=>{
 const [row]=normalizeExecutions([{inicio:'2029-06-10 23:30:00',fim:'2029-06-11 01:00:00',funcionario:'A'}]);
 assert.equal(row?.duracao_minutos,90);assert.equal(row?.status_horario,'VALIDO');
});
test('marca horários incompletos e intervalos inconsistentes sem inventar duração',()=>{
 const rows=normalizeExecutions([{inicio:'2029-06-10 08:00:00',fim:null,funcionario:null},{inicio:'2029-06-10 09:00:00',fim:'2029-06-10 08:00:00',funcionario:'B'}]);
 assert.deepEqual(rows.map(x=>[x.duracao_minutos,x.status_horario]),[[null,'INCOMPLETO'],[null,'INCONSISTENTE']]);
});
