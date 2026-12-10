import { createHash } from 'node:crypto'
import { normalizeSearchText } from '../utils/text.js'

export type AccountingDuplicateRecord = {
  controleOriginal?: unknown
  dataLancamento?: unknown
  dataConta?: unknown
  notaOriginal?: unknown
  codigoProdutoOriginal?: unknown
  produtoOriginal?: unknown
  tipoMovimentacaoOriginal?: unknown
  quantidade?: unknown
  valorUnitario?: unknown
  valorTotal?: unknown
  subcentroCodigoOriginal?: unknown
  subcentroOriginal?: unknown
  planoContasCodigoOriginal?: unknown
  planoContasOriginal?: unknown
  dadosOriginais?: Record<string, unknown> | null
}

const header = (value: unknown): string => normalizeSearchText(value).replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
const aliases: Record<keyof Omit<AccountingDuplicateRecord, 'dadosOriginais'>, string[]> = {
  controleOriginal: ['CONTROLE'],
  dataLancamento: ['DATA LANCAMENTO'],
  dataConta: ['DATA CONTA'],
  notaOriginal: ['NRO NOTA', 'NOTA', 'NUMERO NOTA', 'Nº NOTA'],
  codigoProdutoOriginal: ['COD PRODUTO', 'CODIGO PRODUTO'],
  produtoOriginal: ['PRODUTO'],
  tipoMovimentacaoOriginal: ['TIPO DE MOVIMENTACAO', 'TIPO MOVIMENTACAO'],
  quantidade: ['QUANTIDADE'],
  valorUnitario: ['VALOR UNITARIO'],
  valorTotal: ['TOTAL', 'VALOR TOTAL'],
  subcentroCodigoOriginal: ['COD SUBCENTRO', 'CODIGO SUBCENTRO'],
  subcentroOriginal: ['SUBCENTRO'],
  planoContasCodigoOriginal: ['COD PLANO DE CONTAS', 'CODIGO PLANO DE CONTAS'],
  planoContasOriginal: ['PLANO DE CONTAS'],
}

function originalValue(record: AccountingDuplicateRecord, field: keyof typeof aliases): unknown {
  const values = record.dadosOriginais
  if (!values) return record[field]
  const accepted = aliases[field].map(header)
  const key = Object.keys(values).find(name => accepted.includes(header(name)))
  return key === undefined ? record[field] : values[key]
}

function canonicalText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const normalized = normalizeSearchText(String(value)).replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim()
  return normalized || null
}

function expandExponent(value: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d*))?[eE]([+-]?\d+)$/.exec(value)
  if (!match) return value
  const sign = match[1] === '-' ? '-' : ''
  const digits = match[2]! + (match[3] ?? '')
  const point = match[2]!.length + Number(match[4])
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

/** Canonical decimal without rounding; trailing fractional zeroes do not change the value. */
export function canonicalAccountingDecimal(value: unknown): string | null {
  if (value === null || value === undefined || String(value).trim() === '') return null
  let raw = String(value).trim().replace(/\s/g, '').replace(/^R\$/i, '')
  const comma = raw.lastIndexOf(',')
  const dot = raw.lastIndexOf('.')
  if (comma >= 0 && dot >= 0) raw = comma > dot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '')
  else if (comma >= 0) raw = raw.replace(',', '.')
  raw = expandExponent(raw)
  if (!/^[+-]?(?:\d+)(?:\.\d+)?$/.test(raw)) return `INVALID:${raw}`
  const negative = raw.startsWith('-')
  const unsigned = raw.replace(/^[+-]/, '')
  const [integer = '0', fraction = ''] = unsigned.split('.')
  const whole = integer.replace(/^0+(?=\d)/, '') || '0'
  const decimals = fraction.replace(/0+$/, '')
  const zero = whole === '0' && decimals.length === 0
  return `${negative && !zero ? '-' : ''}${whole}${decimals ? `.${decimals}` : ''}`
}

function canonicalDate(value: unknown): string | null {
  if (value === null || value === undefined || String(value).trim() === '') return null
  const raw = String(value).trim()
  const br = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(raw)
  if (br) return `${br[3]}-${br[2]!.padStart(2, '0')}-${br[1]!.padStart(2, '0')}`
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  return `INVALID:${raw}`
}

export function normalizedAccountingRecord(record: AccountingDuplicateRecord): Record<string, string | null> {
  return {
    controle: canonicalText(originalValue(record, 'controleOriginal')),
    dataLancamento: canonicalDate(record.dataLancamento ?? originalValue(record, 'dataLancamento')),
    dataConta: canonicalDate(record.dataConta ?? originalValue(record, 'dataConta')),
    nota: canonicalText(originalValue(record, 'notaOriginal')),
    codigoProduto: canonicalText(originalValue(record, 'codigoProdutoOriginal')),
    produto: canonicalText(originalValue(record, 'produtoOriginal')),
    tipoMovimentacao: canonicalText(originalValue(record, 'tipoMovimentacaoOriginal')),
    quantidade: canonicalAccountingDecimal(originalValue(record, 'quantidade')),
    valorUnitario: canonicalAccountingDecimal(originalValue(record, 'valorUnitario')),
    valorTotal: canonicalAccountingDecimal(originalValue(record, 'valorTotal')),
    subcentroCodigo: canonicalText(originalValue(record, 'subcentroCodigoOriginal')),
    subcentro: canonicalText(originalValue(record, 'subcentroOriginal')),
    planoContasCodigo: canonicalText(originalValue(record, 'planoContasCodigoOriginal')),
    planoContas: canonicalText(originalValue(record, 'planoContasOriginal')),
  }
}

export function normalizedAccountingSignature(record: AccountingDuplicateRecord): string {
  return createHash('sha256').update(JSON.stringify(normalizedAccountingRecord(record))).digest('hex')
}

/** Candidate key omits Controle so a repeated/non-unique source control never hides an otherwise possible collision. */
export function normalizedAccountingCandidateSignature(record: AccountingDuplicateRecord): string {
  const { controle: _control, ...candidateFields } = normalizedAccountingRecord(record)
  return createHash('sha256').update(JSON.stringify(candidateFields)).digest('hex')
}
