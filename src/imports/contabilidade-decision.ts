export const MANUAL_DECISION_BLOCK_CODES = [
  'ARLA_RULE_REVIEW_REQUIRED',
  'AMBIGUOUS_FUEL_CLASSIFICATION',
  'DUPLICATE_IN_FILE',
  'DUPLICATE_IN_PREVIOUS_IMPORT',
  'INVALID_ACCOUNTING_PERIOD',
  'INVALID_TOTAL_VALUE',
] as const

export type ManualDecisionBlockCode = typeof MANUAL_DECISION_BLOCK_CODES[number]

export type ManualDecisionBlock = { codigo: ManualDecisionBlockCode; mensagem: string }

export type ManualDecisionBlockFlags = {
  combustivel_status: string | null
  duplicado_no_arquivo: boolean
  duplicado_em_importacao_anterior: boolean
  duplicidade_revisada?: boolean
  fora_periodo_autorizado: boolean
  valor_total_invalido: boolean
  arla_rule_review_required?: boolean
}

export function manualDecisionBlocks(item: ManualDecisionBlockFlags): ManualDecisionBlock[] {
  return [
    item.arla_rule_review_required ? { codigo: 'ARLA_RULE_REVIEW_REQUIRED', mensagem: 'A decisão anterior de ARLA é incompatível com a regra vigente e exige regularização explícita.' } : null,
    item.combustivel_status === 'AMBIGUO' ? { codigo: 'AMBIGUOUS_FUEL_CLASSIFICATION', mensagem: 'Combust\u00edvel com classifica\u00e7\u00e3o amb\u00edgua.' } : null,
    item.duplicado_no_arquivo ? { codigo: 'DUPLICATE_IN_FILE', mensagem: 'Poss\u00edvel duplicidade dentro do arquivo.' } : null,
    item.duplicado_em_importacao_anterior && !item.duplicidade_revisada ? { codigo: 'DUPLICATE_IN_PREVIOUS_IMPORT', mensagem: 'Poss\u00edvel correspond\u00eancia em importa\u00e7\u00e3o anterior; exige revis\u00e3o ADMIN.' } : null,
    item.fora_periodo_autorizado ? { codigo: 'INVALID_ACCOUNTING_PERIOD', mensagem: 'Data Conta ausente ou fora do per\u00edodo informado (compet\u00eancia a partir de 01/11/2026).' } : null,
    item.valor_total_invalido ? { codigo: 'INVALID_TOTAL_VALUE', mensagem: 'Valor total ausente ou inv\u00e1lido.' } : null,
  ].filter((block): block is ManualDecisionBlock => block !== null)
}
