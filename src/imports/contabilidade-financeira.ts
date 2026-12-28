import { normalizeSearchText } from '../utils/text.js'

export type ContabilFinancialClassification = 'PECAS_EXTERNAS' | 'SERVICOS_TERCEIRIZADOS'
export type ContabilFinancialImportClassification = ContabilFinancialClassification | 'PENDENTE'

export function financialClassificationForImport(classification: ContabilFinancialImportClassification, existing?: ContabilFinancialClassification | null): ContabilFinancialClassification {
  return existing ?? (classification === 'PENDENTE' ? 'PECAS_EXTERNAS' : classification)
}

export type ContabilFinancialResolution = {
  classificacao: ContabilFinancialClassification | null
  motivo: string
  origem: 'PLANO_CONTAS' | 'TIPO_MOVIMENTACAO' | 'NAO_DETERMINADA'
}

const normalize = (value: string | null | undefined): string => normalizeSearchText(value ?? '').replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()

// Mapping of structured accounting values already present in the import.
// Unknown plans intentionally remain unresolved; they never default to parts.
const planClassification: Record<string, ContabilFinancialClassification> = {
  'CUSTO PECAS OFICINA': 'PECAS_EXTERNAS',
  'CUSTO SERVICOS': 'SERVICOS_TERCEIRIZADOS',
  'CUSTO PNEUS': 'PECAS_EXTERNAS',
  'CUSTO MATERIAIS ELETRICOS': 'PECAS_EXTERNAS',
  'CUSTO FERRAGEM': 'PECAS_EXTERNAS',
  'CUSTO PARAFUSOS PORCAS ARRUELAS': 'PECAS_EXTERNAS',
  'CUSTO USO E CONSUMO': 'PECAS_EXTERNAS',
}

export function resolveContabilFinancialClassification(plan: string | null, movement: string | null = null): ContabilFinancialResolution {
  const byPlan = planClassification[normalize(plan)]
  if (byPlan) return { classificacao: byPlan, motivo: 'Plano de contas estruturado reconhecido.', origem: 'PLANO_CONTAS' }
  const normalizedMovement = normalize(movement)
  if (normalizedMovement === 'SERVICO' || normalizedMovement === 'SERVICOS') {
    return { classificacao: 'SERVICOS_TERCEIRIZADOS', motivo: 'Tipo de movimentação estruturado indica serviço.', origem: 'TIPO_MOVIMENTACAO' }
  }
  return { classificacao: null, motivo: 'Não há evidência estruturada suficiente para determinar a categoria financeira.', origem: 'NAO_DETERMINADA' }
}
