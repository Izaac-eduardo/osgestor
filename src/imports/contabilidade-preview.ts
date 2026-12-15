import type { ContabilClassification, ContabilDespesaCompartilhadaStatus } from './contabilidade.js'

export type PreviewSummaryItem = {
  classificacao: ContabilClassification
  valor_total: number | null
  combustivel_status: string | null
  despesa_compartilhada_status: ContabilDespesaCompartilhadaStatus
  revisao_status?: string
  destinacao_revisao?: string
  incompatibilidade_regra_arla32?: { status: 'PENDENTE' | 'REGULARIZADA' }
}

export type ContabilPreviewValueSummary = { valorPendenteClassificacao: number; valorCompartilhadoAguardando: number; valorExcluidoEscopo: number }

export function summarizeContabilPreviewItems(items: PreviewSummaryItem[]): ContabilPreviewValueSummary {
  const value = (rows: PreviewSummaryItem[]): number => rows.reduce((total, item) => total + (item.valor_total ?? 0), 0)
  return {
    valorPendenteClassificacao: value(items.filter(item => item.classificacao === 'PENDENTE' && item.revisao_status !== 'RESOLVIDA' && item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL')),
    valorCompartilhadoAguardando: value(items.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO')),
    valorExcluidoEscopo: value(items.filter(item => item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL' || item.destinacao_revisao === 'FORA_DO_ESCOPO')),
  }
}

export type ConfirmationBlockItem = {
  valor_total_invalido: boolean
  combustivel_status: string | null
  duplicado_em_importacao_anterior: boolean
  status_duplicidade?: 'COMPROVADA' | 'POSSIVEL' | 'NOVO'
  duplicado_no_arquivo: boolean
  duplicidade_revisada: boolean
  revisao_status?: string
  destinacao_revisao?: string
  classificacao?: string
  despesa_compartilhada_status?: ContabilDespesaCompartilhadaStatus
  incompatibilidade_regra_arla32?: { status: 'PENDENTE' | 'REGULARIZADA' }
}

export function contabilPreviewBlocksConfirmation(items: ConfirmationBlockItem[], foraPeriodo: number, arquivoJaImportado = false, historicoSemPeriodo = 0): boolean {
  return arquivoJaImportado || foraPeriodo > 0 || historicoSemPeriodo > 0 || items.some(item => item.valor_total_invalido || item.combustivel_status === 'AMBIGUO' || (item.incompatibilidade_regra_arla32?.status === 'PENDENTE') || (item.duplicado_em_importacao_anterior && !item.duplicidade_revisada) || (item.duplicado_no_arquivo && !item.duplicidade_revisada) || (item.revisao_status !== undefined && item.revisao_status !== 'RESOLVIDA') || (item.destinacao_revisao === 'PENDENTE' && !['AGUARDANDO_DECISAO', 'APROVADA'].includes(String(item.despesa_compartilhada_status ?? ''))))
}
