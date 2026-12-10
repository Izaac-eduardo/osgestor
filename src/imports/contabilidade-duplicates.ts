import { normalizedAccountingCandidateSignature, type AccountingDuplicateRecord } from './contabilidade-normalized-signature.js'

export type DuplicateIdentity = AccountingDuplicateRecord & {
  dataConta: string | null
  notaOriginal: string | null
  codigoProdutoOriginal: string | null
  produtoOriginal: string | null
  quantidade: number | null
  valorUnitario: number | null
  valorTotal: number | null
  subcentroOriginal: string | null
  planoContasOriginal: string | null
  linhaOriginal: number
  identificadorOcorrencia?: string
}

export function duplicateOccurrenceLines(rows: DuplicateIdentity[]): Map<number, number[]> {
  const groups = new Map<string, { lines: number[]; manualDecision: boolean }>()
  for (const row of rows) {
    const key = normalizedAccountingCandidateSignature(row)
    const group = groups.get(key) ?? { lines: [], manualDecision: row.subcentroOriginal?.trim().toUpperCase() === 'FROTAS DIVERSAS' }
    group.lines.push(row.linhaOriginal)
    groups.set(key, group)
  }
  const repeated = new Map<number, number[]>()
  for (const group of groups.values()) if (group.lines.length > 1) {
    const candidates = group.manualDecision ? group.lines : group.lines.slice(1)
    for (const line of candidates) repeated.set(line, group.lines)
  }
  return repeated
}


export function duplicateOccurrenceKeys(rows: DuplicateIdentity[]): Map<string, { keys: string[]; lines: number[] }> {
  const groups = new Map<string, DuplicateIdentity[]>();
  for (const row of rows) { const signature = normalizedAccountingCandidateSignature(row); groups.set(signature, [...(groups.get(signature) ?? []), row]); }
  const result = new Map<string, { keys: string[]; lines: number[] }>();
  for (const group of groups.values()) if (group.length > 1) {
    const all = group.map((row, index) => row.identificadorOcorrencia ?? `linha-${row.linhaOriginal}-${index}`);
    const selected = group[0]?.subcentroOriginal?.trim().toUpperCase() === 'FROTAS DIVERSAS' ? group : group.slice(1);
    for (const row of selected) result.set(row.identificadorOcorrencia ?? `linha-${row.linhaOriginal}-0`, { keys: all, lines: group.map(item => item.linhaOriginal) });
  }
  return result;
}

export function duplicateReviewInputError(role: string | null | undefined, line: number, relatedLines: number[], decision: unknown): string | null {
  if (role !== 'ADMIN') return 'DUPLICATE_REVIEW_FORBIDDEN'
  if (!Number.isInteger(line) || relatedLines.length < 2 || !relatedLines.includes(line)) return 'DUPLICATE_REVIEW_NOT_CANDIDATE'
  if (decision !== 'APROVAR' && decision !== 'DESCONSIDERAR') return 'INVALID_DUPLICATE_REVIEW_DECISION'
  return null
}
