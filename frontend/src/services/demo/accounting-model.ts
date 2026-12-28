import type { ManualDecisionBlock } from '../../types/accounting-decision'

export type DemoSharedDecision = 'AGUARDANDO_DECISAO' | 'APROVADA' | 'DESCONSIDERADA' | 'NAO_COMPARTILHADA'
export type DemoAccountingCategory = 'PECAS_EXTERNAS' | 'SERVICOS_TERCEIRIZADOS' | 'MATERIAIS_ALMOXARIFADO' | 'MAO_DE_OBRA_INTERNA'

export interface DemoAccountingItem {
  linha_original: number
  data_conta: string | null
  controle_original: string | null
  nota_original: string | null
  produto_original: string | null
  subcentro_original: string | null
  valor_total: number | null
  motivo_pendencia: string | null
  despesa_compartilhada_status: DemoSharedDecision
  compartilhada: boolean
  combustivel_status: string | null
  revisao_status: 'PENDENTE' | 'RESOLVIDA'
  natureza_revisao: string
  destinacao_revisao: string
  classificacao: string
  frota_id: string | null
  frota_destino: string | null
  sugestao_revisao: string
  fora_periodo_autorizado: boolean
  valor_total_invalido: boolean
  bloqueios_decisao: ManualDecisionBlock[]
  duplicado_no_arquivo: boolean
  linhas_duplicadas: number[]
  duplicidade_revisada: boolean
  decisao_duplicidade: 'APROVAR' | 'DESCONSIDERAR' | null
  revisada_por: string | null
  decisao: 'APROVAR' | 'DESCONSIDERAR' | 'AGUARDAR' | null
  confirmado: boolean
}

export interface DemoAccountingImport {
  id: string
  token: string
  arquivo_nome: string
  hash_arquivo: string
  criado_em: string
  status: 'EM_REVISAO' | 'CONFIRMADA'
  periodo: { inicio: string; fim: string }
  itens: DemoAccountingItem[]
}

export interface DemoMaintenanceEntry {
  id: string
  data: string
  referencia: string
  categoria: DemoAccountingCategory
  descricao: string
  quantidade: number | null
  unidade: string | null
  valor: number
  origem: string
  frota_id: string | null
  prestador: string | null
  funcionario: string | null
  compartilhada: boolean
  status_compartilhada: DemoSharedDecision
  fora_custo_manutencao: boolean
  motivo_fora_custo_manutencao: 'PEDAGIO' | 'FRETE' | 'RASTREAMENTO' | 'ARLA_32' | null
  subcentro_original: string | null
  nota_original: string | null
  controle_original: string | null
  decidido_por: string | null
}

export interface DemoAccountingState {
  imports: DemoAccountingImport[]
  entries: DemoMaintenanceEntry[]
}
