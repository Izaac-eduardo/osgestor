import { pool } from '../config/database.js';
import { resolveObra, type ObraOrigin, type ObraResolution } from './obra-resolver.service.js';

export type ContabilObraLink = { obra_id?: string | null; origem_vinculo_obra?: ObraOrigin | null; data_referencia_obra?: string | null; data_referencia_obra_estimada?: boolean; evidencia_vinculo_obra?: ObraResolution | { situacao: 'MANUAL'; frota_id: string | null; decidido_por: string }; obra_obrigatoria?: boolean };
type WorkItem = ContabilObraLink & { frota_id: string | null; data_conta: string | null; importado_em?: string; destinacao_revisao: string; despesa_compartilhada_status: string; decisao_duplicidade: string | null; combustivel_status: string | null; obra_invalida?: boolean };
export function requiresObra(item: Pick<WorkItem,'destinacao_revisao'|'despesa_compartilhada_status'|'decisao_duplicidade'|'combustivel_status'>): boolean {
  return !['ESTOQUE_ALMOXARIFADO','FORA_DO_ESCOPO'].includes(item.destinacao_revisao) && item.despesa_compartilhada_status !== 'DESCONSIDERADA' && item.despesa_compartilhada_status !== 'FORA_ESCOPO_COMBUSTIVEL' && item.decisao_duplicidade !== 'DESCONSIDERADA' && item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL';
}
export async function syncContabilObra(item: WorkItem, db: Pick<typeof pool,'query'> = pool, force = false): Promise<void> {
  if (item.importado_em) return;
  if (force) { item.obra_id=null; item.origem_vinculo_obra=null; item.evidencia_vinculo_obra=undefined; item.obra_invalida=false; }
  item.obra_obrigatoria = requiresObra(item);
  if (!item.obra_obrigatoria) return;
  if (item.data_referencia_obra === undefined) { item.data_referencia_obra = item.data_conta; item.data_referencia_obra_estimada = true; }
  const sameFleet = item.evidencia_vinculo_obra?.frota_id === item.frota_id;
  if (!force && item.origem_vinculo_obra === 'MANUAL' && (!item.evidencia_vinculo_obra || sameFleet)) {
    item.evidencia_vinculo_obra ??= {situacao:'MANUAL',frota_id:item.frota_id,decidido_por:'Vínculo manual anterior preservado'};
    return;
  }
  if (!force && item.evidencia_vinculo_obra && sameFleet) return;
  item.obra_id = null; item.origem_vinculo_obra = null; item.obra_invalida = false;
  if (!item.data_referencia_obra) return;
  const result = await resolveObra(item.frota_id,item.data_referencia_obra,db);
  item.obra_id = result.obra_id; item.origem_vinculo_obra = result.origem_vinculo_obra; item.evidencia_vinculo_obra = result;
}
