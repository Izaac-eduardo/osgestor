import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pool } from '../src/config/database.js';
import { salvarAliasLotacao } from '../src/services/lotacao-aliases.service.js';
import { analisarMapa } from '../src/services/lotacao.service.js';
import * as XLSX from 'xlsx';

test('aliases de lotação exigem ADMIN, normalizam, auditam e não resolvem obra inativa', async () => {
  const key = `AL${randomUUID().replaceAll('-','').slice(0, 10)}`;
  const actor = (await pool.query("SELECT * FROM usuarios WHERE role='ADMIN' AND status='ATIVO' LIMIT 1")).rows[0];
  assert.ok(actor);
  const obra = (await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$2,'ATIVA') RETURNING id", [key, `Obra ${key}`])).rows[0];
  const other = (await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$2,'ATIVA') RETURNING id", [`${key}B`, `Outra ${key}`])).rows[0];
  let aliasId = '', previewId = '';
  try {
    const input = { nome_original: `Álias ${key}`, obra_id: obra.id };
    await assert.rejects(() => salvarAliasLotacao(input, {...actor,role:'OPERADOR'}), /ADMIN/);
    const alias = await salvarAliasLotacao(input, actor); aliasId = alias.id;
    await assert.rejects(() => salvarAliasLotacao({nome_original:`alias   ${key}`,obra_id:other.id}, actor), /alias ativo/i);
    await assert.rejects(() => salvarAliasLotacao({nome_original:`Outra ${key}`,obra_id:obra.id}, actor), /outra obra/);
    const book=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Frota','Obra'],['CT01',`alias   ${key}`]]),'Mapa');
    const preview=await analisarMapa(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),`${key}.xlsx`,'2026-12-01',actor); previewId=preview.id;
    assert.equal(preview.itens[0]!.obra_id,obra.id); assert.equal(preview.itens[0]!.obra_correspondencia,'ALIAS');
    assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='lotacao_obra_alias' AND entidade_id=$1",[alias.id])).rows[0].n,1);
    const disabled=await salvarAliasLotacao({...input,ativo:false},actor,alias.id); assert.equal(disabled.ativo,false);
    const edited=await salvarAliasLotacao({...input,nome_original:`Alias   ${key}`,ativo:true},actor,alias.id); assert.equal(edited.ativo,true);
    assert.equal((await pool.query("SELECT count(*)::int n FROM auditoria WHERE entidade='lotacao_obra_alias' AND entidade_id=$1",[alias.id])).rows[0].n,3);
    await pool.query("UPDATE obras SET status='INATIVA' WHERE id=$1",[obra.id]);
    const second=await analisarMapa(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),`${key}.xlsx`,'2026-12-02',actor);
    assert.equal(second.itens[0]!.obra_id,undefined);
    await pool.query('DELETE FROM importacoes_lotacao WHERE id=$1',[second.id]);
  } finally {
    if (previewId) await pool.query('DELETE FROM importacoes_lotacao WHERE id=$1',[previewId]);
    if (aliasId) await pool.query('DELETE FROM lotacao_obra_aliases WHERE id=$1',[aliasId]);
    await pool.query('DELETE FROM obras WHERE id=ANY($1::uuid[])',[[obra.id,other.id]]);
  }
});
