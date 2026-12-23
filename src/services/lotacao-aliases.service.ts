import { pool } from '../config/database.js';
import { normalizeSearchText } from '../utils/text.js';
import { recordAudit } from './audit.service.js';
import type { AuthenticatedRequestUser } from '../types/auth.js';
import { LotacaoError } from './lotacao.service.js';

export async function listarAliasesLotacao() {
  return (await pool.query(`SELECT a.*, o.codigo obra_codigo, o.nome obra_nome, o.status obra_status
    FROM lotacao_obra_aliases a JOIN obras o ON o.id=a.obra_id ORDER BY a.nome_normalizado,a.criado_em`)).rows;
}

export async function salvarAliasLotacao(input: Record<string, unknown>, actor?: AuthenticatedRequestUser, id?: string) {
  if (!actor || actor.role !== 'ADMIN') throw new LotacaoError(403, 'Somente ADMIN pode alterar aliases de obra.');
  const nome = typeof input.nome_original === 'string' ? input.nome_original.trim() : '';
  const obra = typeof input.obra_id === 'string' ? input.obra_id : '';
  const ativo = input.ativo === undefined ? true : input.ativo;
  if (!nome || nome.length > 255 || typeof ativo !== 'boolean' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(obra) || (id && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) throw new LotacaoError(400, 'Informe nome, obra e situação válidos.');
  const normalized = normalizeSearchText(nome);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-lotacao-aliases'))");
    const works = (await c.query<{id:string;codigo:string;nome:string;status:string}>('SELECT id,codigo,nome,status FROM obras FOR SHARE')).rows;
    if (!works.some(w => w.id === obra && (!ativo || w.status === 'ATIVA'))) throw new LotacaoError(400, 'Selecione uma obra válida e ativa para um alias ativo.');
    if (ativo && works.some(w => w.id !== obra && [w.codigo, w.nome].some(v => normalizeSearchText(v) === normalized))) throw new LotacaoError(409, 'O nome corresponde ao código ou nome de outra obra.');
    if (ativo && (await c.query('SELECT 1 FROM obra_identificadores_externos WHERE origem=$1 AND identificador_normalizado=$2 AND obra_id<>$3 LIMIT 1', ['VEGA', normalized, obra])).rowCount) throw new LotacaoError(409, 'O nome já é usado por um identificador de outra obra.');
    const prior = id ? (await c.query('SELECT * FROM lotacao_obra_aliases WHERE id=$1 FOR UPDATE', [id])).rows[0] : null;
    if (id && !prior) throw new LotacaoError(404, 'Alias não encontrado.');
    const result = id
      ? await c.query('UPDATE lotacao_obra_aliases SET obra_id=$2,nome_original=$3,nome_normalizado=$4,ativo=$5,atualizado_em=now() WHERE id=$1 RETURNING *', [id, obra, nome, normalized, ativo])
      : await c.query('INSERT INTO lotacao_obra_aliases(obra_id,nome_original,nome_normalizado,ativo) VALUES($1,$2,$3,$4) RETURNING *', [obra, nome, normalized, ativo]);
    const saved = result.rows[0];
    await recordAudit({actor,acao:id?'EDITAR':'CRIAR',modulo:'LOTACAO',entidade:'lotacao_obra_alias',entidadeId:saved.id,dadosAnteriores:prior,dadosPosteriores:saved}, c);
    await c.query('COMMIT'); return saved;
  } catch (error) {
    await c.query('ROLLBACK');
    if ((error as {code?:string}).code === '23505') throw new LotacaoError(409, 'Já existe um alias ativo com esse nome.');
    throw error;
  } finally { c.release(); }
}
