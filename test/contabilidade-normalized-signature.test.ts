import assert from 'node:assert/strict'
import test from 'node:test'
import { canonicalAccountingDecimal, normalizedAccountingCandidateSignature, normalizedAccountingRecord, normalizedAccountingSignature } from '../src/imports/contabilidade-normalized-signature.js'

test('assinatura normalizada ignora aliases, formatação, capitalização e espaços sem arredondar valores', () => {
  const original = { controleOriginal: '000123', dataConta: '2026-11-06', notaOriginal: 'NF 0007', codigoProdutoOriginal: '0012', produtoOriginal: ' Filtro  Óleo ', tipoMovimentacaoOriginal: 'Saída', quantidade: '1,0000', valorUnitario: '100,000', valorTotal: '100,00', subcentroCodigoOriginal: '0009', subcentroOriginal: ' Oficina/Mecânica ', planoContasCodigoOriginal: '0001', planoContasOriginal: 'Custo Serviços', dadosOriginais: { Controle: '000123', 'Data Conta': '06/11/2026', 'Nro. Nota': 'NF 0007', 'Cód Produto': '0012', Produto: ' Filtro  Óleo ', 'Tipo de Movimentação': 'Saída', Quantidade: '1,0000', 'Valor Unitário': '100,000', Total: '100,00', 'Cód. SubCentro': '0009', SubCentro: ' Oficina/Mecânica ', 'Cód. Plano de Contas': '0001', 'Plano de Contas': 'Custo Serviços' } }
  const reformatted = { ...original, dadosOriginais: { Controle: '000123', 'Data-Conta': '2026-11-06', 'Nro. Nota': 'NF 0007', 'Cód Produto': '0012', Produto: 'filtro óleo', 'Tipo de Movimentação': 'SAIDA', Quantidade: '1', 'Valor Unitário': 'R$ 100,00', 'Valor Total': '100,0000', 'Cód. SubCentro': '0009', SubCentro: 'OFICINA / MECÂNICA', 'Cód. Plano de Contas': '0001', 'Plano de Contas': 'CUSTO SERVIÇOS' } }
  assert.deepEqual(normalizedAccountingRecord(original), normalizedAccountingRecord(reformatted))
  assert.equal(normalizedAccountingSignature(original), normalizedAccountingSignature(reformatted))
})

test('assinatura preserva zeros de códigos e não arredonda decimais', () => {
  const base = { dataConta: '2026-11-06', notaOriginal: '1', codigoProdutoOriginal: '0012', produtoOriginal: 'Filtro', controleOriginal: '0001', quantidade: '1', valorUnitario: '1.23456789', valorTotal: '1.23456789', subcentroCodigoOriginal: '01', subcentroOriginal: 'OFI01', planoContasCodigoOriginal: '0008', planoContasOriginal: 'CUSTO PECAS', tipoMovimentacaoOriginal: 'SAIDA' }
  assert.equal(canonicalAccountingDecimal('001.2300'), '1.23')
  assert.notEqual(normalizedAccountingSignature(base), normalizedAccountingSignature({ ...base, codigoProdutoOriginal: '12' }))
  assert.notEqual(normalizedAccountingSignature(base), normalizedAccountingSignature({ ...base, valorTotal: '1.2345678' }))
  assert.notEqual(normalizedAccountingSignature(base), normalizedAccountingSignature({ ...base, valorTotal: '1.23456791' }))
  assert.equal(normalizedAccountingRecord(base).quantidade, '1')
})

test('mesmo Controle não torna movimentações diferentes equivalentes', () => {
  const base = { dataConta: '2026-11-06', notaOriginal: 'N1', codigoProdutoOriginal: '001', produtoOriginal: 'Filtro', controleOriginal: 'CTRL-1', tipoMovimentacaoOriginal: 'ENTRADA', quantidade: '1', valorUnitario: '10', valorTotal: '10', subcentroCodigoOriginal: '01', subcentroOriginal: 'OFI01', planoContasCodigoOriginal: '01', planoContasOriginal: 'CUSTO PECAS' }
  assert.notEqual(normalizedAccountingSignature(base), normalizedAccountingSignature({ ...base, tipoMovimentacaoOriginal: 'SAIDA' }))
  assert.notEqual(normalizedAccountingSignature(base), normalizedAccountingSignature({ ...base, valorTotal: '20' }))
})

test('Controle diferente nao e prova de que a movimentacao seja nova', () => {
  const base = { dataConta: '2026-11-06', notaOriginal: 'N1', codigoProdutoOriginal: '001', produtoOriginal: 'Filtro', controleOriginal: 'CTRL-1', tipoMovimentacaoOriginal: 'SAIDA', quantidade: '1', valorUnitario: '10', valorTotal: '10', subcentroCodigoOriginal: '01', subcentroOriginal: 'OFI01', planoContasCodigoOriginal: '01', planoContasOriginal: 'CUSTO PECAS' }
  const changedControl = { ...base, controleOriginal: 'CTRL-2' }
  assert.notEqual(normalizedAccountingSignature(base), normalizedAccountingSignature(changedControl))
  assert.equal(normalizedAccountingCandidateSignature(base), normalizedAccountingCandidateSignature(changedControl))
})
