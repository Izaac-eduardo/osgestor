import { pool } from '../config/database.js';

export type ObraOrigin = 'ABASTECIMENTO' | 'OS' | 'LOTACAO' | 'MANUAL';
export type ObraEvidence = { origem: Exclude<ObraOrigin, 'MANUAL'>; registro_id: string; obra_id: string; data: string };
export type ObraResolution = { obra_id: string | null; origem_vinculo_obra: ObraOrigin | null; situacao: 'IDENTIFICADA' | 'CONFLITO' | 'SEM_HISTORICO'; evidencias: ObraEvidence[]; janela_inicio: string; janela_fim: string; frota_id: string | null };
export type ObraHistoryProvider = (frotaId: string, reference: string) => Promise<ObraEvidence[]>;
type Db = Pick<typeof pool, 'query'>;

export function validObraDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}

/** Consulta o histórico vigente na referência; nunca usa lotação futura ou cadastro atual. */
export async function resolveObra(frotaId: string | null, reference: string, db: Db = pool, lotacaoHistory?: ObraHistoryProvider): Promise<ObraResolution> {
  if (!validObraDate(reference)) throw new Error('Data de referência de obra inválida.');
  const start = new Date(`${reference}T00:00:00Z`); start.setUTCDate(start.getUTCDate()-2);
  const base: ObraResolution = { obra_id: null, origem_vinculo_obra: null, situacao: 'SEM_HISTORICO', evidencias: [], janela_inicio: start.toISOString().slice(0,10), janela_fim: reference, frota_id: frotaId };
  if (!frotaId) return base;
  const fuel = await db.query<ObraEvidence>(`SELECT 'ABASTECIMENTO'::text origem,a.id::text registro_id,a.obra_id::text,to_char(a.data_hora,'YYYY-MM-DD') data FROM abastecimentos a JOIN obras o ON o.id=a.obra_id WHERE a.frota_id=$1 AND a.tipo_destinatario='FROTA' AND a.excluido_at IS NULL AND a.litros>0 AND a.valor_total>=0 AND a.data_hora >= $2::date-interval '2 days' AND a.data_hora < $2::date+interval '1 day' ORDER BY a.id`,[frotaId,reference]);
  const orders = await db.query<ObraEvidence>(`SELECT 'OS'::text origem,s.id::text registro_id,s.obra_id::text,to_char(COALESCE(s.data_fechamento,s.data_abertura),'YYYY-MM-DD') data FROM ordens_servico s JOIN obras o ON o.id=s.obra_id WHERE s.frota_id=$1 AND s.status<>'CANCELADA' AND COALESCE(s.data_fechamento,s.data_abertura) BETWEEN $2::date-2 AND $2::date ORDER BY s.id`,[frotaId,reference]);
  const lotacao = lotacaoHistory ? await lotacaoHistory(frotaId,reference) : (await db.query<ObraEvidence>(`SELECT 'LOTACAO'::text origem,id::text registro_id,obra_id::text,to_char(data_inicio,'YYYY-MM-DD') data FROM frotas_lotacoes WHERE frota_id=$1 AND data_inicio<=$2::date AND (data_fim IS NULL OR data_fim>=$2::date) ORDER BY data_inicio`,[frotaId,reference])).rows;
  const evidence = [...fuel.rows,...orders.rows,...lotacao];
  const works = new Set(evidence.map(item=>item.obra_id));
  if (works.size>1) return {...base,situacao:'CONFLITO',evidencias:evidence};
  const selected = evidence[0];
  return selected ? {...base,obra_id:selected.obra_id,origem_vinculo_obra:selected.origem,situacao:'IDENTIFICADA',evidencias:evidence} : base;
}
