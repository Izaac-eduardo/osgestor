export interface DemoLotationHistory {
  id: string
  frota_id: string
  obra_id: string
  data_inicio: string
  data_fim: string | null
  data_observada: string
  ultima_observacao: string
  origem: string
  data_efetiva_conhecida: boolean
  justificativa: string | null
  importacao_id: string | null
}

export interface DemoWorkAlias {
  id: string
  nome_original: string
  obra_id: string
  ativo: boolean
}

export interface DemoLotationItem {
  chave: string
  aba: string
  linha: number
  coluna: string
  grupo_id: string
  grupo_tipo: string
  contexto_original: string
  frota_original: string
  obra_original: string
  frota_id?: string
  obra_id?: string
  frota_correspondencia?: string
  obra_correspondencia?: string
  data_efetiva?: string
  ignorada?: boolean
  ocorrencias?: Array<{ chave: string; aba: string; linha: number; coluna: string; frota_original: string; obra_original: string; contexto_original: string }>
  grupo_duplicidade_id?: string
  conflito_duplicidade?: boolean
  acao: string
  motivo?: string
  atual?: DemoLotationHistory
}

export interface DemoLotationImport {
  id: string
  arquivo_nome: string
  data_referencia: string
  status: 'EM_REVISAO' | 'CONFIRMADA' | 'CANCELADA'
  criado_em: string
  itens: DemoLotationItem[]
  ausentes: Array<{ frota_id: string; codigo: string; obra_id: string }>
}

export interface DemoLotationState {
  history: DemoLotationHistory[]
  imports: DemoLotationImport[]
  aliases: DemoWorkAlias[]
}
